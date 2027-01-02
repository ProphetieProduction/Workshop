#pragma once
#include "Memory.h"
#include <cmath>

// Station Invaders MeridianCrew, LabHabitat and MeridianAcoustics.
// Physics supplies distances in metres. Negative obstruction means a clear ray.
namespace Civil {
struct Stimulus {
    int Eligible=0, Concealed=0, InShell=0, Screens=0, Attentive=0, Touching=0;
    float Distance=0, FirstHit=-1, Facing=0, Energy=0, Vertical=0;
};
struct Senses {
    float Cone=.65f, TargetMargin=.4f, NearRange=4, ListeningRange=7;
    float OneScreen=.43f, ManyScreens=.17f, ContactRange=13;
};
struct Reading {
    int Valid=0, Seen=0;
    float Air=0, Contact=0, Cutoff=0;
};
inline Reading Perceive(Stimulus s,Senses rules={}){
    for(float f:{s.Distance,s.FirstHit,s.Facing,s.Energy,s.Vertical,rules.Cone,rules.TargetMargin,
                 rules.NearRange,rules.ListeningRange,rules.OneScreen,rules.ManyScreens,rules.ContactRange})
        if(!std::isfinite(f))return {};
    if(s.Distance<0||s.Screens<0||s.Energy<0||s.Vertical<0||rules.TargetMargin<0||
       rules.NearRange<=0||rules.ListeningRange<=0||rules.ContactRange<=0||
       rules.OneScreen<0||rules.ManyScreens<0||std::abs(rules.Cone)>1)return {};
    const bool clear=s.FirstHit<0 || s.FirstHit>=s.Distance-rules.TargetMargin;
    const bool seen=s.Eligible && !s.Concealed && !s.InShell && s.Facing>rules.Cone && clear;
    const float loss=s.Screens==0?1.f:s.Screens==1?rules.OneScreen:rules.ManyScreens;
    const float range=s.Attentive?rules.ListeningRange:rules.NearRange;
    const float air=s.Energy*(loss/(1+s.Distance*s.Distance/(range*range)));
    const float contact=!s.Touching||s.Distance>=rules.ContactRange?0.f:
        s.Energy*(1-s.Distance/rules.ContactRange)/(1+s.Distance*.17f+s.Vertical*.85f+s.Screens*.22f);
    return {1,seen,air,contact,s.Screens==0?18000.f:s.Screens==1?1750.f:680.f};
}
// A sound can attest to an incident, never by itself to the actor's identity.
// The host supplies a distinct sound subject and event and its own hearing floor.
inline Account<int> Witness(Reading r,int who,int month,int actor,int sightEvent,
                            int sound,int soundEvent,float floor){
    using Entry=Account<int>;
    if(!r.Valid||who<=0||month<=0)return {};
    if(r.Seen && actor>0 && sightEvent>0)
        return {who,actor,who,sightEvent,month,Entry::EConfidence::FirstHand};
    if(std::isfinite(floor)&&floor>=0 && r.Air>floor && sound>0 && sound!=actor &&
       soundEvent>0 && soundEvent!=sightEvent)
        return {who,sound,who,soundEvent,month,Entry::EConfidence::FirstHand};
    return {};
}
}
