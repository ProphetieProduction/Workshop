"""Exercise identical gesture sequences in both editor hosts."""
import argparse
from pathlib import Path
import shutil
import sys
import tempfile

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from editor_checks import unreal_host, unity_host

# Generate native and managed callers from one set of expected actions.
def cases(managed):
    lines = []
    def emit(text):
        lines.append(text.replace("::", ".") if managed else text)

    def check(kind, event, effect="None", *, flags="0", reason="Ready", seconds=0,
              distance=1, high=0, charge=50, dt=0, toggle=False, assisted=False,
              target=1, prompt=None, extra=None):
        def num(v):
            return str(float(v))+"f"
        args = [str(target), "Kind::"+kind, "0" if flags=="0" else "Flags::"+flags,
                num(distance), num(high), num(seconds)]
        if managed:
            fields = ["Object","Type","Flags","Distance","AboveFeet","Seconds"]
            hit = "new Hit{"+",".join(k+"="+v for k,v in zip(fields,args))+"}"
            empty = "new Hit()"
        else:
            hit = "Hit{"+",".join(args)+"}"
            empty = "Hit{}"
        a,b = (empty, hit) if assisted else (hit, empty)
        fn = "c.Tick(p," if managed else "Tick(c,p,"
        emit(f"r={fn}{a},{b},Input::{event},{num(dt)},{num(charge)},{str(toggle).lower()});")
        expr = f"r.Effect==Verb::{effect} && r.Block==Reason::{reason}"
        if prompt:
            expr += " && r.Prompt==Verb::"+prompt
        if extra:
            expr += " && "+extra
        emit(f"Expect({expr},{len(lines)});")

    check("Pickup","Press",flags="Covered",reason="Covered")
    check("Pickup","Press",high=1.31,reason="TooHigh")
    check("Pickup","Press","Inspect",high=1.3,assisted=True)
    check("Pickup","Confirm",flags="NoSpace",reason="Full")
    check("Pickup","Confirm","Take")
    check("Pickup","Confirm",flags="Taken",extra="r.Target==0")
    check("Exhibit","Press","Inspect")
    check("Exhibit","Confirm",prompt="None")
    check("Exhibit","Cancel")
    check("Chair","Press","Sit")
    check("Scenery","Step","Stand",target=0,extra="r.Target==1")
    check("Bunk","Press",flags="Occupied",reason="Occupied")
    check("Bunk","Press","LieDown")
    check("Bunk","Press","Stand")
    check("Hatch","Press","Seal",flags="NeedsSeal")
    check("Hatch","Press","Open")
    check("Panel","Press","MovePanel")
    check("Station","Press",distance=1.5,extra="r.Target==0")
    check("Station","Press",charge=70,extra="r.Target==0")
    check("Station","Press","Refill",charge=69,extra="r.FillTo==100")
    emit("p.Capacity=200; p.RefillBelow=95; p.Reach=2;")
    check("Station","Press","Refill",charge=80,extra="r.FillTo==200")
    check("Control","Press",distance=2.01,extra="r.Target==0")
    check("Control","Press","Activate",distance=2)
    check("Repair","Press",seconds=2.5)
    check("Repair","Hold",seconds=2.5,dt=1.25,extra="r.Progress==0.5f")
    check("Control","Hold",target=2,seconds=2.5,dt=2.5)
    check("Repair","Press",seconds=2.5)
    check("Repair","Hold",seconds=2.5,dt=3,flags="MissingTool",reason="NeedsTool")
    check("Repair","Press",seconds=2.5)
    check("Repair","Release",seconds=2.5)
    check("Repair","Press",seconds=2.5,toggle=True)
    check("Repair","Press",seconds=2.5,toggle=True)
    check("Repair","Aim",seconds=2.5,toggle=True,dt=3)
    check("Repair","Press",seconds=2.5,toggle=True)
    check("Repair","Release","Fix",seconds=2.5,toggle=True,dt=2.5)
    check("Repair","Hold",seconds=2.5,dt=2.5)
    return "\n".join(lines)


