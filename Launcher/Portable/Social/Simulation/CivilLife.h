#pragma once
#include "Rules.h"

// Deterministic rules. No renderer, random generator or engine state.
namespace Civil
{
struct Needs
{
    int Safety, Solidarity, Income;
    constexpr int Value(Needs Effect) const
    {
        return Safety*Effect.Safety + Solidarity*Effect.Solidarity + Income*Effect.Income;
    }
};
// Non-empty range. The array overload below retains the original API.
template<class Plan>
constexpr const Plan& Choose(Needs Priorities,const Plan* Plans,int Count)
{
    // First plan is the available fallback. Keep it on a tie.
    const Plan* Best = Plans;
    for (const Plan* It=Plans; It!=Plans+Count; ++It)
    {
        const auto& Candidate=*It;
        if (Candidate.Feasible && Priorities.Value(Candidate.Effects)>Priorities.Value(Best->Effects))
            Best = &Candidate;
    }
    return *Best;
}
template<class Plan, int N>
constexpr const Plan& Choose(Needs Priorities, const Plan (&Plans)[N])
{
    return Choose(Priorities,Plans,N);
}
enum class Goal { Rest, Work, Visit };
constexpr Goal PlanMonth(Needs N,int Cash,int Fatigue,int Missed,const Social::Rules& R={})
{
    struct Option { Goal Action; bool Feasible; Needs Effects; };
    const Option Plans[] = {
        {Goal::Rest,true,{Fatigue+R.RestBase,0,0}},
        {Goal::Work,true,{0,0,Cash<R.LowCash?R.UrgentIncome:R.NormalIncome}},
        {Goal::Visit,Cash>=R.VisitCash,{R.VisitSafety,Missed+R.VisitSolidarity,0}}
    };
    return Choose(N,Plans).Action;
}
enum class Intent { Admit, Bluff, Persuade };
enum class Outcome { Thanks, Refused, Believed, Exposed, Vouched, Silence };
struct Perception
{
    bool Heard, Witness, Rumour;
    int Trust, Respect, Fear;
};
struct Turn
{
    Outcome Reply;
    int Trust, Respect, Notoriety, Favour;
};
constexpr Turn Decide(Intent What,Needs N,Perception P,const Social::Rules& R={})
{
    if (!P.Heard) return {Outcome::Silence,0,0,0,0};
    if (What==Intent::Admit) return {Outcome::Thanks,R.AdmitTrust,R.AdmitRespect,0,0};
    if (What==Intent::Bluff)
    {
        if (P.Witness) return {Outcome::Exposed,R.ExposureTrust,R.ExposureRespect,R.ExposureNotoriety,0};
        if (P.Rumour || P.Trust<R.BluffTrust) return {Outcome::Refused,0,0,0,0};
        return {Outcome::Believed,0,0,0,R.BluffFavour};
    }
    if (N.Solidarity+P.Trust+P.Respect >= N.Safety+P.Fear+(P.Rumour?R.RumourBarrier:R.PersuasionBarrier))
        return {Outcome::Vouched,R.VouchTrust,0,0,R.VouchFavour};
    return {Outcome::Refused,0,0,0,0};
}
}
