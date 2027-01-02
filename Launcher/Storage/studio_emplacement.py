"""Studio folders come from the Launcher studio settings (studio.js)."""
import subprocess
from pathlib import Path

_STUDIO_JS = Path(__file__).resolve().parent / "studio.js"


def emplacement(key, engine=None):
    engine = str(Path(engine).resolve() if engine else _STUDIO_JS.parents[2])
    code = "const s=require(process.argv[1]);process.stdout.write(s.emplacement(process.argv[2],process.argv[3]));"
    return subprocess.check_output(["node", "-e", code, str(_STUDIO_JS), key, engine], text=True).strip()
