#pragma once
#include "Rules.h"
#include <vector>
#include <algorithm>

namespace Labour
{
struct Applicant
{
    int Home, Waiting, Experience, Reference;
};
struct Vacancy
{
    int Site, Ally, Till, Wage, Stock;
};
struct Contract { int Worker, Site, Wage; };

// The oldest applications get first choice. Equal dates keep district order.
inline std::vector<Contract> Match(const std::vector<Applicant>& Pool,const std::vector<Vacancy>& Jobs,const Social::Rules& R={})
{
    std::vector<int> Queue;
    for (int I=0; I<int(Pool.size()); ++I)
        if (Pool[I].Waiting>0) Queue.push_back(I);
    std::stable_sort(Queue.begin(),Queue.end(),[&](int A,int B){
        return Pool[A].Waiting>Pool[B].Waiting;
    });
    std::vector<Contract> Results;
    for (int I:Queue)
    {
        const auto& P=Pool[I];
        const Vacancy* Best=nullptr;
        int Score=-1;
        for (const auto& V:Jobs)
        {
            if (V.Site==P.Home || V.Wage<=0 || V.Till<V.Wage || V.Stock<=0 ||
                std::any_of(Results.begin(),Results.end(),[&](const auto& C){return C.Site==V.Site;})) continue;
            const int Referral=V.Ally==P.Home?R.ReferralBonus:0;
            if (P.Experience+P.Waiting+P.Reference+Referral<R.Qualification) continue;
            const int Value=V.Wage+Referral;
            if (Value>Score) { Best=&V; Score=Value; }
        }
        if (Best) Results.push_back({I,Best->Site,Best->Wage});
    }
    return Results;
}
inline bool TakeOver(int OutsideJobs,int CoverShifts,bool LocalPartners,const Social::Rules& R={})
{
    return LocalPartners && (OutsideJobs>0 || CoverShifts>=R.CoverMinimum);
}
}
