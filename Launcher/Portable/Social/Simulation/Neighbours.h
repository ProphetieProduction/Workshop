#pragma once
#include "Rules.h"
namespace Neighbours
{
enum class Change { None, Invite, Strain, Split, ReturnKey, MoveOn };
struct Household
{
    int Since,Protected,Last;
    Change Review(int now,bool need,bool canHost,bool close,bool parted,const Social::Rules& R={}) const
    {
        if(Protected) return now>=Protected?Change::MoveOn:Change::None;
        if(!Since) return need && canHost && close && !parted && now-Last>=R.InviteInterval?Change::Invite:Change::None;
        if(!need) return Change::ReturnKey;
        if(now-Since>=R.SplitAfter) return Change::Split;
        return now-Since==R.StrainAfter?Change::Strain:Change::None;
    }
    bool CanStay(int now,bool spare,const Social::Rules& R={}) const
    {
        return spare && Since && !Protected && now-Since>=R.StayAfter && now-Since<R.SplitAfter;
    }
};
}
