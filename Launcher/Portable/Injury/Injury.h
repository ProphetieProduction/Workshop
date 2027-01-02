#pragma once
#include <algorithm>
#include <cmath>
#include <cstdint>

// Source: Urban Brawl NeutralState, BrawlPlay, OpeningFight and Hideout.
// A round and a career have different lifetimes. Only the host can decide
// which confirmed results count toward a career.
namespace GrokInjury {
using I=std::int32_t;
struct Rules {
    I Moderate=3,Severe=6,Limit=10;
    float PaceLoss=.085f,CycleCost=.08f,ReloadFactor=1.3f,SkillLoss=.06f;
};
struct Round { I Stun=0,Physical=0,Out=0; };
struct Impact { I Stun=0,Physical=0; };
struct Report {
    I Accepted=0,Withdraw=0,Critical=0,Penalty=0;
    float Pace=1,Cycle=1;
};
inline I Level(I boxes,Rules r){
    return boxes>=r.Severe?3:boxes>=r.Moderate?2:boxes>0?1:0;
}
inline Report Resolve(Round& s,Impact pending,Rules r={}){
    if(r.Moderate<=0 || r.Severe<=r.Moderate || r.Limit<r.Severe ||
       !std::isfinite(r.PaceLoss) || r.PaceLoss<0 || r.PaceLoss*6>1 ||
       !std::isfinite(r.CycleCost) || r.CycleCost<0 ||
       pending.Stun<0 || pending.Physical<0 || s.Stun<0 || s.Physical<0 ||
       s.Stun>r.Limit || s.Physical>r.Limit)return {};
    const bool active=!s.Out;
    if(active){
        const auto stun=std::int64_t(s.Stun)+pending.Stun;
        const auto overflow=std::max<std::int64_t>(0,stun-r.Limit);
        s.Stun=I(std::min<std::int64_t>(stun,r.Limit));
        s.Physical=I(std::min<std::int64_t>(std::int64_t(s.Physical)+pending.Physical+overflow,r.Limit));
        s.Out=s.Stun==r.Limit || s.Physical==r.Limit;
    }
    const I penalty=Level(s.Stun,r)+Level(s.Physical,r);
    return {active,active && s.Out,s.Physical==r.Limit,penalty,
            1.f-r.PaceLoss*penalty,1.f+r.CycleCost*penalty};
}

struct Career { I Wrist=0,Fitted=0,Credits=0; };
struct Handling { float ReloadFactor=1,SkillLoss=0; };
inline Handling Modifiers(Career c,Rules rules={}){
    return c.Wrist && !c.Fitted?Handling{rules.ReloadFactor,rules.SkillLoss}:Handling{};
}
inline bool RecordWrist(Career& c,bool confirmed){
    if(!confirmed || c.Fitted || c.Wrist)return false;
    c.Wrist=1;
    return true;
}
struct Visit {
    I Year=0,FirstYear=0,Fee=0,Listed=0,Available=0,Committed=0;
};
enum class Status:I { Unneeded, Busy, Unavailable, TooEarly, Funds, Quoted, Installed };
inline Status Clinic(Career& c,Visit v,bool confirm){
    if(!c.Wrist || c.Fitted)return Status::Unneeded;
    if(v.Committed || !v.Available)return Status::Busy;
    if(!v.Listed || v.Fee<0 || v.FirstYear<=0)return Status::Unavailable;
    if(v.Year<v.FirstYear)return Status::TooEarly;
    if(c.Credits<v.Fee)return Status::Funds;
    if(!confirm)return Status::Quoted;
    c.Credits-=v.Fee;c.Wrist=0;c.Fitted=1;
    return Status::Installed;
}
}
