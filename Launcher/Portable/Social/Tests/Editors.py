"""Win64 editor check with a Logic 'Les veilleuses du large' desktop checkpoint."""
import argparse
import hashlib
import json
from pathlib import Path
import shutil
import sys
import tempfile
import zipfile

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from editor_checks import unreal_host, unity_host, put


def suite(project, managed, dest, kit):
    """Use the exact Unity assets checked in the player build."""
    base = Path(__file__).resolve().parents[2]
    receipt = json.loads((kit/"Portable.json").read_text())
    if not receipt["windowsEditor"]:
        raise ValueError("Supply a combined Windows and Android kit")
    actual = {p.relative_to(kit).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest()
              for p in (kit/"Assets").rglob("*") if p.is_file()}
    if actual != receipt["sha256"]:
        raise ValueError("Unity kit changed")
    shutil.copytree(kit/"Assets",managed/"Assets")
    headers = dest/"Include"
    headers.mkdir()
    # Use Station's actual acoustic calculations only as an editor oracle.
    reference = base.parents[1]/"Productions/Games/Station-Invaders/Unity/Assets/Scripts/GlueLab/MeridianAcoustics.cs"
    put(managed/"Assets/Editor/MeridianAcoustics.cs",reference.read_text(encoding="utf-8-sig"))
    for name in ("Interaction","UnrealFocus"):
        shutil.copy(base/"Objects"/(name+".h"),headers)
    includes = ['#include "Interaction.h"', '#include "UnrealFocus.h"', '#include "NeutralState.h"']
    tests = ['auto Expect=[](bool pass,int n){if(!pass)throw std::runtime_error("suite "+std::to_string(n));};']
    for name in ("Greenhouse","Craft","Injury"):
        shutil.copy(base/name/(name+".h"),headers)
        includes.append('#include "'+name+'.h"')
        tests.append('{\n'+(base/name/"Cases.cpp").read_text(encoding="utf8")+'\n}')
        shutil.copy(base/name/"Cases.cs",managed/"Assets"/(name+"Proof.cs"))
    includes.append('#include "Simulation/Perception.h"')
    includes.extend(['#include "Simulation/Pay.h"', '#include "PayAdvance.h"'])
    tests.append('''{
        using A=Civil::PayAction;
        using R=Civil::PayResult;
        for(int mask=0;mask<8;++mask)for(int reply=0;reply<3;++reply){
            Civil::Envelope pay{90};
            Civil::Balance money{};
            Civil::PayContext ctx{12,1,1,0,1,mask&1,(mask>>1)&1,(mask>>2)&1};
            auto offer=UTLAdvance::Quote(ctx.BoundaryCrossed!=0,ctx.ReturnedItem!=0,ctx.WalkedTogether!=0);
            auto expected=UTLAdvance::Answer(offer,UTLAdvance::EReply(reply),90,0,false);
            Civil::Payroll(pay,money,ctx,A::Ask);
            Expect(pay.Quote==UTLAdvance::Amount(offer),120);
            ctx.ReturnedItem=1;
            auto result=Civil::Payroll(pay,money,ctx,reply==0?A::Accept:reply==1?A::Reduce:A::Decline);
            Expect((result!=R::Blocked)==expected.Allowed && money.Cash==expected.Now,121);
            if(result==R::Advanced){
                Expect(Civil::Payroll(pay,money,ctx,A::Collect)==R::Blocked,122);
                ctx.Month++;
                Expect(Civil::Payroll(pay,money,ctx,A::Collect)==R::Delivered,123);
                Expect(money.Cash==90 && money.Counterparty==-90 && pay.Wage-pay.Advance==expected.Later,124);
            }else Expect(Civil::Payroll(pay,money,ctx,A::Sign)==R::Signed,125);
            Expect(Civil::Payroll(pay,money,ctx,A::Sign)==R::Blocked && money.Cash==90,126);
        }
        Civil::Envelope pay{90};
        Civil::Balance money{};
        Civil::PayContext ctx{12,1,1,0,1,0,0,1};
        Civil::Payroll(pay,money,ctx,A::Ask);
        Expect(Civil::Payroll(pay,money,ctx,A::Accept)==R::Advanced,127);
        Civil::Trade sale{money.Cash,0,2};
        Expect(sale.Buy(9,{60,120},100,10),128);
        Write(TEXT("wages.csv"),std::to_string(pay.Wage)+","+std::to_string(pay.Advance)+","+
            std::to_string(pay.RequestedMonth)+","+std::to_string(sale.Cash)+","+
            std::to_string(money.Counterparty)+","+std::to_string(sale.Till)+","+std::to_string(sale.Stock));
        UE_LOG(LogTemp,Display,TEXT("24 UTL payroll comparisons passed"));
    }''')
    tests.append('''Civil::Stimulus stimulus;
        stimulus.Eligible=1;stimulus.Facing=1;stimulus.Distance=4;stimulus.FirstHit=2;
        stimulus.Screens=1;stimulus.Energy=1;
        auto noise=Civil::Perceive(stimulus);
        auto heard=Civil::Witness(noise,1,2,3,4,5,6,.2f);
        Expect(noise.Valid && !noise.Seen && heard.Valid() && heard.Subject==5 && heard.Event==6,90);
        Expect(!Civil::Witness(noise,1,2,3,4,3,6,.2f).Valid(),91);
        Expect(!Civil::Witness(noise,1,2,3,4,5,6,.3f).Valid(),92);
        stimulus.FirstHit=3.61f;
        auto saw=Civil::Witness(Civil::Perceive(stimulus),1,2,3,4,5,6,.2f);
        Expect(saw.Subject==3 && saw.Event==4 && !saw.NewTo(std::vector<Civil::Account<int>>{saw}),93);
        stimulus.Facing=.65f;
        Expect(!Civil::Perceive(stimulus).Seen,94);
        stimulus.Facing=1;stimulus.InShell=1;
        Expect(!Civil::Perceive(stimulus).Seen,95);
        auto shared=Civil::Spread<int>({{1,9,true,true},{7,9,true,false},{8,9,false,false}},heard.Subject,heard.Event,2);
        Expect(shared.size()==1 && shared[0].Holder==7 && shared[0].Subject==5 && shared[0].Source==1,96);
        GrokObjects::Gesture hand;
        GrokObjects::Offer actions[]={{712,0,0,2}};
        auto press=GrokObjects::Input::Press;
        Expect(GrokObjects::Choose(hand,47,3.f,actions,1,712,press,0).Effect==0,101);
        Expect(GrokObjects::Choose(hand,47,.4f,actions,1,712,press,0).Effect==712,102);
        UE_LOG(LogTemp,Display,TEXT("Portable suite Unreal passed"));''')
    shutil.copytree(headers,project/"Source/SocialProof")
    shutil.copy(base.parents[1]/"Productions/Games/Underground-Trash-Life/Unreal/Source/UTL/PayAdvance.h",
                project/"Source/SocialProof")
    shutil.copy(base.parents[1]/"Productions/Games/Urban-Brawl/Source/UrbanBrawl/NeutralState.h",
                project/"Source/SocialProof")
    return '\n'.join(includes), '\n'.join(tests)


