#pragma once
#include "Rules.h"
#include <vector>

namespace Civil
{
template<class Id> struct Account
{
    Id Holder, Subject, Source, Event;
    int Month=0;
    enum class EConfidence { Unconfirmed, FirstHand } Confidence=EConfidence::Unconfirmed;
    bool Valid() const
    {
        return Holder!=Id{} && Subject!=Id{} && Source!=Id{} && Event!=Id{} && Month>0;
    }
    bool Matches(const Id& who,const Id& about,int through) const
    {
        return Holder==who && Subject==about && Source!=Id{} && Event!=Id{} && Month>0 && Month<=through;
    }
    template<class Range> bool NewTo(const Range& history) const
    {
        if(!Valid()) return false;
        for(const auto& known:history)
            if(known.Holder==Holder && known.Subject==Subject && known.Source==Source && known.Event==Event)
                return false;
        return true;
    }
};

// Snapshot public witnesses before transmitting. Only the first informed
// speaker in roster order can relay this incident at each meeting place.
template<class Id> struct Listener { Id Person,Place; bool Public,Knows; };
template<class Id>
std::vector<Account<Id>> Spread(const std::vector<Listener<Id>>& people,Id subject,Id event,int month)
{
    std::vector<Account<Id>> reports;
    for(const auto& to:people)
    {
        if(!to.Public || to.Knows || to.Place==Id{}) continue;
        for(const auto& from:people)
            if(from.Public && from.Knows && from.Place==to.Place)
            {
                reports.push_back({to.Person,subject,from.Person,event,month});
                break;
            }
    }
    return reports;
}
inline bool CanPass(bool same,bool hidden,bool known,int age,int lifetime)
{
    return same && !hidden && !known && age>=0 && age<=lifetime;
}
enum class ContactState { None, Active, Strained, Lost };
inline void Adjust(ContactState& status,int& bond,int& seen,int& owed,int when,int delta,int service,const Social::Rules& R={})
{
    delta*=R.BondScale;
    service*=R.ServiceScale;
    bond=bond+delta>0?bond+delta:0;
    seen=when;
    if(delta>0) status=ContactState::Active;
    if(!bond && delta<0) status=ContactState::Lost;
    owed=owed+service>0?owed+service:0;
}
}
