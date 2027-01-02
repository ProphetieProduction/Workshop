"""Build a small ARM64 IL2CPP player with the studio Android kit."""
import argparse
import hashlib
import json
from contextlib import contextmanager
import os
from pathlib import Path
import shutil
import tempfile
import zipfile
from editor_checks import put, run


@contextmanager
def scratch():
    base = Path(tempfile.gettempdir()).resolve()
    project = Path(tempfile.mkdtemp(prefix="grok-apk-", dir=base))
    try:
        yield project
    finally:
        if project.resolve().parent != base or project.is_symlink():
            raise RuntimeError("Unexpected temporary project path")
        # Gradle intermediates can exceed MAX_PATH on Windows.
        shutil.rmtree(("\\\\?\\" if os.name=="nt" else "") + str(project))

runtime = '''
using UnityEngine;
using Grok.Social;
using Grok.Objects;

public static class PortableProbe {
    [RuntimeInitializeOnLoadMethod]
    public static void Test() {
        GreenhouseProof.Run();
        CraftProof.Run();
        InjuryProof.Run();
        var agent=new World();
        var wages=new Envelope{Wage=90};
        var cash=new Balance();
        var shift=new PayContext{Month=1,Verified=1,CanClaim=1,CanCall=1};
        if(wages.Payroll(ref cash,shift,PayAction.Ask,PayTerms.Defaults)!=PayResult.Quoted ||
           wages.Payroll(ref cash,shift,PayAction.Accept,PayTerms.Defaults)!=PayResult.Advanced ||
           cash.Cash!=18 || !cash.Settle(-1) || cash.Counterparty!=-17)
            throw new System.Exception("Advance");
        var input=new Stimulus{Distance=4,FirstHit=2,Eligible=1,Energy=1,Screens=1,Facing=1};
        var reading=input.Perceive(Senses.Defaults);
        var heard=reading.Witness(1,2,3,4,5,6,.2f);
        if(reading.Seen!=0 || !agent.Valid(heard) || heard.Subject!=5)
            throw new System.Exception("Occluded actor");
        var visit=agent.At(new Shift{End=1},315,Goal.Visit,5,0,false,false,310);
        if(visit.What!=Activity.Shopping)throw new System.Exception("Visit");
        var gesture=new Gesture();
        var a=new[]{new Offer{Action=8701,Reach=1}};
        if(gesture.Choose(7,.1f,a,8701,Grok.Objects.Input.Press,0).Effect!=8701)
            throw new System.Exception("Interaction");
        var c=new Grok.Objects.Cursor();
        if(c.Tick(Policy.Defaults,new Hit{Object=2,Type=Kind.Chair},default,
                   Grok.Objects.Input.Press,0,0).Effect!=Verb.Sit)
            throw new System.Exception("Seat");
        try{
            using(var story=new Story("{}","{}")){
                Debug.Log(story.Describe()+story.Act("next",1)+story.Save());
            }
            throw new System.Exception("Empty story accepted");
        }catch(System.ArgumentException){}
        Debug.Log("Grok portable passed on "+Application.platform);
    }
}
'''
builder = '''
using UnityEditor;
using UnityEditor.Build;
using UnityEditor.Build.Reporting;
using UnityEditor.SceneManagement;
using UnityEngine;
public static class AndroidProbe {
    public static void Build(){
        WINDOWS_TEST
        var scene=EditorSceneManager.NewScene(NewSceneSetup.EmptyScene,NewSceneMode.Single);
        new GameObject("Camera").AddComponent<Camera>();
        EditorSceneManager.SaveScene(scene,"Assets/Probe.unity");
        PlayerSettings.SetScriptingBackend(NamedBuildTarget.Android,ScriptingImplementation.IL2CPP);
        PlayerSettings.Android.targetArchitectures=AndroidArchitecture.ARM64;
        PlayerSettings.SetApplicationIdentifier(NamedBuildTarget.Android,"studio.grok.portableprobe");
        PlayerSettings.Android.minSdkVersion=AndroidSdkVersions.AndroidApiLevel25;
        EditorUserBuildSettings.buildAppBundle=false;
        CONFIGURE_IMPORTS
        var result=BuildPipeline.BuildPlayer(new[]{"Assets/Probe.unity"},"Probe.apk",
            BuildTarget.Android,BuildOptions.Development);
        if(result.summary.result!=BuildResult.Succeeded)throw new System.Exception("Player failed");
    }
}
'''
configure = '''
        foreach(var plugin in PluginImporter.GetAllImporters()){
            if(!plugin.assetPath.EndsWith(".so")||!plugin.assetPath.StartsWith("Assets/Grok"))continue;
            plugin.SetCompatibleWithAnyPlatform(false);
            plugin.SetCompatibleWithEditor(false);
            plugin.SetCompatibleWithPlatform(BuildTarget.Android,true);
            plugin.SetPlatformData(BuildTarget.Android,"CPU","ARM64");
            plugin.SaveAndReimport();
        }
'''