def unreal(project, output, engine, extra=("", "")):
    unreal_host(project, output, engine, "SocialProof", r'''
#include "CoreMinimal.h"
#include "Modules/ModuleManager.h"
#include "Misc/FileHelper.h"
#include "Misc/Paths.h"
#include "Misc/CoreDelegates.h"
#include "Simulation/Schedule.h"
#include "Story.h"
#include <stdexcept>
EXTRA_HEADERS

class FProof : public FDefaultGameModuleImpl {
    static void Check() {
        static bool Ran=false;
        if(Ran) return;
        Ran=true;
        const FString Path=FPaths::ProjectDir()/TEXT("Content");
        auto Read=[&](const TCHAR* Key){
            FString Text;
            if(!FFileHelper::LoadFileToString(Text,*(Path/Key))) throw std::runtime_error("input");
            return std::string(TCHAR_TO_UTF8(*Text));
        };
        auto Write=[&](const TCHAR* Key,const std::string& Json){
            if(!FFileHelper::SaveStringToFile(UTF8_TO_TCHAR(Json.c_str()),*(Path/Key),
                FFileHelper::EEncodingOptions::ForceUTF8WithoutBOM)) throw std::runtime_error("write");
        };
        try {
            EXTRA_TESTS
            Social::Rules Rules;
            auto Visit=[&](){return Civil::At({0,1},315,Civil::Goal::Visit,5,0,false,false,310,Rules).What;};
            if(Visit()!=Civil::Activity::Shopping) throw std::runtime_error("default");
            Rules.Closing=300;
            if(Visit()!=Civil::Activity::Home) throw std::runtime_error("closing");
            Social::Story Session(Read(TEXT("quests.json")),Read(TEXT("social-memory.json")));
            Write(TEXT("arrival.json"),Session.Act("travel",2,2));
            Write(TEXT("save.json"),Session.Save());
            Write(TEXT("appeal.json"),Session.Act("appeal",2));
            Write(TEXT("final.json"),Session.Save());
            UE_LOG(LogTemp,Display,TEXT("SocialProof Unreal passed"));
        } catch(const std::exception& Ex) {
            UE_LOG(LogTemp,Error,TEXT("SocialProof %s"),UTF8_TO_TCHAR(Ex.what()));
        }
        FPlatformMisc::RequestExit(false);
    }
    void StartupModule() override { FCoreDelegates::OnBeginFrame.AddStatic(&Check); }
};
IMPLEMENT_PRIMARY_GAME_MODULE(FProof,SocialProof,"SocialProof");
'''.replace("EXTRA_HEADERS",extra[0]).replace("EXTRA_TESTS",extra[1]), ('GrokSocial','PhysicsCore'))
    for name in ("arrival", "save", "appeal", "final"):
        shutil.copy(project/"Content"/(name+".json"), output)


