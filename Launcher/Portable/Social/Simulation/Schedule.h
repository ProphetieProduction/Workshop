#pragma once
#include "Rules.h"
#include "CivilLife.h"

namespace Civil
{
// The host chooses the time origin. Intervals are half open.
struct Shift
{
    int Start, End;
    bool Contains(int Minute) const { return Minute>=Start && Minute<End; }
};
enum class Activity { Home, ShiftWork, Shopping, Socialising };
struct Decision
{
    Activity What;
    int Destination; // 0 home, 1 workplace, 2 public meeting place
};
inline Decision At(Shift Hours, int Minute, Goal Priority, int Money, int Fatigue,
    bool IsClerk, bool Private, int Phase,int Closing=Social::Rules{}.Closing,int BreakLength=Social::Rules{}.BreakLength,int ShoppingTime=Social::Rules{}.ShoppingTime,const Social::Rules& R={})
{
    if (Hours.Contains(Minute) && (IsClerk || Priority==Goal::Work || Private))
        return {Activity::ShiftWork,1};
    if (Private || Fatigue>=R.FatigueLimit || Minute>=Closing) return {Activity::Home,0};
    const int BreakStart=Priority==Goal::Work ? Hours.End : Phase;
    if (Minute<BreakStart || Minute>=BreakStart+BreakLength) return {Activity::Home,0};
    if (Money>=R.ShoppingCash && Minute<BreakStart+ShoppingTime) return {Activity::Shopping,2};
    return Priority==Goal::Rest ? Decision{Activity::Home,0} : Decision{Activity::Socialising,2};
}
inline Decision At(Shift Hours,int Minute,Goal Priority,int Money,int Fatigue,bool IsClerk,
    bool Private,int Phase,const Social::Rules& R)
{
    return At(Hours,Minute,Priority,Money,Fatigue,IsClerk,Private,Phase,R.Closing,R.BreakLength,R.ShoppingTime,R);
}
struct Trade
{
    int Cash, Till, Stock;
    bool Buy(int Price,Shift Hours,int Minute,int Duration)
    {
        if (Price<1 || Cash<Price || Stock<=0 || Duration<0 ||
            !Hours.Contains(Minute) || Duration>Hours.End-Minute) return false;
        Cash-=Price;
        Till+=Price;
        --Stock;
        return true;
    }
};
inline int Quote(int Base,int Stock,int Capacity,int Trust,const Social::Rules& R={})
{
    const int Price=Base+(Stock*R.ScarcityFactor<=Capacity ? R.ScarcityMarkup : 0)-(Trust>=R.DiscountTrust ? R.TrustDiscount : 0);
    return Price<R.MinimumPrice ? R.MinimumPrice : Price;
}

template<class Id> struct Trip
{
    Id From,To,Visit;
    int Start=0,End=0;
    bool Rear=false;
    int Pause=0;
    bool Moving() const { return To!=Id{}; }
};
template<class Id>
Trip<Id> Round(int time,Id from,Id stop,Id back,int start,int arrive,int leave,int until,bool rear,int pause)
{
    if(time<start || time>=until) return {};
    if(time<arrive) return {from,stop,{},start,arrive,rear,pause};
    if(time<leave) return {{},{},stop,arrive,leave,false};
    return {stop,back,{},leave,until,!rear};
}
}
