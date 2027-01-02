"""Launch a clean Windows player and build the same installed project for Android."""
import argparse
import hashlib
import json
from pathlib import Path
import runpy
import shutil
import subprocess
import zipfile
from editor_checks import put, run

here=Path(__file__).resolve().parent
probe=runpy.run_path(str(here/"android-check.py"))
windows="""
using UnityEditor;
using UnityEditor.Build.Reporting;
using UnityEditor.SceneManagement;
using UnityEngine;
public static class WindowsProbe {
    public static void Build(){
        var scene=EditorSceneManager.NewScene(NewSceneSetup.EmptyScene,NewSceneMode.Single);
        new GameObject("Camera").AddComponent<Camera>();
        EditorSceneManager.SaveScene(scene,"Assets/Probe.unity");
        var result=BuildPipeline.BuildPlayer(new[]{"Assets/Probe.unity"},"Win/Probe.exe",
            BuildTarget.StandaloneWindows64,BuildOptions.Development);
        if(result.summary.result!=BuildResult.Succeeded)throw new System.Exception("Windows build failed");
    }
}
"""
def verify(root,files):
    for key,digest in files.items():
        if hashlib.sha256((root/key).read_bytes()).hexdigest()!=digest:
            raise ValueError("Installed file changed: "+key)

def check(a):
    out=a.output.resolve()
    out.mkdir(parents=True)
    with probe["scratch"]() as project:
        put(project/"Packages/manifest.json",'{"dependencies":{"com.unity.modules.physics":"1.0.0"}}')
        put(project/"ProjectSettings/ProjectVersion.txt","m_EditorVersion: "+a.unity.parents[1].name+"\n")
        for name in ("Greenhouse","Craft","Injury"):
            put(project/"Assets"/(name+"Proof.cs"),(here/name/"Cases.cs").read_text(encoding="utf8"))
        put(project/"Assets/Probe.cs",probe["runtime"].replace('Debug.Log("Grok portable passed on "+Application.platform);',
            'Debug.Log("Grok portable passed on "+Application.platform); if(!Application.isEditor)Application.Quit();'))
        put(project/"Assets/Editor/WindowsProbe.cs",windows)
        put(project/"Assets/Editor/AndroidProbe.cs",probe["builder"].replace("WINDOWS_TEST","").replace("CONFIGURE_IMPORTS",""))
        subprocess.run(["node",str(here.parents[1]/"Launcher/kits.js"),"install",a.id,str(project)],check=True)
        receipt=project/"GrokReceipts"/a.id/"Portable.json"
        files=json.loads(receipt.read_text())["sha256"]
        verify(project,files)
        for platform,target in (("Windows","Win64"),("Android","Android")):
            run("gpu",a.unity,"-batchmode","-nographics","-quit","-buildTarget",target,
                "-projectPath",project,"-executeMethod",platform+"Probe.Build",
                "-logFile",out/(platform+".log"),"-job-worker-count","2")
            verify(project,files)
            if platform=="Windows":
                log=out/"Player.log"
                run("gpu",project/"Win/Probe.exe","-batchmode","-nographics","-logFile",log)
                if "Grok portable passed on WindowsPlayer" not in log.read_text(errors="replace"):
                    raise RuntimeError("Player did not complete")
                print("Windows player passed",flush=True)
        with zipfile.ZipFile(project/"Probe.apk") as apk:
            for name in ("GrokSocial","GrokStory","GrokObjects","GrokGreenhouse","GrokCraft","GrokInjury","il2cpp"):
                binary=apk.read("lib/arm64-v8a/lib"+name+".so")
                if binary[:5]!=b"\x7fELF\x02" or binary[18:20]!=b"\xb7\0":
                    raise ValueError(name)
        shutil.copy(receipt,out)
        shutil.copy(project/"Probe.apk",out)
    print("Launcher Unity installation passed, Android ARM64 build only")

if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--id",required=True)
    parser.add_argument("--unity",type=Path,required=True)
    parser.add_argument("--output",type=Path,required=True)
    check(parser.parse_args())
