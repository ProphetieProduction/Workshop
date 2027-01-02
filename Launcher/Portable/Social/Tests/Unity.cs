using System;
using Grok.Social;

class TestSocial
{
    static void Check(bool ok) { if (!ok) throw new Exception("Social binding assertion failed"); }

    static void Scenario(World w)
    {
        var n=new Needs{Safety=1,Solidarity=1,Income=1};
        var turn=w.Decide(Intent.Persuade,n,new Perception{Heard=1,Rumour=1,Trust=2});
        var books=new Books();
        var share=new Cut{Principal=4,Since=1};
        var crew=new History{Passed=1};
        var house=new Household{Since=1};
        var link=new Contact();
        w.Adjust(ref link,12,2,1);
        var jobs=w.Match(new[]{new Applicant{Home=1,Waiting=1}},new[]{new Vacancy{Site=2,Ally=1,Till=4,Wage=4,Stock=1}});
        var reports=w.Spread(new[]{
            new Listener{Person=5,Place=7,Public=1,Knows=1},
            new Listener{Person=6,Place=7,Public=1},
            new Listener{Person=8,Place=7,Public=1,Knows=1},
            new Listener{Person=9,Place=7},
            new Listener{Person=10,Place=11,Public=1}
        },1,3,12);
        Check(reports.Length==1 && reports[0].Source==5 && w.Valid(reports[0]));
        Check(!w.NewTo(reports[0],reports) && w.NewTo(reports[0],new Report[0]));
        Check(w.Matches(reports[0],6,1,12) && !w.Matches(reports[0],6,1,11));
        var memory=w.ToMemory(reports[0],6,"repair-12",2038,"Pilot repaired the hull",0.6,
            id => id==5 ? "engineer" : null);
        Check(memory.source=="rumor" && memory.heardFromId=="engineer");
        // The host supplies vocabulary, dates, certainty and the per-NPC file.
        // These fixed test strings are ASCII literals, not a general JSON writer.
        System.IO.File.WriteAllText("social-memory.json",
            "{\"schema\":\"grok.studio.contracts/social-memory/1\",\"npcId\":\"receiver\",\"year\":2038,"+
            "\"relationships\":[],\"memories\":[{\"id\":\""+memory.id+"\",\"year\":"+memory.year+
            ",\"summary\":\""+memory.summary+"\",\"source\":\""+memory.source+"\",\"heardFromId\":\""+
            memory.heardFromId+"\",\"certainty\":"+memory.certainty.ToString(System.Globalization.CultureInfo.InvariantCulture)+
            "}],\"localExtensions\":{\"repair-12\":{\"subject\":\"pilot\",\"event\":\"repair\",\"month\":"+reports[0].Month+"}}}");
        Check(link.Status==Status.Active && link.Seen==12);
        if(jobs.Length!=0) Check(jobs[0].Worker==0 && jobs[0].Site==2 && jobs[0].Wage==4);
        Console.WriteLine(string.Join(" ",new int[]{
            (int)w.PlanMonth(n,1,4,1),(int)turn.Reply,
            (int)w.ChooseStock(1,0,1,2,0,0,0),(int)w.Close(ref books,5,true,3),
            w.Repair(crew,5),w.Refused(share,2)?1:0,w.Rate(4,1,5,false),
            jobs.Length,w.TakeOver(0,2,true)?1:0,
            (int)w.Review(house,3,true,true,true,false),w.CanStay(house,3,true)?1:0,
            (int)w.At(new Shift{End=1},315,Goal.Visit,5,0,false,false,310).What,
            w.Quote(5,2,6,4),link.Bond,link.Owed,reports[0].Source
        }));
    }

    static void Main()
    {
        var w=new World();
        var alt=Rules.Defaults;
        alt.UrgentIncome=3; alt.RumourBarrier=2;
        alt.DiversionBias=3; alt.MissLimit=1;
        alt.EstrangedAfter=4; alt.EstrangedPrice=51;
        alt.RefusalAge=1; alt.Discount=2;
        alt.ReferralBonus=0; alt.CoverMinimum=3;
        alt.StrainAfter=3; alt.StayAfter=3;
        alt.Closing=300; alt.ScarcityMarkup=5;
        alt.BondScale=2; alt.ServiceScale=3;
        Scenario(w); Scenario(new World(alt)); Scenario(w);

        var n=new Needs{Income=2};
        Check(w.Value(n,n)==4 && w.Choose(n,new[]{new Option(),new Option{Income=1,Feasible=1},new Option{Income=1,Feasible=1}})==1);
        var buyer=new Account{Till=5};var vendor=new Account{Stock=4};
        Check(w.Cover(ref buyer,1));
        Check(w.Receive(ref buyer,new Terms{Unit=3,Capacity=4,Lot=3},ref vendor,5)==3);
        Check(buyer.Stock==3 && buyer.Till==0 && buyer.Debt==5 && vendor.Till==4 && vendor.Stock==1);
        buyer.Till=2;
        Check(w.Pay(ref buyer,ref vendor)==2 && buyer.Debt==3 && vendor.Till==6);
        var h=new History{Passed=1};
        Check(w.AttitudeAt(h,3)==Attitude.Rival && w.Refuses(h,3));
        Check(w.Shares(new History{Picked=1},5,2,1) && w.CanHire(true,true,6,3,3,2,5));
        var cut=new Cut{Principal=3,Since=1};int wallet=2,till=0;
        Check(w.Age(cut,6)==5 && !w.Collect(ref cut,ref wallet,ref till) && cut.Principal==3);
        wallet=4;Check(w.Collect(ref cut,ref wallet,ref till) && cut.Principal==0 && wallet==1 && till==3);
        Check(w.Sponsor(1,0,2,3));
        var hours=new Shift{Start=450,End=490};var trade=new Trade{Cash=4,Stock=1};
        Check(!w.Contains(hours,490) && !w.Buy(ref trade,3,hours,486,5));
        Check(w.Buy(ref trade,3,hours,485,5) && trade.Cash==1 && trade.Stock==0 && trade.Till==3);
        var trip=w.Round(465,1,2,3,450,460,470,480,true,0);
        Check(trip.Visit==2 && !w.Moving(trip));
        Check(w.CanPass(true,false,false,2,2) && !w.CanPass(true,true,false,0,2));
        Check(w.Match(new Applicant[0],new Vacancy[0]).Length==0);
        Check(w.Spread(new Listener[0],1,3,12).Length==0);
    }
}
