// Unity consumer of the same inputs as test-social.cpp. No simulation code.
using System;
using System.Globalization;
using System.Text;
using Grok.Social;

static class Trace
{
    static void Main()
    {
        CultureInfo.CurrentCulture = CultureInfo.InvariantCulture;
        var world = new World();
        for (int age = 0; age <= 14; age++)
        for (int trust = -2; trust <= 6; trust++)
        for (int cash = 0; cash <= 5; cash++)
        for (int mask = 0; mask < 8; mask++)
        {
            bool heard = (mask & 1)!=0, witness = (mask & 2)!=0, rumour = (mask & 4)!=0;
            int now = 10 + age;
            var needs = new Needs { Safety=2, Solidarity=cash, Income=3 };
            var goal = world.PlanMonth(needs, cash, age, mask);
            var line = new StringBuilder($"{age}:{trust}:{cash}:{mask} {(int)goal}");
            var view = new Perception { Heard=mask&1, Witness=(mask>>1)&1, Rumour=mask>>2,
                                        Trust=trust, Respect=1, Fear=2 };
            foreach (var intent in new[] {Intent.Admit, Intent.Bluff, Intent.Persuade})
            {
                var t = world.Decide(intent, needs, view);
                line.Append($" {(int)t.Reply},{t.Trust},{t.Respect},{t.Notoriety},{t.Favour}");
            }
            foreach (int minute in new[] {0,29,30,74,75,300,329,330})
            {
                var d = world.At(new Shift {End=30}, minute, goal, cash, age, witness, rumour, 0);
                line.Append($" {(int)d.What},{d.Destination}");
            }
            var tie = new History { Picked=heard?10:0, Passed=10, Peace=rumour?now:0 };
            var home = new Household { Since=heard?10:0, Last=10 };
            var cut = new Cut { Principal=cash, Since=10 };
            var reports = world.Spread(new[] {
                new Listener {Person=1, Place=1, Public=1, Knows=view.Heard},
                new Listener {Person=2, Place=1, Public=view.Witness},
                new Listener {Person=3, Place=1, Public=1, Knows=view.Rumour},
                new Listener {Person=4, Place=1, Public=1}
            }, 5, 6, now);
            foreach (var r in reports) line.Append($" {r.Holder}<{r.Source}");
            var jobs = world.Match(new[] {
                new Applicant {Home=1, Waiting=age, Reference=trust},
                new Applicant {Home=2, Waiting=1, Experience=1}
            }, new[] {
                new Vacancy {Site=4, Ally=view.Heard, Till=cash, Wage=2, Stock=1},
                new Vacancy {Site=5, Ally=2, Till=4, Wage=3, Stock=1}
            });
            foreach (var j in jobs) line.Append($" {j.Worker}@{j.Site}");
            var books = new Books {Misses=age};
            line.Append($" {world.Quote(4,cash,9,trust)}");
            line.Append($" {(int)world.ChooseStock(cash,2,age,3,trust,mask,2)}");
            line.Append($" {(int)world.Close(ref books,now,heard,3)},{books.Until}");
            line.Append($" {(int)world.AttitudeAt(tie,now)} {world.Repair(tie,now)}");
            line.Append($" {Convert.ToInt32(world.Shares(tie,now,10,trust))} {Convert.ToInt32(world.Refused(cut,now))}");
            line.Append($" {world.Rate(now,10,cash,witness)} {Convert.ToInt32(world.TakeOver(cash,age,witness))}");
            line.Append($" {(int)world.Review(home,now,true,witness,rumour,false)} {Convert.ToInt32(world.CanStay(home,now,true))}");
            Console.WriteLine(line);
        }
    }
}
