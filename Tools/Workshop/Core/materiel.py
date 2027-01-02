"""Cross-process Workshop CPU/GPU queue. No daemon and no model polling.
A native byte lock lives with each waiting or running process. SQLite stores
ordering and timing, never the authority to steal a live device.
"""
import json
import sys
import os
import sqlite3
import threading
import time
from contextlib import contextmanager
from pathlib import Path

if os.name == "nt":
    import msvcrt
else:
    import fcntl

def _databases():
    storage = str(Path(__file__).resolve().parents[3]/"Launcher"/"Storage")
    if storage not in sys.path:
        sys.path.insert(0, storage)
    from studio_emplacement import emplacement
    return Path(emplacement("Databases"))

BASE = Path(os.environ.get("GROK_HARDWARE_DIR") or
            _databases()/"Workshop"/"Hardware")
LOCAL = threading.Lock()
LIVE = set()
_HANDLES = {}


@contextmanager
def _lease_file():
    path = BASE/"leases"
    if os.name == "nt":
        with open(path, "a+b", buffering=0) as f:
            yield f
        return
    # POSIX record locks belong to the process. Closing even a second
    # descriptor for the same file would release every live thread's locks.
    with LOCAL:
        if path not in _HANDLES:
            _HANDLES[path] = [open(path, "a+b", buffering=0), 0]
        _HANDLES[path][1] += 1
        f = _HANDLES[path][0]
    try:
        yield f
    finally:
        with LOCAL:
            _HANDLES[path][1] -= 1
            if not _HANDLES[path][1]:
                _HANDLES.pop(path)[0].close()


def _lock(file, ticket):
    file.seek(ticket)
    try:
        if os.name == "nt":
            msvcrt.locking(file.fileno(), msvcrt.LK_NBLCK, 1)
        else:
            fcntl.lockf(file.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB, 1, ticket)
        return True
    except (BlockingIOError, PermissionError):
        return False


def _unlock(file, ticket):
    file.seek(ticket)
    if os.name == "nt":
        msvcrt.locking(file.fileno(), msvcrt.LK_UNLCK, 1)
    else:
        fcntl.lockf(file.fileno(), fcntl.LOCK_UN, 1, ticket)


def connect():
    BASE.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(BASE/"queue.sqlite", timeout=30, isolation_level=None)
    db.row_factory = sqlite3.Row
    db.execute("""CREATE TABLE IF NOT EXISTS work(
        id INTEGER PRIMARY KEY AUTOINCREMENT, resource TEXT, step TEXT, job TEXT,
        worker TEXT, pid INTEGER, state TEXT, queued REAL, started REAL, ended REAL)""")
    db.execute("CREATE INDEX IF NOT EXISTS slots ON work(resource,ended,id)")
    db.execute("CREATE INDEX IF NOT EXISTS retention ON work(ended)")
    return db


def _claim(db, file, resource, ticket, capacity):
    with LOCAL:
        db.execute("BEGIN IMMEDIATE")
        try:
            active = 0
            waiting = []
            for row in db.execute("SELECT id,started FROM work WHERE resource=? AND ended IS NULL ORDER BY id", (resource,)):
                i = row['id']
                if i not in LIVE and _lock(file,i):
                    _unlock(file,i)
                    db.execute("UPDATE work SET ended=?,state='abandoned' WHERE id=?", (time.time(),i))
                elif row['started'] is not None:
                    active += 1
                else:
                    waiting.append(i)
            ok = active < capacity and ticket in waiting[:capacity-active]
            if ok:
                db.execute("UPDATE work SET started=?,state='running' WHERE id=?", (time.time(),ticket))
            db.commit()
            return ok
        except BaseException:
            db.rollback()
            raise


@contextmanager
def reserve(resource, step, timeout=720):
    if resource not in ("gpu","cpu"):
        raise ValueError(resource)
    capacity = 1 if resource=="gpu" else 2
    db = connect()
    ticket = None
    state = "failed"
    try:
        with _lease_file() as file:
            with LOCAL:
                db.execute("BEGIN IMMEDIATE")
                db.execute("DELETE FROM work WHERE ended < ?", (time.time()-14*86400,))
                ticket = db.execute("""INSERT INTO work(resource,step,job,worker,pid,state,queued)
                    VALUES(?,?,?,?,?,'queued',?)""", (resource, step, os.getenv("WORKSHOP_JOB",""),
                    os.getenv("WORKSHOP_WORKER",""), os.getpid(), time.time())).lastrowid
                if not _lock(file,ticket):
                    raise RuntimeError("Could not acquire lease")
                db.commit()
                LIVE.add(ticket)
            try:
                until = time.monotonic()+timeout
                while not _claim(db,file,resource,ticket,capacity):
                    if time.monotonic() >= until:
                        state = "timeout"
                        raise TimeoutError(f"Workshop {resource} queue timeout: {step}")
                    time.sleep(0.25)
                yield ticket
                state = "done"
            finally:
                with LOCAL:
                    LIVE.discard(ticket)
                    db.execute("UPDATE work SET state=?,ended=? WHERE id=?", (state,time.time(),ticket))
                    _unlock(file,ticket)
    finally:
        db.close()


def run():
    """Admit a native program before it allocates hardware. Forward its exit status."""
    import argparse
    import subprocess
    cli = argparse.ArgumentParser()
    cli.add_argument("--timeout", type=float)
    cli.add_argument("resource", choices=("cpu","gpu"))
    cli.add_argument("step")
    cli.add_argument("executable")
    cli.add_argument("args", nargs=argparse.REMAINDER)
    opts = cli.parse_args()
    startup = None
    if os.name == "nt":
        startup = subprocess.STARTUPINFO()
        startup.dwFlags |= subprocess.STARTF_USESHOWWINDOW
        startup.wShowWindow = subprocess.SW_HIDE
    with reserve(opts.resource, opts.step):
        # Waiting for a slot never consumes the executable's own time budget.
        status = subprocess.run([opts.executable, *opts.args], timeout=opts.timeout,
                                startupinfo=startup).returncode
        if status:
            raise SystemExit(status)


if __name__=="__main__":
    import sys
    if sys.argv[1:]:
        run()
    else:
        db = connect()
        print(json.dumps([dict(r) for r in db.execute("SELECT * FROM work ORDER BY id DESC LIMIT 200")], indent=2))
        db.close()
