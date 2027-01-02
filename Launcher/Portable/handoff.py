"""Pack a verified Unreal/Unity suite for explicit Launcher import."""
import argparse
import hashlib
import json
from pathlib import Path
import zipfile


def digest(data):
    return hashlib.sha256(data).hexdigest()


def package(root, target, name):
    receipt = (root/"Portable.json").read_bytes()
    entries = json.loads(receipt)["sha256"]
    with zipfile.ZipFile(target/name,"x",compression=zipfile.ZIP_DEFLATED,compresslevel=1) as archive:
        for rel,expected in entries.items():
            if not rel.startswith(("Include/","Source/","Assets/")) or ".." in rel or "\\" in rel:
                raise ValueError(rel)
            file = (root/rel).resolve()
            if root.resolve() not in file.parents:
                raise ValueError(rel)
            data = file.read_bytes()
            if digest(data)!=expected:
                raise ValueError("Changed kit member "+rel)
            archive.writestr(rel,data)
        archive.writestr("Portable.json",receipt)
        archive.write(root/"nlohmann-json-LICENSE.txt","nlohmann-json-LICENSE.txt")
    return dict(file=name,sha256=digest((target/name).read_bytes()),source=digest(receipt))


if __name__ == "__main__":
    parser=argparse.ArgumentParser()
    for option in ("unreal","unity","output"):
        parser.add_argument("--"+option,type=Path,required=True)
    args=parser.parse_args()
    proof=json.loads((args.unreal/"Portable.json").read_text())
    if Path(proof["sources"][1]).resolve()!=args.unity.resolve():
        raise ValueError("Use the Unity kit tested with this Unreal revision")
    args.output.mkdir(parents=True)
    sources=[package(args.unreal,args.output,"Unreal59-Win64.zip"),
             package(args.unity,args.output,"Unity6-Win64-Android.zip")]
    (args.output/"Handoff.json").write_text(json.dumps(dict(tool="Launcher/Portable",version=1,
        recipe="Studio kits",parameters=proof["parameters"],sources=sources),indent=2))
