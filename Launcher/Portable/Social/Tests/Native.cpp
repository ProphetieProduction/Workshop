#include "Simulation/CounterRules.h"
#include "Simulation/CrewTies.h"
#include "Simulation/HouseholdRules.h"
#include "Simulation/LabourRules.h"
#include "Simulation/Memory.h"
#include "Simulation/Neighbours.h"
#include "Simulation/Schedule.h"
#include <cassert>
#include <iostream>

static void scenario(const Social::Rules& r)
{
    Civil::Needs n{1,1,1};
    auto turn=Civil::Decide(Civil::Intent::Persuade,n,{true,false,true,2,0,0},r);
    Counters::Books books{};
    Household::Cut share{4,1};
    CrewTies::History crew{0,1,0};
    Neighbours::Household house{1,0,0};
    Civil::ContactState state{};
    int bond=0,seen=0,owed=0;
    Civil::Adjust(state,bond,seen,owed,12,2,1,r);
    const auto jobs=Labour::Match({{1,1,0,0}},{{2,1,4,4,1}},r);
    const auto reports=Civil::Spread<int>({{5,7,true,true},{6,7,true,false},{8,7,true,true}},1,3,12);
    assert(reports.size()==1 && reports[0].Source==5 && !reports[0].NewTo(reports));
    std::cout<<int(Civil::PlanMonth(n,1,4,1,r))<<' '<<int(turn.Reply)<<' '
        <<int(Counters::Choose(1,0,1,2,0,0,0,r))<<' '<<int(books.Close(5,true,3,r))<<' '
        <<crew.Repair(5,r)<<' '<<share.Refused(2,r)<<' '<<Household::Terms(4,1,5,false,r)<<' '
        <<jobs.size()<<' '<<Labour::TakeOver(0,2,true,r)<<' '
        <<int(house.Review(3,true,true,true,false,r))<<' '<<house.CanStay(3,true,r)<<' '
        <<int(Civil::At({0,1},315,Civil::Goal::Visit,5,0,false,false,310,r).What)<<' '
        <<Civil::Quote(5,2,6,4,r)<<' '<<bond<<' '<<owed<<' '<<reports[0].Source<<'\n';
}

int main()
{
    Social::Rules alt;
    alt.UrgentIncome=3; alt.RumourBarrier=2;
    alt.DiversionBias=3; alt.MissLimit=1;
    alt.EstrangedAfter=4; alt.EstrangedPrice=51;
    alt.RefusalAge=1; alt.Discount=2;
    alt.ReferralBonus=0; alt.CoverMinimum=3;
    alt.StrainAfter=3; alt.StayAfter=3;
    alt.Closing=300; alt.ScarcityMarkup=5;
    alt.BondScale=2; alt.ServiceScale=3;
    scenario({}); scenario(alt); scenario({});
    static_assert(Civil::PlanMonth({1,1,1},1,4,1)==Civil::Goal::Work);
    assert(Civil::At({0,1},315,Civil::Goal::Visit,5,0,false,false,310).What==Civil::Activity::Shopping);
}
