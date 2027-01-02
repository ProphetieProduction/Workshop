"""Exercise a pinned Launcher revision in a fresh Win64 project."""
from pathlib import Path
import argparse
import tempfile
import subprocess
from editor_checks import unreal_host

source = '''
#include "CoreMinimal.h"
#include "Modules/ModuleManager.h"
#include "Misc/CoreDelegates.h"
#include "Simulation/Pay.h"
#include "Story.h"
#include "UnrealFocus.h"
#include "Craft.h"
#include "Greenhouse.h"
#include "Injury.h"
#include <exception>
class FInstalled : public FDefaultGameModuleImpl {
    void StartupModule() override { FCoreDelegates::OnBeginFrame.AddStatic(&Run); }
    static void Run(){
        static bool ran=false;
        if(ran)return;
        ran=true;
        Civil::Balance books{10,50};
        bool rejected=false;
        try { Social::Story invalid("{}","{}"); }
        catch(const std::exception&) { rejected=true; }
        if(rejected && Civil::Settle(books,10) && books.Cash==20 && books.Counterparty==40){
            UE_LOG(LogTemp,Display,TEXT("InstalledProof Unreal passed"));
        }
        FPlatformMisc::RequestExit(false);
    }
};
IMPLEMENT_PRIMARY_GAME_MODULE(FInstalled,InstalledProof,"InstalledProof");
'''

def install(project):
    build=project/"Source/InstalledProof/InstalledProof.Build.cs"
    before=build.read_bytes()
    subprocess.run(["node",str(Path(__file__).resolve().parents[2]/"Launcher/kits.js"),
                    "install",args.id,str(project)],check=True)
    if (project/"GrokReceipts"/args.id/"Build.cs.original").read_bytes()!=before:
        raise RuntimeError("Original module rules missing")

if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--id",required=True)
    parser.add_argument("--engine",type=Path,required=True)
    parser.add_argument("--output",type=Path,required=True)
    args=parser.parse_args()
    args.output.mkdir(parents=True)
    with tempfile.TemporaryDirectory(prefix="grok-installed-") as temp:
        unreal_host(Path(temp),args.output.resolve(),args.engine,"InstalledProof",source,install=install)
    print("Launcher installation passed")
