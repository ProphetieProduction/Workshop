"""Run the Workshop controls in memory, then inspect every exported recipe locally."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile

HERE = Path(__file__).resolve().parent
sys.dont_write_bytecode = True
sys.path.insert(0, str(HERE.parents[1] / "Tools" / "Library"))
from ImportDraft import inspect_recipe

drafts = json.loads(subprocess.check_output(["node", "test.js", "--recipes"], cwd=HERE))
assert len(drafts) == 16
with tempfile.TemporaryDirectory(dir=HERE) as directory:
    for i, data in enumerate(drafts):
        file = Path(directory) / f"trial-{i}.json"
        file.write_text(json.dumps(data), encoding="utf8")
        trial = inspect_recipe(file)
        assert not trial.candidate and len(trial.settings) == 6
print("PASS  All 16 Workshop variants opened as drafts through ImportDraft.inspect_recipe.")
