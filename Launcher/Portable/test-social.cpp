// Compile this same host twice, selecting the implementation by include path.
// Print observable results, not struct bytes (padding varies across builds).
#include "Simulation/Memory.h"
#include "Simulation/Schedule.h"
#include "Simulation/CounterRules.h"
#include "Simulation/CrewTies.h"
#include "Simulation/HouseholdRules.h"
#include "Simulation/LabourRules.h"
#include "Simulation/Neighbours.h"
#include <iostream>

int main()
{
    using namespace Civil;
    for (int age = 0; age <= 14; ++age)
    for (int trust = -2; trust <= 6; ++trust)
    for (int cash = 0; cash <= 5; ++cash)
    for (int mask = 0; mask < 8; ++mask)
    {
        const bool heard = mask & 1, witness = mask & 2, rumour = mask & 4;
        const int now = 10 + age;
        const Needs needs{2, cash, 3};
        const auto goal = PlanMonth(needs, cash, age, mask);
        std::cout << age << ':' << trust << ':' << cash << ':' << mask << ' ' << int(goal);
        for (auto intent : {Intent::Admit, Intent::Bluff, Intent::Persuade}) {
            const auto turn = Decide(intent, needs, {heard,witness,rumour,trust,1,2});
            std::cout << ' ' << int(turn.Reply) << ',' << turn.Trust << ',' << turn.Respect
                      << ',' << turn.Notoriety << ',' << turn.Favour;
        }
        for (int minute : {0,29,30,74,75,300,329,330}) {
            const auto d = At({0,30}, minute, goal, cash, age, witness, rumour, 0);
            std::cout << ' ' << int(d.What) << ',' << d.Destination;
        }
        const CrewTies::History tie{heard ? 10 : 0,10,rumour ? now : 0};
        const Neighbours::Household home{heard ? 10 : 0,0,10};
        const Household::Cut cut{cash,10};
        const auto reports = Spread<int>({{1,1,true,heard},{2,1,witness,false},
                                          {3,1,true,rumour},{4,1,true,false}},5,6,now);
        for (const auto& r : reports) std::cout << ' ' << r.Holder << '<' << r.Source;
        const auto jobs = Labour::Match({{1,age,0,trust},{2,1,1,0}},
            {{4,heard ? 1 : 0, cash,2,1},{5,2,4,3,1}});
        for (const auto& j : jobs) std::cout << ' ' << j.Worker << '@' << j.Site;
        Counters::Books books{age,0};
        std::cout << ' ' << Quote(4,cash,9,trust)
                  << ' ' << int(Counters::Choose(cash,2,age,3,trust,mask,2))
                  << ' ' << int(books.Close(now,heard,3)) << ',' << books.Until
                  << ' ' << int(tie.At(now)) << ' ' << tie.Repair(now)
                  << ' ' << tie.Shares(now,10,trust) << ' ' << cut.Refused(now)
                  << ' ' << Household::Terms(now,10,cash,witness)
                  << ' ' << Labour::TakeOver(cash,age,witness)
                  << ' ' << int(home.Review(now,true,witness,rumour,false))
                  << ' ' << home.CanStay(now,true) << '\n';
    }
}
