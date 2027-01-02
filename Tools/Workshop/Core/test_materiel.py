"""Exercise real cross-process leases in an isolated directory. No GPU required."""
from pathlib import Path as _RootPath
from runpy import run_path as _load_studio
_load_studio(str(_RootPath(__file__).resolve().parents[3] / "Launcher/Storage/studio_temp.py"))["redirect"]()
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time
import unittest
from unittest.mock import patch

import materiel as m


class HardwareTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.base = Path(tmp.name)
        p = patch.object(m,"BASE", self.base)
        p.start()
        self.addCleanup(p.stop)

    def rows(self):
        db = m.connect()
        try:
            return db.execute("SELECT * FROM work ORDER BY id").fetchall()
        finally:
            db.close()

    def worker(self,label,seconds,resource="gpu"):
        script = ("import time, materiel as m\n"
                  f"with m.reserve({resource!r}, {label!r}, timeout=10): time.sleep({seconds})")
        p = subprocess.Popen([sys.executable,"-B","-c",script],cwd=Path(m.__file__).parent,
                             env={**os.environ,"GROK_HARDWARE_DIR":str(self.base)})
        self.addCleanup(self.stop,p)
        return p

    def stop(self,p):
        if p.poll() is None:
            p.kill()
        p.wait(timeout=10)

    def until(self,step,state):
        end = time.monotonic()+10
        while time.monotonic()<end:
            if any(r["step"]==step and r["state"]==state for r in self.rows()):
                return
            time.sleep(.03)
        self.fail(f"{step} never reached {state}")

    def test_crash_and_fifo(self):
        p = self.worker("stopped",60)
        self.until("stopped","running")
        a = self.worker("voice",.2)
        self.until("voice","queued")
        b = self.worker("render",.2)
        self.until("render","queued")
        with m.reserve("cpu","parallel"):
            self.assertEqual(self.rows()[0]["state"],"running")
        self.stop(p)
        for child in [a,b]:
            self.assertEqual(child.wait(timeout=10),0)
        rows = self.rows()
        self.assertEqual([r["state"] for r in rows],["abandoned","done","done","done"])
        self.assertLessEqual(rows[1]["ended"],rows[2]["started"])

    def test_release_does_not_drop_other_slots(self):
        with m.reserve("gpu", "voice"):
            with m.reserve("cpu", "mesh"):
                pass
            renderer = self.worker("renderer", .15)
            self.until("renderer", "queued")
            time.sleep(.35)
            self.assertEqual(self.rows()[-1]["state"], "queued")
        self.assertEqual(renderer.wait(timeout=10), 0)

    def test_native_process_waits_before_launch_and_propagates_exit(self):
        target = self.base/"space in filename"
        args = [sys.executable,"-B",m.__file__,"--timeout","2","gpu","loft",
                sys.executable,"-c","import pathlib,sys; pathlib.Path(sys.argv[1]).write_text(sys.argv[2]); sys.exit(7)",
                str(target),"--flag"]
        with m.reserve("gpu","props"):
            p = subprocess.Popen(args,env={**os.environ,"GROK_HARDWARE_DIR":str(self.base)})
            self.addCleanup(self.stop,p)
            self.until("loft","queued")
            self.assertFalse(target.exists())
        self.assertEqual(p.wait(timeout=10),7)
        self.assertEqual(target.read_text(),"--flag")
        first,second = self.rows()
        self.assertGreaterEqual(second["started"],first["ended"])
        self.assertEqual(second["state"],"failed")

    def test_twelve_producers(self):
        # Real processes, short synthetic work, no device or provider needed.
        with m.reserve("gpu", "gate"):
            procs = [self.worker(f"item-{i}", .06) for i in range(12)]
            for i in range(12):
                self.until(f"item-{i}", "queued")
        for p in procs:
            self.assertEqual(p.wait(timeout=15), 0)
        rows = self.rows()
        self.assertEqual(len(rows), 13)
        self.assertTrue(all(r["state"] == "done" for r in rows))
        for prev, nxt in zip(rows, rows[1:]):
            self.assertLessEqual(prev["ended"], nxt["started"])

    def test_timeout_failure_and_limits(self):
        with m.reserve("cpu","first"), m.reserve("cpu","second"):
            with self.assertRaises(TimeoutError):
                with m.reserve("cpu","third",timeout=0):
                    self.fail()
        with self.assertRaises(ValueError):
            with m.reserve("gpu","error"):
                raise ValueError("test")
        with m.reserve("gpu","again",timeout=0):
            pass
        self.assertEqual([r["state"] for r in self.rows()],["done","done","timeout","failed","done"])


if __name__=="__main__":
    unittest.main()
