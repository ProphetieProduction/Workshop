#pragma once
#include <algorithm>
#include <cstdint>
#include <limits>

// MJColony::Farming/Heat/Prepare and MJFreight::UpdateWater/WaterAction.
// One unit of power is one circuit. All day indices are positive, local
// to the host calendar. Advance only while the irrigation system is active.
namespace GrokFarm {
using I=std::int32_t;
struct Site {
    I Built=0, Seeds=0, Water=0, Power=0, Housing=0, PrioritizeCrop=0, Farms=0, Nursery=0;
};
struct Rates { I Ordinary=4, Priority=6, NurseryBonus=2, TrustCost=2; };
struct Forecast { I Growing=0, Heated=0, Yield=0; };
struct Irrigation {
    I LastDay=0, WaterDays=0, WorkshopDays=0, KitchenDays=0, Stores=0, Trust=0;
    I Lost=0, Dry=0, Warning=0, HandWatered=0, Stranded=0;
};
enum class Job:I { Update, ShareStore, ShareKitchen, Prime };
enum class Status:I { Done, Unneeded, Missing, Invalid };

inline I Stock(std::int64_t x){
    return static_cast<I>(std::clamp<std::int64_t>(x,0,std::numeric_limits<I>::max()));
}
inline Forecast Preview(Site s,Rates rate={}){
    const bool growing=s.Built && s.Seeds && s.Water>0 &&
        (s.Power>=2 || (s.Power==1 && (s.PrioritizeCrop || !s.Housing)));
    const auto amount=std::int64_t(s.Farms)+(s.PrioritizeCrop?rate.Priority:rate.Ordinary)
        +(s.Nursery?rate.NurseryBonus:0);
    return {growing,s.Housing && s.Power>int(growing),growing?Stock(amount):0};
}
inline void Refresh(Irrigation& c){
    if(!c.WaterDays && c.Stranded)c.Dry=1;
    c.Warning=c.Dry || !c.WaterDays;
    if(!c.Warning)c.HandWatered=0;
}
inline Status Service(Irrigation& c,Job action,I day,Rates rate={}){
    if(day<=0 || day<c.LastDay || c.LastDay<0 || c.WaterDays<0 || c.WorkshopDays<0 ||
       c.KitchenDays<0 || c.Stores<0 || c.Trust<0 || c.Lost<0 || rate.TrustCost<0 ||
       action<Job::Update || action>Job::Prime)return Status::Invalid;
    const I elapsed=c.LastDay?day-c.LastDay:0;
    if(elapsed){
        const I covered=c.Dry?0:c.WaterDays;
        if(!c.Dry)c.WaterDays=std::max(0,c.WaterDays-elapsed);
        const I loss=std::max(0,elapsed-covered-int(c.HandWatered!=0));
        if(loss){
            c.Lost=Stock(std::int64_t(c.Lost)+loss);
            c.Trust=Stock(c.Trust-std::int64_t(rate.TrustCost)*loss);
            c.Dry=1;
        }
        c.HandWatered=0;
        c.KitchenDays=std::max(0,c.KitchenDays-elapsed);
        c.WorkshopDays=std::max(0,c.WorkshopDays-elapsed);
    }
    c.LastDay=day;
    Refresh(c);
    if(action==Job::Update)return Status::Done;
    if(!c.Warning)return Status::Unneeded;
    if(action==Job::Prime){
        if(!c.Dry)return Status::Unneeded;
        if(c.WorkshopDays)--c.WorkshopDays;
        else if(c.Stores)--c.Stores;
        else return Status::Missing;
        c.Stranded=c.Dry=0;
        Refresh(c);
    }else{
        if(c.HandWatered)return Status::Unneeded;
        I& supply=action==Job::ShareStore?c.Stores:c.KitchenDays;
        if(!supply)return Status::Missing;
        --supply;c.HandWatered=1;
    }
    return Status::Done;
}
// Apply once to the outgoing forecast on the arrival copy, before new freight.
inline I Settle(Irrigation& c,I yield,I arrivalDay){
    if(arrivalDay<=0 || yield<0 || c.Lost<0)return -1;
    const auto delivered=Stock(std::int64_t(yield)+int(c.WaterDays>0 && !c.Dry && c.WorkshopDays>0)
        -c.Lost-int(c.Warning && !c.HandWatered));
    c.Lost=c.HandWatered=c.WaterDays=c.WorkshopDays=c.KitchenDays=0;
    c.LastDay=arrivalDay;
    return delivered;
}
}