native = '''
#include "CoreMinimal.h"
#include "Modules/ModuleManager.h"
#include "Misc/CoreDelegates.h"
#include "Interaction.h"
#include "UnrealFocus.h"
#include "Engine/Engine.h"
#include "Components/BoxComponent.h"
#include "GameFramework/Actor.h"
class FObjectProof : public FDefaultGameModuleImpl {
    static void Run(){
        using namespace GrokObjects;
        static bool Already=false;
        if(Already) return;
        Already=true;
        bool Ok=true;
        auto Expect=[&](bool Passed,int N){
            if(!Passed){ Ok=false; UE_LOG(LogTemp,Error,TEXT("Object check %d failed"),N); }
        };
        Cursor c; Policy p; Result r;
        CASES
        // Host IDs for searching a bin and answering a call, then gripping a sample.
        Gesture hand;
        Offer actions[]={{511,0,1,2},{712,0,0,2}};
        auto touch=[&](Id id,Input key){return Choose(hand,47,.4f,actions,2,id,key,.5f);};
        Expect(touch(0,Input::Aim).Prompt==511,110);
        Expect(touch(511,Input::Press).Effect==0,111);
        Expect(touch(511,Input::Hold).Progress==.5f,112);
        Expect(touch(712,Input::Hold).Effect==0 && hand.Target==0,113);
        Expect(touch(712,Input::Press).Effect==712,114);
        actions[0]={8701,0,1,.5f};
        touch(8701,Input::Press);touch(8701,Input::Hold);
        actions[0].Block=45;
        Expect(touch(8701,Input::Hold).Block==45 && !hand.Target,115);
        actions[0].Block=0;
        touch(8701,Input::Press);touch(8701,Input::Hold);
        Expect(touch(8701,Input::Hold).Effect==8701 && !touch(8701,Input::Hold).Effect,116);
        Expect(!touch(1111,Input::Press).Effect,117);
        UWorld* World=nullptr;
        for(const auto& Context:GEngine->GetWorldContexts())
            if(Context.WorldType==EWorldType::Game)World=Context.World();
        if(!World){UE_LOG(LogTemp,Error,TEXT("No game world"));FPlatformMisc::RequestExit(false);return;}
        auto Box=[&](double X,double Y){
            AActor* Owner=World->SpawnActor<AActor>();
            auto* Shape=NewObject<UBoxComponent>(Owner);
            Owner->SetRootComponent(Shape);
            Shape->InitBoxExtent(FVector(5));
            Shape->SetCollisionEnabled(ECollisionEnabled::QueryOnly);
            Shape->SetCollisionResponseToAllChannels(ECR_Block);
            Shape->SetWorldLocation(FVector(X,Y,5000));
            Shape->RegisterComponent();
            return Shape;
        };
        auto* Item=Box(120,0);
        auto Aim=[&](){
            return Focus(*World,FVector(0,0,5000),FVector::ForwardVector,p,FCollisionQueryParams(),
                [&](const FHitResult& Contact){
                    return Contact.GetComponent()==Item?Hit{7,Kind::Pickup}:Hit{};
                });
        };
        auto Direct=Aim();
        Expect(Direct.Object==7 && FMath::IsNearlyEqual(Direct.Distance,1.15f,.001f),100);
        Item->SetWorldLocation(FVector(120,20,5000));
        p.Sweep=0;
        Expect(!Aim().Object,101);
        p.Sweep=.28f;
        Expect(Tick(c,p,Aim(),{},Input::Press,0,0).Effect==Verb::Inspect,102);
        Expect(Tick(c,p,Aim(),{},Input::Confirm,0,0).Effect==Verb::Take,103);
        Box(70,0);
        Expect(!Aim().Object,104);
        if(Ok){UE_LOG(LogTemp,Display,TEXT("ObjectProof Unreal passed"));}
        FPlatformMisc::RequestExit(false);
    }
    void StartupModule() override { FCoreDelegates::OnBeginFrame.AddStatic(&Run); }
};
IMPLEMENT_PRIMARY_GAME_MODULE(FObjectProof,ObjectProof,"ObjectProof");
'''
managed = '''
using Grok.Objects;
public static class ObjectProof {
    static void Expect(bool passed,int n){
        if(!passed)throw new System.Exception("Object check "+n+" failed");
    }
    public static void Run(){
        var c=new Cursor();
        var p=Policy.Defaults;
        Result r;
        CASES
        var hand=new Gesture();
        var actions=new[]{new Offer{Action=511,Seconds=1,Reach=2},new Offer{Action=712,Reach=2}};
        Decision Touch(uint id,Input key)=>hand.Choose(47,.4f,actions,id,key,.5f);
        Expect(Touch(0,Input.Aim).Prompt==511,110);
        Expect(Touch(511,Input.Press).Effect==0,111);
        Expect(Touch(511,Input.Hold).Progress==.5f,112);
        Expect(Touch(712,Input.Hold).Effect==0 && hand.Target==0,113);
        Expect(Touch(712,Input.Press).Effect==712,114);
        actions[0]=new Offer{Action=8701,Seconds=1,Reach=.5f};
        Touch(8701,Input.Press);Touch(8701,Input.Hold);
        actions[0].Block=45;
        Expect(Touch(8701,Input.Hold).Block==45 && hand.Target==0,115);
        actions[0].Block=0;
        Touch(8701,Input.Press);Touch(8701,Input.Hold);
        Expect(Touch(8701,Input.Hold).Effect==8701 && Touch(8701,Input.Hold).Effect==0,116);
        Expect(Touch(1111,Input.Press).Effect==0,117);
        UnityEngine.BoxCollider Box(float x,float y){
            var box=new UnityEngine.GameObject().AddComponent<UnityEngine.BoxCollider>();
            box.gameObject.layer=29;
            box.size=UnityEngine.Vector3.one*.1f;
            box.transform.position=new UnityEngine.Vector3(x,y,50);
            return box;
        }
        var item=Box(1.2f,0);
        Hit Aim(){
            UnityEngine.Physics.SyncTransforms();
            var ray=new UnityEngine.Ray(new UnityEngine.Vector3(0,0,50),UnityEngine.Vector3.right);
            return Focus.Cast(ray,p,1<<29,h=>h.collider==item?new Hit{Object=7,Type=Kind.Pickup}:default);
        }
        var direct=Aim();
        Expect(direct.Object==7 && System.Math.Abs(direct.Distance-1.15f)<.001f,100);
        item.transform.position=new UnityEngine.Vector3(1.2f,.2f,50);
        p.Sweep=0;
        Expect(Aim().Object==0,101);
        p.Sweep=.28f;
        Expect(c.Tick(p,Aim(),default,Input.Press,0,0).Effect==Verb.Inspect,102);
        Expect(c.Tick(p,Aim(),default,Input.Confirm,0,0).Effect==Verb.Take,103);
        Box(.7f,0);
        Expect(Aim().Object==0,104);
        UnityEngine.Debug.Log("ObjectProof Unity passed "+UnityEngine.Application.unityVersion);
    }
}
'''

if __name__ == "__main__":
    cli = argparse.ArgumentParser()
    for opt in ("engine","unity","kit","output"):
        cli.add_argument("--"+opt, type=Path, required=True)
    a = cli.parse_args()
    dest = a.output.resolve()
    dest.mkdir(parents=True)
    with tempfile.TemporaryDirectory(prefix="objects-") as root:
        ue,cs = Path(root)/"UE",Path(root)/"Unity"
        shutil.copytree(a.kit/"Include", ue/"Source/ObjectProof")
        shutil.copytree(a.kit/"Assets", cs/"Assets")
        unreal_host(ue,dest,a.engine,"ObjectProof",native.replace("CASES",cases(False)),("PhysicsCore",))
        unity_host(cs,dest,a.unity,"ObjectProof",managed.replace("CASES",cases(True)),("physics",))
    print("Object interactions passed in both editors.")
