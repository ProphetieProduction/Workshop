#pragma once
#include <cmath>
#include <cstdint>
#include <limits>

// MJWorkshop.cpp: credit supplies only after checking the entire bill,
// retain a delegated order on shortage, never catch up multiple jobs at once.
namespace GrokCraft {
using I=std::int32_t;
enum class Result:I { Complete, Working, Missing, Away, AlreadyDone, Invalid, Idle };
enum class Effect:I { None, Refit, Upgrade };
struct Slot { I Available=0, Consume=0, Produce=0; };
struct Equipment { I Away=0, LongFilter=0, Upgraded=0; float Wear=0; };
struct Order { I Job=0; float Progress=0; };
struct Receipt { Result Status=Result::Invalid; I MissingSlot=-1; };

inline Receipt Craft(Slot* slots,I count,Equipment& target,Effect effect,bool preview=false) {
    if(!slots || count<=0 || !std::isfinite(target.Wear) || target.Wear<0 ||
       effect<Effect::None || effect>Effect::Upgrade)return {};
    if(effect==Effect::Refit){
        if(target.Away)return {Result::Away};
        if(target.LongFilter && target.Wear==0)return {Result::AlreadyDone};
    }
    if(effect==Effect::Upgrade && target.Upgraded)return {Result::AlreadyDone};
    bool cost=false,product=effect!=Effect::None;
    for(I i=0;i<count;++i){
        const auto& row=slots[i];
        if(row.Available<0 || row.Consume<0 || row.Produce<0)return {};
        if(row.Available<row.Consume)return {Result::Missing,i};
        if(row.Available-row.Consume>std::numeric_limits<I>::max()-row.Produce)return {};
        cost|=row.Consume>0;product|=row.Produce>0;
    }
    if(!cost || !product)return {};
    if(!preview){
        for(I i=0;i<count;++i)slots[i].Available+=slots[i].Produce-slots[i].Consume;
        if(effect==Effect::Refit){target.Wear=0;target.LongFilter=1;}
        if(effect==Effect::Upgrade)target.Upgraded=1;
    }
    return {Result::Complete};
}
inline Receipt Bench(Order& order,I recipe,float work,Slot* rows,I count,Equipment& target,Effect effect) {
    if(!order.Job)return {Result::Idle};
    if(recipe<=0 || order.Job!=recipe || !std::isfinite(work) || work<0 ||
       !std::isfinite(order.Progress) || order.Progress<0 || order.Progress>1)return {};
    order.Progress+=work;
    if(order.Progress<1)return {Result::Working};
    auto result=Craft(rows,count,target,effect);
    if(result.Status==Result::Complete)order.Job=0;
    order.Progress=0;
    return result;
}
// Original seven jobs. A host with different items can supply its own rows.
// Whole units only. The host retains any fractional cargo on the vehicle.
enum Stock:I { Stores, Blanks, Ice, Membranes, Filters, Coolant, Meals, AirCases, MealCases, Count };
inline bool Recipe(I job,Slot* rows,I count,Effect& effect) {
    if(!rows || count!=Count || job<1 || job>7)return false;
    for(I i=0;i<count;++i)rows[i].Consume=rows[i].Produce=0;
    effect=Effect::None;
    switch(job){
    case 1: rows[Stores].Consume=1;rows[Blanks].Produce=2;break;
    case 2: rows[Blanks].Consume=rows[Ice].Consume=1;rows[Membranes].Produce=1;break;
    case 3: rows[Membranes].Consume=rows[Blanks].Consume=1;rows[Filters].Produce=1;break;
    case 4: rows[Filters].Consume=1;effect=Effect::Refit;break;
    case 5: rows[Blanks].Consume=2;rows[Coolant].Consume=1;effect=Effect::Upgrade;break;
    case 6: rows[Membranes].Consume=1;rows[AirCases].Produce=1;break;
    case 7: rows[Meals].Consume=1;rows[MealCases].Produce=1;break;
    }
    return true;
}
}
