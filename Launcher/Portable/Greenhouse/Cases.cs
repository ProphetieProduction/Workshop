using Grok.Farm;
public static class GreenhouseProof {
    static void Expect(bool ok,int id){if(!ok)throw new System.Exception("Greenhouse "+id);}
    public static void Run(){
        var rates=Rates.Defaults;
        var s=new Site{Built=1,Water=1,Power=1,Housing=1,PrioritizeCrop=1};
        Expect(s.Preview(rates).Yield==0,1);
        s.Seeds=1;
        Expect(s.Preview(rates).Yield==6 && s.Preview(rates).Heated==0,2);
        s.PrioritizeCrop=0;
        Expect(s.Preview(rates).Heated==1 && s.Preview(rates).Growing==0,3);
        s.Power=2;s.Nursery=1;s.Farms=2;
        Expect(s.Preview(rates).Yield==8 && s.Preview(rates).Heated==1,4);
        var c=new Irrigation{Trust=5,WaterDays=1,Stores=1};
        c.Service(Job.Update,4,rates);
        c.Service(Job.Update,5,rates);
        Expect(c.Warning==1 && c.Lost==0,5);
        Expect(c.Service(Job.ShareStore,5,rates)==Status.Done && c.Stores==0,6);
        Expect(c.Service(Job.ShareKitchen,5,rates)==Status.Unneeded,7);
        c.Service(Job.Update,6,rates);
        Expect(c.Lost==0 && c.Dry==0,8);
        c.Service(Job.Update,7,rates);
        c.Service(Job.Update,7,rates);
        Expect(c.Dry==1 && c.Lost==1 && c.Trust==3,9);
        Expect(c.Service(Job.Prime,7,rates)==Status.Missing,10);
        c.WorkshopDays=1;c.WaterDays=2;
        c.Service(Job.Prime,7,rates);
        Expect(c.Dry==0 && c.Warning==0 && c.WorkshopDays==0,11);
        var copy=c;
        Expect(copy.Settle(5,1)==4 && copy.Lost==0 && c.Lost==1,12);
        Expect(c.Service(Job.Update,6,rates)==Status.Invalid && c.LastDay==7,13);
        UnityEngine.Debug.Log("GreenhouseProof Unity passed");
    }
}
