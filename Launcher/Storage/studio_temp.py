"""Python counterpart of chemins.tempStudio. Never start a server or run cleanup here."""
import os
from pathlib import Path
import re
import tempfile

_ROOT = Path(__file__).resolve().parents[2]


def _studio():
    workshop = _ROOT / "Tools" / "Workshop"
    if not (workshop / "RECIPE.md").is_file():
        workshop = _ROOT / "Launcher"
    root = Path(os.environ.get("GROK_TEMP") or workshop / "Workspace" / "Temp").absolute()
    task = os.environ.get("GROK_TRIAL_ID")
    if task is not None and not re.fullmatch(r"T-[0-9]+", task):
        raise ValueError("Invalid trial task id")
    target = root / task if task else root
    for folder in (root, target) if task else (root,):
        folder.mkdir(parents=True, exist_ok=True)
        if folder.is_symlink() or getattr(folder.lstat(), "st_file_attributes", 0) & 0x400:
            raise ValueError("Linked scratch folder")
    return target


def studio_folder(prefix):
    if not re.fullmatch(r"[A-Za-z0-9_-]+", prefix):
        raise ValueError("Invalid trial prefix")
    return Path(tempfile.mkdtemp(prefix=prefix, dir=_studio()))


def redirect():
    """Keep a caller's separate sandbox. An assigned trial always owns its work."""
    current = Path(tempfile.gettempdir()).absolute()
    local = Path(os.environ.get("LOCALAPPDATA") or Path.home() / "AppData" / "Local")
    if "GROK_TRIAL_ID" not in os.environ and current not in (local / "Temp", Path("/tmp"), Path("/var/tmp")):
        return
    dest = str(_studio())
    tempfile.tempdir = dest
    os.environ.update(TEMP=dest, TMP=dest, TMPDIR=dest)
    os.environ.setdefault("GIT_CEILING_DIRECTORIES", dest)
