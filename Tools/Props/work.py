"""Reserve hardware in the process doing the work. A killed Blender drops the lease."""
from pathlib import Path
import runpy
import sys

here = Path(__file__).resolve().parent
sys.path.insert(0, str(here.parents[1]/"Workshop"/"Core"))
from materiel import reserve

i = sys.argv.index("--")+1
step = sys.argv.pop(i)
resource = {"build.py":"gpu","render_board.py":"gpu","asset_qa.py":"cpu"}[step]
with reserve(resource,"props/"+step):
    runpy.run_path(str(here/step),run_name="__main__")