def unity(project, output, exe, combined=False):
    unity_host(project, output, exe, "SocialProof", '''
using System;
using System.IO;
using Grok.Social;
using UnityEngine;

public static class SocialProof {
    public static void Run(){
        var folder=Path.Combine(Application.dataPath,"..","Content");
        EXTRA_TESTS
        string Read(string key)=>File.ReadAllText(Path.Combine(folder,key+".json"));
        var settings=Rules.Defaults;
        Activity Visit()=>new World(settings).At(new Shift{End=1},315,Goal.Visit,5,0,false,false,310).What;
        if(Visit()!=Activity.Shopping) throw new Exception("default");
        settings.Closing=300;
        if(Visit()!=Activity.Home) throw new Exception("closing");
        using(var first=new Story(Read("quests"),Read("social-memory"))){
            if(first.Act("travel",2,2)!=Read("arrival") || first.Save()!=Read("save"))
                throw new Exception("travel mismatch");
        }
        using(var resumed=new Story(Read("quests"),Read("save"))){
            if(resumed.Act("appeal",2)!=Read("appeal") || resumed.Save()!=Read("final"))
                throw new Exception("restored result mismatch");
        }
        Debug.Log("SocialProof Unity passed "+Application.unityVersion);
    }
}'''.replace("EXTRA_TESTS",'''GreenhouseProof.Run();
        CraftProof.Run();
        InjuryProof.Run();
        var senses=Senses.Defaults;
        var world=new World();
        var s=new Stimulus{Eligible=1,Distance=4,FirstHit=2,Facing=1,Energy=1,Screens=1};
        var heard=s.Perceive(senses).Witness(1,2,3,4,5,6,.2f);
        if(!world.Valid(heard)||heard.Subject!=5||heard.Event!=6||world.NewTo(heard,new[]{heard}))
            throw new Exception("Sound attribution");
        var direct=world.ToMemory(heard,1,"impact",2034,"A noise beyond the door",1,null);
        var spread=world.Spread(new[]{new Listener{Person=1,Place=9,Public=1,Knows=1},
            new Listener{Person=7,Place=9,Public=1},new Listener{Person=8,Place=9}},heard.Subject,heard.Event,2);
        var rumor=world.ToMemory(spread[0],7,"relay",2034,direct.summary,.5,id=>"speaker"+id);
        if(direct.source!="direct_witness"||spread.Length!=1||rumor.source!="rumor"||rumor.heardFromId!="speaker1")
            throw new Exception("Rumour chain");
        s.FirstHit=-1;
        if(s.Perceive(senses).Witness(1,2,3,4,5,6,.2f).Subject!=3)throw new Exception("Sight");
        s.Concealed=1;
        if(s.Perceive(senses).Seen!=0)throw new Exception("Concealment");
        int checks=0;
        for(int i=0;i<=32;i++)for(int wall=0;wall<4;wall++)for(int mask=0;mask<4;mask++){
            s.Distance=i*.5f;s.Screens=wall;s.Touching=mask&1;s.Attentive=mask>>1;s.Vertical=.5f;
            var r=s.Perceive(senses);
            if(Math.Abs(r.Air-StationInvaders.Lab.MeridianAcoustics.Air(wall,s.Distance,s.Attentive!=0))>.00001f||
               Math.Abs(r.Contact-StationInvaders.Lab.MeridianAcoustics.Through(1,s.Distance,.5f,wall,s.Touching!=0))>.00001f||
               r.Cutoff!=StationInvaders.Lab.MeridianAcoustics.Cutoff(wall))throw new Exception("Acoustic mismatch");
            checks++;
        }
        Debug.Log("Station acoustic comparisons passed "+checks);
        var v=Array.ConvertAll(File.ReadAllText(Path.Combine(folder,"wages.csv")).Split(','),int.Parse);
        var pay=new Envelope{Wage=v[0],Advance=v[1],RequestedMonth=v[2]};
        var balance=new Balance{Cash=v[3],Counterparty=v[4]};
        var ctx=new PayContext{Month=13,Verified=1,CanClaim=1};
        var terms=PayTerms.Defaults;
        if(balance.Cash!=33 || pay.Payroll(ref balance,ctx,PayAction.Collect,terms)!=PayResult.Delivered ||
           pay.Payroll(ref balance,ctx,PayAction.Collect,terms)!=PayResult.Blocked ||
           balance.Cash!=81 || balance.Counterparty!=-90)throw new Exception("Resumed payroll");
        var shop=new Account{Till=v[5],Stock=v[6]};
        var supplier=new Account{Stock=4};
        if(world.Receive(ref shop,new Terms{Lot=2,Capacity=3,Unit=6},ref supplier,3)!=2 ||
           shop.Stock!=3 || shop.Debt!=3)throw new Exception("Wholesale credit");
        var sale=new Trade{Cash=balance.Cash,Till=shop.Till,Stock=shop.Stock};
        var hours=new Shift{Start=60,End=120};
        if(world.Buy(ref sale,9,hours,119,10)||!world.Buy(ref sale,9,hours,100,10))
            throw new Exception("Shop hours");
        shop.Till=sale.Till;shop.Stock=sale.Stock;
        if(world.Pay(ref shop,ref supplier)!=3 || shop.Debt!=0 ||
            sale.Cash+shop.Till+supplier.Till+balance.Counterparty!=0)
            throw new Exception("Settlement");
        var custom=new Envelope{Wage=70};
        ctx.CanCall=1;
        terms.Small=15;terms.Reduced=5;
        custom.Payroll(ref balance,ctx,PayAction.Ask,terms);
        terms.Reduced=7;
        if(custom.Payroll(ref balance,ctx,PayAction.Reduce,terms)!=PayResult.Advanced || custom.Advance!=5)
            throw new Exception("Quote was not pinned");
        Debug.Log("Unreal payroll resumed in Unity, credit repaid and books balanced");
        var hand=new Grok.Objects.Gesture();
        var actions=new[]{new Grok.Objects.Offer{Action=712,Reach=2}};
        var press=Grok.Objects.Input.Press;
        if(hand.Choose(47,3,actions,712,press,0).Effect!=0 ||
           hand.Choose(47,.4f,actions,712,press,0).Effect!=712) throw new Exception("reach");
        Debug.Log("Portable suite Unity passed");''' if combined else ""), ("physics",) if combined else ())


