#pragma once
#include <cmath>
#include <cstdint>

// One cursor per player/hand. World facts are owned and refreshed by the host.
// Distances in metres, durations in seconds. Id 0 means no hit.
namespace GrokObjects {
using Id = std::uint32_t;
enum class Kind : Id { Scenery, Pickup, Exhibit, Panel, Chair, Bunk, Hatch, Station, Repair, Control };
enum class Verb : Id { None, Inspect, Take, MovePanel, Sit, LieDown, Stand, Seal, Open, Refill, Fix, Activate };
enum class Reason : Id { Ready, Covered, TooHigh, Locked, Occupied, NeedsTool, Full, NoSupply, Invalid };
enum Flags : Id { Covered=1, Locked=2, Occupied=4, NeedsSeal=8, MissingTool=16, Taken=32, Empty=64, NoSpace=128 };
enum class Input : Id { Aim, Press, Hold, Release, Confirm, Cancel, Step };
struct Policy {
    float Reach=3.4f, Sweep=.28f, Lift=1.3f, RefillReach=1.5f, RefillBelow=70, Capacity=100;
};
struct Hit {
    Id Object=0;
    Kind Type=Kind::Scenery;
    Id Flags=0;
    float Distance=0, AboveFeet=0, Seconds=0;
};
struct Cursor {
    Id Target=0;
    Verb Action=Verb::None;
    float Elapsed=0;
    Id Inspecting=0, Resting=0;
};
struct Result {
    Id Target=0;
    Verb Prompt=Verb::None;
    Reason Block=Reason::Ready;
    Verb Effect=Verb::None;
    float Progress=0, FillTo=0;
};

// The host supplies current offers in display order. Action, object and reason
// IDs belong to that host. A zero selection previews the first offer.
struct Offer {
    Id Action=0, Block=0;
    float Seconds=0, Reach=0;
};
struct Gesture {
    Id Target=0, Action=0;
    float Elapsed=0;
};
struct Decision {
    Id Target=0, Prompt=0, Block=0, Effect=0;
    float Progress=0;
};

inline Decision Choose(Gesture& g,Id object,float distance,const Offer* offers,
                       int count,Id selected,Input input,float dt,bool toggle=false) {
    Decision r{};
    if(!object || !offers || count<=0 || !std::isfinite(distance) || distance<0 ||
       input==Input::Step || input==Input::Cancel){g={};return r;}
    const Offer* chosen=nullptr;
    for(int i=0;i<count;++i){
        const auto& a=offers[i];
        if(selected && a.Action!=selected)continue;
        if(!a.Action || !std::isfinite(a.Reach) || !std::isfinite(a.Seconds) ||
           a.Seconds<0 || distance>a.Reach) continue;
        if(chosen){g={};return r;} // ambiguous explicit action
        chosen=&a;
        if(!selected)break;
    }
    if(!chosen){g={};return r;}
    const auto& a=*chosen;
    r={object,a.Action,a.Block};
    if(g.Target!=object || g.Action!=a.Action)g={};
    if(a.Block){g={};return r;}
    if(a.Seconds>0){
        if(!g.Target){
            if(input==Input::Press)g={object,a.Action};
            return r;
        }
        if((toggle && input==Input::Press) || (!toggle && input!=Input::Hold) ||
           !std::isfinite(dt) || dt<0){g={};return r;}
        g.Elapsed+=dt;
        if(g.Elapsed<a.Seconds){r.Progress=g.Elapsed/a.Seconds;return r;}
        r.Progress=1;
    }else if(input!=Input::Press){g={};return r;}
    g={};
    r.Effect=a.Action;
    return r;
}

inline Result Describe(const Policy& p,const Hit& h,float charge) {
    if (!h.Object || h.Type==Kind::Scenery || (h.Flags&Taken)) return {};
    if (!std::isfinite(h.Distance) || h.Distance<0 || !std::isfinite(h.AboveFeet) ||
        !std::isfinite(h.Seconds) || h.Seconds<0 || !std::isfinite(p.Reach) || p.Reach<0 ||
        !std::isfinite(p.Lift)) return {h.Object,Verb::None,Reason::Invalid};
    if (h.Distance>p.Reach) return {};
    Result r{h.Object};
    switch(h.Type) {
    case Kind::Pickup:
    case Kind::Exhibit: r.Prompt=Verb::Inspect; break;
    case Kind::Panel: r.Prompt=Verb::MovePanel; break;
    case Kind::Chair: r.Prompt=Verb::Sit; break;
    case Kind::Bunk: r.Prompt=Verb::LieDown; break;
    case Kind::Hatch: r.Prompt=(h.Flags&NeedsSeal)?Verb::Seal:Verb::Open; break;
    case Kind::Station:
        if(!std::isfinite(charge) || !std::isfinite(p.RefillBelow) || !std::isfinite(p.Capacity) ||
           !std::isfinite(p.RefillReach) || p.RefillReach<0 || charge<0 ||
           p.RefillBelow<0 || p.RefillBelow>p.Capacity) return {h.Object,Verb::None,Reason::Invalid};
        if(h.Distance>=p.RefillReach || charge>=p.RefillBelow) return {};
        r.Prompt=Verb::Refill; break;
    case Kind::Repair: r.Prompt=Verb::Fix; break;
    case Kind::Control: r.Prompt=Verb::Activate; break;
    default: return {h.Object,Verb::None,Reason::Invalid};
    }
    if(h.Flags&Covered) r.Block=Reason::Covered;
    else if(h.Type==Kind::Pickup && h.AboveFeet>p.Lift) r.Block=Reason::TooHigh;
    else if(h.Flags&Locked) r.Block=Reason::Locked;
    else if(h.Flags&Occupied) r.Block=Reason::Occupied;
    else if(h.Flags&MissingTool) r.Block=Reason::NeedsTool;
    else if(h.Flags&Empty) r.Block=Reason::NoSupply;
    return r;
}

// Provide only unobstructed hits. Inspection needs the inspected object again,
// with current facts. A blocked direct hit wins over an easier assisted hit.
inline Result Tick(Cursor& c,const Policy& p,const Hit& direct,const Hit& assisted,
                   Input input,float dt,float charge,bool toggle=false) {
    if(c.Resting) {
        Result r{c.Resting,Verb::Stand};
        if(input==Input::Step || input==Input::Press) {r.Effect=Verb::Stand;c={};}
        return r;
    }
    if(input==Input::Cancel || input==Input::Step){ c={};return {}; }
    Result r=Describe(p,direct,charge);
    const Hit* hit=&direct;
    if(!r.Target && p.Sweep>0 && std::isfinite(p.Sweep)){
        r=Describe(p,assisted,charge);hit=&assisted;
    }
    if(!r.Target || r.Block!=Reason::Ready){ c={};return r; }
    if(c.Inspecting){
        if(c.Inspecting!=r.Target || r.Prompt!=Verb::Inspect){ c={};return r; }
        if(hit->Type==Kind::Exhibit) {r.Prompt=Verb::None;return r;}
        r.Prompt=Verb::Take;
        if(hit->Flags&NoSpace) r.Block=Reason::Full;
        else if(input==Input::Confirm){ r.Effect=Verb::Take;c={}; }
        return r;
    }
    Gesture g{c.Target,Id(c.Action),c.Elapsed};
    const Offer a{Id(r.Prompt),0,r.Prompt==Verb::Inspect?0.f:hit->Seconds,p.Reach};
    auto d=Choose(g,r.Target,hit->Distance,&a,1,a.Action,input,dt,toggle);
    c={g.Target,Verb(g.Action),g.Elapsed};
    r.Progress=d.Progress;
    r.Effect=Verb(d.Effect);
    if(r.Effect==Verb::Inspect)c.Inspecting=r.Target;
    if(r.Effect==Verb::Sit || r.Effect==Verb::LieDown)c.Resting=r.Target;
    if(r.Effect==Verb::Refill)r.FillTo=p.Capacity;
    return r;
}
} // namespace GrokObjects
