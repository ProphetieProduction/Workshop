"""Package and exercise one header-based studio runtime, Windows x64."""
import argparse
from pathlib import Path
import shutil
import tempfile
from editor_checks import run, unreal_host, unity_host


def check(name, engine, unity, vc, dest):
    base = Path(__file__).resolve().parent/name
    dest.mkdir(parents=True)
    include = dest/"Include"
    include.mkdir()
    shutil.copy(base/(name+".h"),include)
    assets = dest/"Assets"/("Grok"+name)
    plugins = assets/"Plugins/x86_64"
    plugins.mkdir(parents=True)
    shutil.copy(base/(name+".cs"),assets)
    with tempfile.TemporaryDirectory(prefix="studio-runtime-") as tmp:
        root = Path(tmp)
        dll = plugins/("Grok"+name+".dll")
        line = (f'call "{vc}" && cl /nologo /std:c++20 /EHsc /MD /utf-8 /W4 /LD '
                f'/Fo"{root}/bridge.obj" /Fe:"{dll}" "{base}/Bridge.cpp" /link /IMPLIB:"{root}/bridge.lib"')
        script=root/"compile.cmd"
        script.write_text("@echo off\n"+line+"\n",encoding="utf8")
        run("cpu","cmd.exe","/d","/c",script)
        ue,cs = root/"UE",root/"Unity"
        module = name+"Proof"
        shutil.copytree(include,ue/"Source"/module)
        comparison = ""
        if name == "Injury":
            reference = base.parents[2]/"Productions/Games/Urban-Brawl/Source/UrbanBrawl/NeutralState.h"
            shutil.copy(reference,ue/"Source"/module)
            comparison = '#include "NeutralState.h"'
        shutil.copytree(dest/"Assets",cs/"Assets")
        source = (base/"Cases.cpp").read_text(encoding="utf8")
        managed = (base/"Cases.cs").read_text(encoding="utf8")
        unreal_host(ue,dest,engine,module,'''#include "CoreMinimal.h"
#include "Modules/ModuleManager.h"
#include "Misc/CoreDelegates.h"
#include "NAME.h"
COMPARISON

class FStudioTest : public FDefaultGameModuleImpl {
    static void Run(){
        static bool Ran=false;
        if(Ran)return;
        Ran=true;
        bool Ok=true;
        auto Expect=[&](bool Pass,int N){
            if(!Pass){Ok=false;UE_LOG(LogTemp,Error,TEXT("NAME failed %d"),N);}
        };
        CASES
        if(Ok){UE_LOG(LogTemp,Display,TEXT("NAMEProof Unreal passed"));}
        FPlatformMisc::RequestExit(false);
    }
    void StartupModule() override {FCoreDelegates::OnBeginFrame.AddStatic(&Run);}
};
IMPLEMENT_PRIMARY_GAME_MODULE(FStudioTest,NAMEProof,"NAMEProof");
'''.replace("NAME",name).replace("COMPARISON",comparison).replace("CASES",source))
        unity_host(cs,dest,unity,module,managed)
    print(name+" passed in both editors.")


if __name__=="__main__":
    cli=argparse.ArgumentParser()
    cli.add_argument("name",choices=["Greenhouse","Craft","Injury"])
    for arg in ("engine","unity","output"):
        cli.add_argument("--"+arg,type=Path,required=True)
    cli.add_argument("--vc",type=Path,default=Path("C:/Program Files/Microsoft Visual Studio/2022/Community/VC/Auxiliary/Build/vcvars64.bat"))
    a=cli.parse_args()
    check(a.name,a.engine,a.unity,a.vc,a.output.resolve())
