using Grok.Injury;
public static class InjuryProof {
    static void Expect(bool ok,int id){if(!ok)throw new System.Exception("Injury failed "+id);}
    public static void Run(){
        var r=Rules.Defaults;
        var s=new Round{Stun=8,Physical=7};
        var hit=s.Resolve(new Impact{Stun=5},r);
        Expect(hit.Accepted==1 && hit.Withdraw==1 && hit.Critical==1 && s.Physical==10,1);
        Expect(hit.Penalty==6 && hit.Cycle>1.47f && hit.Pace<.50f,2);
        Expect(s.Resolve(new Impact{Physical=1},r).Withdraw==0,3);
        s=new Round();
        r.Limit=5;
        Expect(s.Resolve(new Impact{Physical=7},r).Accepted==0 && s.Physical==0,4);
        r.Severe=4;
        Expect(s.Resolve(new Impact{Stun=6},r).Withdraw==1 && s.Physical==1,5);
        var p=new Career{Credits=250};
        Expect(!p.RecordWrist(false) && p.RecordWrist(true),6);
        Expect(p.Modifiers(r).ReloadFactor==1.3f && p.Modifiers(r).SkillLoss==.06f,7);
        var v=new Visit{Year=2030,FirstYear=2031,Fee=200,Listed=1,Available=1};
        Expect(p.Clinic(v,true)==Status.TooEarly,8);
        v.Year++;
        Expect(p.Clinic(v,false)==Status.Quoted && p.Credits==250,9);
        v.Fee=300;
        Expect(p.Clinic(v,true)==Status.Funds && p.Credits==250,10);
        v.Fee=200;
        Expect(p.Clinic(v,true)==Status.Installed && p.Credits==50 && p.Fitted==1,11);
        Expect(!p.RecordWrist(true) && p.Modifiers(r).ReloadFactor==1 && p.Modifiers(r).SkillLoss==0,12);
        UnityEngine.Debug.Log("InjuryProof Unity passed");
    }
}
