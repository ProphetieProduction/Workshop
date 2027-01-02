#pragma once
#include "Rules.h"
namespace CrewTies
{
enum class Attitude { Stranger, Ally, Hurt, Rival, Estranged, Reconciled };
struct History
{
    int Picked,Passed,Peace;
    Attitude At(int now,const Social::Rules& R={}) const
    {
        if(Peace) return Attitude::Reconciled;
        if(Picked) return Attitude::Ally;
        if(!Passed) return Attitude::Stranger;
        const int age=now-Passed;
        return age>=R.EstrangedAfter?Attitude::Estranged:age>=R.RivalAfter?Attitude::Rival:Attitude::Hurt;
    }
    bool Refuses(int now,const Social::Rules& R={}) const
    {
        return At(now,R)==Attitude::Rival || At(now,R)==Attitude::Estranged;
    }
    int Repair(int now,const Social::Rules& R={}) const
    {
        return Refuses(now,R)?(At(now,R)==Attitude::Estranged?R.EstrangedPrice:R.RivalPrice):0;
    }
    bool Shares(int now,int previous,int trust,const Social::Rules& R={}) const
    {
        return At(now,R)==Attitude::Ally && now>Picked && now-previous>=R.ShareInterval && trust>=R.ShareTrust;
    }
};
inline bool CanHire(bool open,bool together,int available,int invoice,int wage,int prior,int now)
{
    return open && together && wage>0 && available-invoice>=wage && prior!=now;
}
}
