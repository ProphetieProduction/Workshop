#pragma once
#include "Rules.h"
#include <algorithm>

namespace Counters
{
enum class Decision { Quiet, Protect, Divert };
inline Decision Choose(int Stock,int Reserve,int Need,int Loyalty,int Trust,int Favours,int Pressure,const Social::Rules& R={})
{
    if (Need<=0 || Stock<=0) return Decision::Quiet;
    // A past favour and personal trust can outweigh loyalty to the employer.
    return Stock>Reserve && R.DiversionBias+Trust+Favours>Loyalty+Pressure ? Decision::Divert : Decision::Protect;
}
struct Books
{
    int Misses, Until;
    enum class Change { None, Failed, Recovered };
    Change Close(int Month,bool Short,int Term,const Social::Rules& R={})
    {
        if (Until)
        {
            if (Month<Until) return Change::None;
            Until=Misses=0;
            return Change::Recovered;
        }
        Misses=Short?Misses+1:0;
        if (Misses<R.MissLimit) return Change::None;
        Until=Month+Term;
        return Change::Failed;
    }
};
struct Terms
{
    int Capacity, Unit, Lot;
};
struct Account
{
    int Stock, Till, Debt;
    // Reserve one unit of working capital for the relief shift.
    bool Cover(int Wage)
    {
        if (Wage<=0 || Till<Wage) return false;
        Till-=Wage;
        return true;
    }
    // Supplier stock, money and the credit limit are checked before committing.
    int Receive(Terms Offer,Account& Vendor,int Limit)
    {
        if (Offer.Unit<1 || Offer.Lot<1 || Limit<Debt || &Vendor==this) return 0;
        const int Units=std::min({Offer.Capacity-Stock,Vendor.Stock,Offer.Lot,(Till+Limit-Debt)/Offer.Unit});
        if (Units<=0) return 0;
        const int Due=Offer.Unit*Units, Paid=std::min(Due,Till);
        Till-=Paid;
        Vendor.Till+=Paid;
        Debt+=Due-Paid;
        Vendor.Stock-=Units;
        Stock+=Units;
        return Units;
    }
    int Pay(Account& Vendor)
    {
        const int Paid=std::min(Till,Debt);
        Debt-=Paid;
        Till-=Paid;
        Vendor.Till+=Paid;
        return Paid;
    }
};
}