if __name__ == "__main__":
    cli = argparse.ArgumentParser()
    cli.add_argument("--windows", type=Path, nargs="+", help="Checked Windows kit roots, together covering all modules")
    for opt in ("kit","unity","output"):
        cli.add_argument("--"+opt, required=True, type=Path)
    a = cli.parse_args()
    dest = a.output.resolve()
    dest.mkdir(parents=True)
    assets = dest/"Assets"
    shutil.copytree(a.kit/"Assets",assets)
    libraries = ("GrokSocial","GrokStory","GrokObjects","GrokGreenhouse","GrokCraft","GrokInjury")
    if a.windows:
        for folder in a.windows:
            for dll in (folder/"Assets").glob("Grok*/Plugins/x86_64/Grok*.dll"):
                module = dll.parents[2]
                target = assets/module.name
                if dll.stem not in libraries or not (target/"Plugins/Android/arm64-v8a"/("lib"+dll.stem+".so")).exists():
                    raise ValueError("Unexpected plugin "+str(dll))
                for script in target.glob("*.cs"):
                    if (module/script.name).read_bytes()!=script.read_bytes():
                        raise ValueError("Binding mismatch for "+script.name)
                out = assets/dll.relative_to(folder/"Assets")
                out.parent.mkdir(parents=True,exist_ok=True)
                if out.exists():
                    raise ValueError("Duplicate "+dll.name)
                shutil.copy(dll,out)
        if {f.stem for f in assets.rglob("*.dll")}!=set(libraries):
            raise ValueError("Incomplete Windows kit")
    with scratch() as project:
        shutil.copytree(assets,project/"Assets")
        for name in ("Greenhouse","Craft","Injury"):
            shutil.copy(Path(__file__).parent/name/"Cases.cs",project/"Assets"/(name+"Proof.cs"))
        put(project/"Packages/manifest.json",'{"dependencies":{"com.unity.modules.physics":"1.0.0"}}')
        put(project/"ProjectSettings/ProjectVersion.txt","m_EditorVersion: "+a.unity.parents[1].name+"\n")
        put(project/"Assets/Probe.cs",runtime)
        put(project/"Assets/Editor/AndroidProbe.cs",builder.replace("CONFIGURE_IMPORTS",configure).replace("WINDOWS_TEST","PortableProbe.Test();" if a.windows else ""))
        run("gpu",a.unity,"-batchmode","-nographics","-quit","-buildTarget","Android",
            "-projectPath",project,"-executeMethod","AndroidProbe.Build",
            "-logFile",dest/"android.log","-job-worker-count","2")
        with zipfile.ZipFile(project/"Probe.apk") as apk:
            for name in (*libraries,"il2cpp"):
                binary = apk.read("lib/arm64-v8a/lib"+name+".so")
                if binary[:5]!=b"\x7fELF\x02" or binary[18:20]!=b"\xb7\0":
                    raise ValueError("Expected ARM64 ELF for "+name)
                print(name,len(binary))
        shutil.copy(project/"Probe.apk",dest)
        shutil.copy(a.kit/"nlohmann-json-LICENSE.txt",dest)
        for plugin in (project/"Assets").glob("Grok*/**/*.meta"):
            put(dest/plugin.relative_to(project),plugin.read_text())
        put(dest/"Portable.json",json.dumps({
            "tool":"Launcher/Portable/android-check.py","version":2,"unity":a.unity.parents[1].name,
            "recipe":"Android ARM64 IL2CPP","windowsEditor":bool(a.windows),
            "sources":[str(p.resolve()) for p in [a.kit,*(a.windows or [])]],
            "sha256":{p.relative_to(dest).as_posix():hashlib.sha256(p.read_bytes()).hexdigest()
                      for p in sorted(assets.rglob("*")) if p.is_file()}
        },indent=2))
