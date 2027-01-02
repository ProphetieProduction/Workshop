#pragma once
#include "Rules.h"

namespace Household
{
struct Cut
{
    int Principal, Since;
    int Age(int Now) const {return Principal>0 && Since>0 && Now>Since?Now-Since:0;}
    bool Refused(int Now,const Social::Rules& R={}) const {return Age(Now)>=R.RefusalAge;}
    bool Collect(int& Wallet,int& Till)
    {
        if(Principal<=0 || Wallet<Principal) return false;
        Wallet-=Principal;
        Till+=Principal;
        Principal=Since=0;
        return true;
    }
};
// A sponsored household keeps trade terms for a configurable number of calendar months from reopening.
inline int Terms(int Month,int Reopened,int Base,bool Used,const Social::Rules& R={})
{
    return Reopened>0 && Month>=Reopened && Month-Reopened<R.DiscountMonths && !Used && Base>R.Discount ? Base-R.Discount : Base;
}
inline bool Sponsor(int Searching,int Funded,int Cost,int Cash)
{
    return Searching>0 && !Funded && Cost>0 && Cash>=Cost;
}
}
