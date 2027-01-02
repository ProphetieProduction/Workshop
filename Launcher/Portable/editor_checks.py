"""Minimal queued Win64 editor hosts for portable runtime checks."""
import json
from pathlib import Path
import subprocess
import sys

queue = Path(__file__).resolve().parents[2] / "Tools/Workshop/Core/materiel.py"


def run(resource, *args):
    subprocess.run([sys.executable, "-B", queue, "--timeout", "480", resource,
                    "portable/editors", *args], check=True)


def put(path, text):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf8")


def unreal_host(project, output, engine, name, source, dependencies=(), install=None):
    game = project / (name+".uproject")
    put(game, json.dumps(dict(FileVersion=3, Modules=[
        dict(Name=name, Type="Runtime", LoadingPhase="Default")])))
    src = project / "Source"
    for suffix, kind in [("", "Game"), ("Editor", "Editor")]:
        target = name + suffix
        put(src / (target+".Target.cs"), f'''using UnrealBuildTool;
public class {target}Target : TargetRules {{
    public {target}Target(TargetInfo t) : base(t) {{
        Type=TargetType.{kind};
        DefaultBuildSettings=BuildSettingsVersion.Latest;
        IncludeOrderVersion=EngineIncludeOrderVersion.Latest;
        ExtraModuleNames.Add("{name}");
    }}
}}''')
    deps = ",".join(json.dumps(x) for x in ("Core", "CoreUObject", "Engine", *dependencies))
    put(src/name/(name+".Build.cs"), f'''using UnrealBuildTool;
public class {name} : ModuleRules {{
    public {name}(ReadOnlyTargetRules t) : base(t) {{
        PCHUsage=PCHUsageMode.NoPCHs;
        {'' if install else 'bEnableExceptions=true;'}
        PrivateDependencyModuleNames.AddRange(new[]{{{deps}}});
    }}
}}''')
    put(src/name/(name+".cpp"), source)
    if install:
        install(project)
    run("cpu", engine/"Build/BatchFiles/Build.bat", name+"Editor", "Win64", "Development",
        "-Project="+str(game), "-NoHotReloadFromIDE", "-MaxParallelActions=2", "-WaitMutex")
    log = output/"unreal.log"
    run("gpu", engine/"Binaries/Win64/UnrealEditor-Cmd.exe", game, "-game", "/Engine/Maps/Entry", "-nullrhi",
        "-unattended", "-nosound", "-nosplash", "-NoP4", "-abslog="+str(log))
    if name+" Unreal passed" not in log.read_text(errors="replace"):
        raise RuntimeError("Unreal did not complete the rehearsal")


def unity_host(project, output, exe, name, source, modules=()):
    put(project/"Packages/manifest.json", json.dumps({"dependencies":{
        "com.unity.modules."+m:"1.0.0" for m in modules}}))
    put(project/"Assets/Editor"/(name+".cs"), source)
    log = output/"unity.log"
    run("gpu", exe, "-batchmode", "-nographics", "-quit", "-projectPath", project,
        "-executeMethod", name+".Run", "-logFile", log)
    if name+" Unity passed" not in log.read_text(errors="replace"):
        raise RuntimeError("Unity did not complete the rehearsal")
