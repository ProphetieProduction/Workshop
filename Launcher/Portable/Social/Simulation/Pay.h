#pragma once
#include <cstdint>
#include <limits>
#include <initializer_list>

// UTL PayAdvance, NightPay and NightDistrict::Settle (cd4fb32b).
// A record belongs to one verified job, never to the current wage table.
namespace Civil {
struct PayTerms { int Small=18, Medium=42, Full=60, Reduced=12; };
enum class PayAction:int { Ask, Accept, Reduce, Decline, Sign, Request, Collect };
enum class PayResult:int { Blocked, Refused, Quoted, Declined, Requested, Advanced, Signed, Delivered };
struct Envelope {
    int Wage=0, Quote=0, QuotedMonth=0, Declined=0, Advance=0, RequestedMonth=0, Paid=0, Reduced=0;
};
struct PayContext {
    int Month=0, Verified=0, CanClaim=0, Ended=0, CanCall=0;
    int BoundaryCrossed=0, ReturnedItem=0, WalkedTogether=0;
};
struct Balance { int Cash=0, Counterparty=0; };
inline bool Settle(Balance& b,int delta){
    const auto cash=std::int64_t(b.Cash)+delta,other=std::int64_t(b.Counterparty)-delta;
    for(auto amount:{cash,other})
        if(amount>(std::numeric_limits<int>::max)()||amount<(std::numeric_limits<int>::min)())return false;
    b={int(cash),int(other)};
    return true;
}
inline PayResult Payroll(Envelope& e,Balance& b,PayContext c,PayAction action,PayTerms terms={}){
    using A=PayAction;using R=PayResult;
    if(!c.Verified || c.Month<=0 || e.Wage<=0 || e.Paid || e.Advance<0 || e.Advance>=e.Wage ||
       e.QuotedMonth>c.Month || e.RequestedMonth>c.Month || (e.Advance && !e.RequestedMonth))return R::Blocked;
    if(action==A::Collect){
        if(e.RequestedMonth<=0 || (!c.Ended && c.Month==e.RequestedMonth) ||
           !Settle(b,e.Wage-e.Advance))return R::Blocked;
        e.Paid=1;
        return R::Delivered;
    }
    if(!c.CanClaim || e.RequestedMonth)return R::Blocked;
    if(action==A::Sign){
        if(!Settle(b,e.Wage))return R::Blocked;
        e.Paid=1;
        return R::Signed;
    }
    if(action==A::Request){
        if(c.Ended && !Settle(b,e.Wage))return R::Blocked;
        e.RequestedMonth=c.Month;
        e.Paid=c.Ended?1:0;
        return c.Ended?R::Delivered:R::Requested;
    }
    if(c.Ended || e.Declined)return R::Blocked;
    if(action==A::Ask){
        if(!c.CanCall || e.QuotedMonth || e.Wage<=terms.Full || terms.Reduced<=0 ||
           terms.Reduced>terms.Small || terms.Small>terms.Medium || terms.Medium>terms.Full)return R::Blocked;
        e.Quote=c.BoundaryCrossed?0:c.ReturnedItem?terms.Full:c.WalkedTogether?terms.Medium:terms.Small;
        e.QuotedMonth=c.Month;
        e.Reduced=terms.Reduced;
        return e.Quote?R::Quoted:R::Refused;
    }
    if(e.QuotedMonth!=c.Month || e.Quote<=0 || e.Quote>=e.Wage)return R::Blocked;
    if(action==A::Decline){e.Declined=1;return R::Declined;}
    const int amount=action==A::Reduce?e.Reduced:action==A::Accept?e.Quote:0;
    if(amount<=0 || amount>e.Quote || !Settle(b,amount))return R::Blocked;
    e.Advance=amount;
    e.RequestedMonth=c.Month;
    return R::Advanced;
}
}