if __name__ == "__main__":
    cli = argparse.ArgumentParser()
    cli.add_argument("--suite",type=Path,help="Combined checked Unity kit")
    for option in ("kit", "bundle", "engine", "unity", "output"):
        cli.add_argument("--"+option, type=Path, required=True)
    a = cli.parse_args()
    dest = a.output.resolve()
    dest.mkdir(parents=True)
    with tempfile.TemporaryDirectory(prefix="social-") as root:
        ue, cs = Path(root)/"UE", Path(root)/"Unity"
        shutil.copytree(a.kit/"Source", ue/"Source")
        extra = ("", "")
        if a.suite:
            extra = suite(ue,cs,dest,a.suite)
        else:
            shutil.copytree(a.kit/"Assets", cs/"Assets")
        with zipfile.ZipFile(a.bundle) as archive:
            for file in ("quests.json", "social-memory.json"):
                archive.extract(file, ue/"Content")
        unreal(ue, dest, a.engine, extra)
        shutil.copytree(ue/"Content", cs/"Content", ignore=shutil.ignore_patterns("*.uasset"))
        unity(cs, dest, a.unity, bool(a.suite))
        if a.suite:
            shutil.copytree(a.kit/"Source/GrokSocial",dest/"Source/GrokSocial")
            shutil.copy(a.kit/"nlohmann-json-LICENSE.txt",dest)
            put(dest/"Portable.json",json.dumps({
                "tool":"Launcher/Portable/Social/Tests/Editors.py","version":1,
                "recipe":"Unreal Win64","parameters":{"engine":str(a.engine)},
                "sources":[str(a.kit),str(a.suite),str(a.bundle)],
                "sha256":{p.relative_to(dest).as_posix():hashlib.sha256(p.read_bytes()).hexdigest()
                          for folder in ("Source","Include") for p in sorted((dest/folder).rglob("*")) if p.is_file()}
            },indent=2))
    print("Both editors agree on rules, travel, restored appeal and final memory.")
