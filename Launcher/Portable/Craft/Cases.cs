using Grok.Craft;
public static class CraftProof {
    static void Expect(bool ok,int id){if(!ok)throw new System.Exception("Craft "+id);}
    public static void Run(){
        var rows=new Slot[(int)Stock.Count];
        rows[(int)Stock.Stores].Available=12;rows[(int)Stock.Ice].Available=3;
        var truck=new Equipment{Wear=75};
        Result Do(int job,bool preview=false)=>Bench.Make(rows,ref truck,Bench.Recipe(job,rows),preview).Status;
        Expect(Do(3)==Result.Missing && rows[(int)Stock.Filters].Available==0,1);
        Expect(Do(1,true)==Result.Complete && rows[(int)Stock.Stores].Available==12,2);
        Expect(Do(1)==Result.Complete && Do(2)==Result.Complete && Do(3)==Result.Complete,3);
        truck.Away=1;
        Expect(Do(4)==Result.Away && rows[(int)Stock.Filters].Available==1,4);
        truck.Away=0;
        Expect(Do(4)==Result.Complete && truck.LongFilter==1 && truck.Wear==0 && rows[(int)Stock.Ice].Available==2,5);
        Expect(Do(4)==Result.AlreadyDone && rows[(int)Stock.Blanks].Available==0,6);
        var order=new Order{Job=1};
        Result Work(int id,float work)=>Bench.Work(ref order,id,work,rows,ref truck,Bench.Recipe(id,rows)).Status;
        Expect(Work(1,.5f)==Result.Working && Work(1,2)==Result.Complete,7);
        Expect(order.Job==0 && rows[(int)Stock.Blanks].Available==2 && rows[(int)Stock.Stores].Available==10,8);
        order.Job=5;
        Expect(Work(5,1)==Result.Missing && order.Job==5 && rows[(int)Stock.Blanks].Available==2,9);
        rows[(int)Stock.Coolant].Available=1;
        Expect(Work(5,1)==Result.Complete && truck.Upgraded==1 && Do(5)==Result.AlreadyDone,10);
        rows[(int)Stock.Meals].Available=rows[(int)Stock.Membranes].Available=1;
        Expect(Do(6)==Result.Complete && Do(7)==Result.Complete && rows[(int)Stock.AirCases].Available==1 && rows[(int)Stock.MealCases].Available==1,11);
        var other=new[]{new Slot{Available=2,Consume=2},new Slot{Produce=3}};
        Expect(Bench.Make(other,ref truck,Effect.None).Status==Result.Complete && other[1].Available==3,12);
        UnityEngine.Debug.Log("CraftProof Unity passed");
    }
}
