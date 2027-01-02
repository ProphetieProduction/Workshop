#define GS_BUILD
#include "Bridge.h"
#include "Simulation/CounterRules.h"
#include "Simulation/CrewTies.h"
#include "Simulation/HouseholdRules.h"
#include "Simulation/LabourRules.h"
#include "Simulation/Memory.h"
#include "Simulation/Neighbours.h"
#include "Simulation/Schedule.h"
#include <type_traits>

static_assert(sizeof(int)==4 && sizeof(GS_Rules)==48*sizeof(int));
static_assert(std::is_standard_layout_v<GS_Rules>);
namespace {
Civil::Needs needs(const GS_Needs* p){return {p->Safety,p->Solidarity,p->Income};}
Counters::Account account(const GS_Account* p){return {p->Stock,p->Till,p->Debt};}
void write(GS_Account* to,Counters::Account a){*to={a.Stock,a.Till,a.Debt};}
CrewTies::History history(const GS_History* p){return {p->Picked,p->Passed,p->Peace};}
Household::Cut share(const GS_Cut* p){return {p->Principal,p->Since};}
Neighbours::Household housing(const GS_Household* p){return {p->Since,p->Protected,p->Last};}
Civil::Shift shift(const GS_Shift* p){return {p->Start,p->End};}
Civil::Account<int> report(const GS_Report* p){
    return {p->Holder,p->Subject,p->Source,p->Event,p->Month,Civil::Account<int>::EConfidence(p->Confidence)};
}
}

int gs1_Defaults(GS_Rules* out,int bytes)
{
    if(!out || bytes!=sizeof(GS_Rules)) return -1;
    *out=GS_Rules{};
    return 0;
}

int gs1_Value(const GS_Needs* n, const GS_Needs* effects)
{
    if(!n || !effects) return -1;
    return needs(n).Value(needs(effects));
}

int gs1_Choose(const GS_Needs* n, const GS_Option* options, int count)
{
    if(!n || count<0 || (count && !options)) return -1;
    try {
        if(!count) return -1;
        struct Plan { bool Feasible; Civil::Needs Effects; };
        std::vector<Plan> plans;
        for(int i=0;i<count;++i){
            const auto& p=options[i];
            plans.push_back({p.Feasible!=0,{p.Safety,p.Solidarity,p.Income}});
        }
        return int(&Civil::Choose(needs(n),plans.data(),count)-plans.data());
    } catch (...) { return -1; }
}

int gs1_PlanMonth(const GS_Rules* rules, const GS_Needs* n, int cash, int fatigue, int missed)
{
    if(!rules || !n) return -1;
    return int(Civil::PlanMonth(needs(n),cash,fatigue,missed,*rules));
}

int gs1_Decide(const GS_Rules* rules, int intent, const GS_Needs* n, const GS_Perception* p, GS_Turn* out)
{
    if(!rules || !n || !p || !out) return -1;
    if(intent<0 || intent>2) return -1;
    const auto t=Civil::Decide(Civil::Intent(intent),needs(n),
        {p->Heard!=0,p->Witness!=0,p->Rumour!=0,p->Trust,p->Respect,p->Fear},*rules);
    *out={int(t.Reply),t.Trust,t.Respect,t.Notoriety,t.Favour};
    return 0;
}

int gs1_ChooseStock(const GS_Rules* rules, int stock, int reserve, int need, int loyalty, int trust, int favours, int pressure)
{
    if(!rules) return -1;
    return int(Counters::Choose(stock,reserve,need,loyalty,trust,favours,pressure,*rules));
}

int gs1_Close(const GS_Rules* rules, GS_Books* b, int month, int shortage, int term)
{
    if(!rules || !b) return -1;
    Counters::Books books{b->Misses,b->Until};
    const auto result=books.Close(month,shortage,term,*rules);
    *b={books.Misses,books.Until};
    return int(result);
}

int gs1_Cover(GS_Account* buyer, int wage)
{
    if(!buyer) return -1;
    auto shop=account(buyer);
    const bool result=shop.Cover(wage);
    write(buyer,shop);
    return result;
}

int gs1_Receive(GS_Account* buyer, const GS_Terms* offer, GS_Account* supplier, int limit)
{
    if(!buyer || !offer || !supplier) return -1;
    if(buyer==supplier) return 0;
    auto shop=account(buyer),vendor=account(supplier);
    const int count=shop.Receive({offer->Capacity,offer->Unit,offer->Lot},vendor,limit);
    write(buyer,shop); write(supplier,vendor);
    return count;
}

int gs1_Pay(GS_Account* buyer, GS_Account* supplier)
{
    if(!buyer || !supplier) return -1;
    auto shop=account(buyer),vendor=account(supplier);
    const int amount=shop.Pay(buyer==supplier ? shop : vendor);
    write(buyer,shop);
    if(buyer!=supplier) write(supplier,vendor);
    return amount;
}

int gs1_AttitudeAt(const GS_Rules* rules, const GS_History* h, int now)
{
    if(!rules || !h) return -1;
    return int(history(h).At(now,*rules));
}

int gs1_Refuses(const GS_Rules* rules, const GS_History* h, int now)
{
    if(!rules || !h) return -1;
    return history(h).Refuses(now,*rules);
}

int gs1_Repair(const GS_Rules* rules, const GS_History* h, int now)
{
    if(!rules || !h) return -1;
    return history(h).Repair(now,*rules);
}

int gs1_Shares(const GS_Rules* rules, const GS_History* h, int now, int previous, int trust)
{
    if(!rules || !h) return -1;
    return history(h).Shares(now,previous,trust,*rules);
}

int gs1_CanHire(int open, int together, int available, int invoice, int wage, int prior, int now)
{
    return CrewTies::CanHire(open,together,available,invoice,wage,prior,now);
}

int gs1_Age(const GS_Cut* cut, int now)
{
    if(!cut) return -1;
    return share(cut).Age(now);
}

int gs1_Refused(const GS_Rules* rules, const GS_Cut* cut, int now)
{
    if(!rules || !cut) return -1;
    return share(cut).Refused(now,*rules);
}

int gs1_Collect(GS_Cut* cut, int* wallet, int* till)
{
    if(!cut || !wallet || !till) return -1;
    auto value=share(cut);
    const bool result=value.Collect(*wallet,*till);
    *cut={value.Principal,value.Since};
    return result;
}

int gs1_Rate(const GS_Rules* rules, int month, int reopened, int price, int used)
{
    if(!rules) return -1;
    return Household::Terms(month,reopened,price,used,*rules);
}

int gs1_Sponsor(int searching, int funded, int cost, int cash)
{
    return Household::Sponsor(searching,funded,cost,cash);
}

int gs1_TakeOver(const GS_Rules* rules, int outsideJobs, int shifts, int local)
{
    if(!rules) return -1;
    return Labour::TakeOver(outsideJobs,shifts,local,*rules);
}

int gs1_Review(const GS_Rules* rules, const GS_Household* home, int now, int need, int canHost, int close, int parted)
{
    if(!rules || !home) return -1;
    return int(housing(home).Review(now,need,canHost,close,parted,*rules));
}

int gs1_CanStay(const GS_Rules* rules, const GS_Household* home, int now, int spare)
{
    if(!rules || !home) return -1;
    return housing(home).CanStay(now,spare,*rules);
}

int gs1_Contains(const GS_Shift* hours, int minute)
{
    if(!hours) return -1;
    return shift(hours).Contains(minute);
}

int gs1_At(const GS_Rules* rules, const GS_Shift* hours, int minute, int goal, int money, int fatigue, int clerk, int isPrivate, int phase, GS_Decision* out)
{
    if(!rules || !hours || !out) return -1;
    if(goal<0 || goal>2) return -1;
    const auto result=Civil::At(shift(hours),minute,Civil::Goal(goal),money,fatigue,clerk,isPrivate,phase,*rules);
    *out={int(result.What),result.Destination};
    return 0;
}

int gs1_Buy(GS_Trade* trade, int price, const GS_Shift* hours, int minute, int duration)
{
    if(!trade || !hours) return -1;
    Civil::Trade sale{trade->Cash,trade->Till,trade->Stock};
    const bool result=sale.Buy(price,shift(hours),minute,duration);
    *trade={sale.Cash,sale.Till,sale.Stock};
    return result;
}

int gs1_Quote(const GS_Rules* rules, int price, int stock, int capacity, int trust)
{
    if(!rules) return -1;
    return Civil::Quote(price,stock,capacity,trust,*rules);
}

int gs1_Round(int time, int origin, int stop, int back, int start, int arrive, int leave, int until, int rear, int pause, GS_Trip* out)
{
    if(!out) return -1;
    const auto t=Civil::Round(time,origin,stop,back,start,arrive,leave,until,rear,pause);
    *out={t.From,t.To,t.Visit,t.Start,t.End,t.Rear,t.Pause};
    return 0;
}

int gs1_Moving(const GS_Trip* trip)
{
    if(!trip) return -1;
    return Civil::Trip<int>{trip->From,trip->To,trip->Visit,trip->Start,trip->End,trip->Rear!=0,trip->Pause}.Moving();
}

int gs1_CanPass(int samePlace, int hidden, int known, int age, int lifetime)
{
    return Civil::CanPass(samePlace,hidden,known,age,lifetime);
}

int gs1_Adjust(const GS_Rules* rules, GS_Contact* link, int when, int delta, int service)
{
    if(!rules || !link) return -1;
    Civil::ContactState status=Civil::ContactState(link->Status);
    Civil::Adjust(status,link->Bond,link->Seen,link->Owed,when,delta,service,*rules);
    link->Status=int(status);
    return 0;
}

static_assert(sizeof(GS_PayTerms)==16 && sizeof(GS_Envelope)==32 && sizeof(GS_PayContext)==32 && sizeof(GS_Balance)==8);
void gs1_PayTerms(GS_PayTerms* terms){if(terms)*terms={};}
int gs1_Payroll(GS_Envelope* e,GS_Balance* b,const GS_PayContext* c,int action,const GS_PayTerms* terms){
    return e&&b&&c&&terms?int(Civil::Payroll(*e,*b,*c,Civil::PayAction(action),*terms)):0;
}
int gs1_Settle(GS_Balance* b,int delta){return b&&Civil::Settle(*b,delta);}
static_assert(sizeof(GS_Senses)==28 && sizeof(GS_Reading)==20 && sizeof(GS_Stimulus)==44);
void gs1_Senses(GS_Senses* rules){if(rules)*rules={};}
void gs1_Perceive(const GS_Stimulus* s,const GS_Senses* rules,GS_Reading* result){
    if(result)*result=s&&rules?Civil::Perceive(*s,*rules):GS_Reading{};
}
void gs1_Witness(const GS_Reading* r,int who,int month,int actor,int sightEvent,int sound,int soundEvent,float floor,GS_Report* result){
    if(!result)return;
    auto a=Civil::Witness(r?*r:GS_Reading{},who,month,actor,sightEvent,sound,soundEvent,floor);
    *result={a.Holder,a.Subject,a.Source,a.Event,a.Month,int(a.Confidence)};
}
int gs1_Valid(const GS_Report* item)
{
    if(!item) return -1;
    return report(item).Valid();
}

int gs1_Matches(const GS_Report* item, int who, int about, int through)
{
    if(!item) return -1;
    return report(item).Matches(who,about,through);
}

int gs1_NewTo(const GS_Report* item, const GS_Report* previous, int count)
{
    if(!item || count<0 || (count && !previous)) return -1;
    try {
        std::vector<Civil::Account<int>> entries;
        for(int i=0;i<count;++i) entries.push_back(report(previous+i));
        return report(item).NewTo(entries);
    } catch (...) { return -1; }
}

int gs1_Spread(const GS_Listener* people, int count, int subject, int eventId, int month, GS_Report* out, int capacity)
{
    if(count<0 || (count && !people) || capacity<0 || (capacity && !out)) return -1;
    try {
        std::vector<Civil::Listener<int>> roster;
        for(int i=0;i<count;++i){
            const auto& p=people[i];
            roster.push_back({p.Person,p.Place,p.Public!=0,p.Knows!=0});
        }
        const auto reports=Civil::Spread(roster,subject,eventId,month);
        if(int(reports.size())>capacity) return -1;
        int index=0;
        for(const auto& r:reports)
            out[index++]={r.Holder,r.Subject,r.Source,r.Event,r.Month,int(r.Confidence)};
        return index;
    } catch (...) { return -1; }
}

int gs1_Match(const GS_Rules* rules, const GS_Applicant* pool, int count, const GS_Vacancy* jobs, int jobCount, GS_Contract* out, int capacity)
{
    if(!rules || count<0 || (count && !pool) || jobCount<0 || (jobCount && !jobs) || capacity<0 || (capacity && !out)) return -1;
    try {
        std::vector<Labour::Applicant> applicants;
        for(int i=0;i<count;++i){
            const auto& p=pool[i];
            applicants.push_back({p.Home,p.Waiting,p.Experience,p.Reference});
        }
        std::vector<Labour::Vacancy> sites;
        for(int i=0;i<jobCount;++i){
            const auto& j=jobs[i];
            sites.push_back({j.Site,j.Ally,j.Till,j.Wage,j.Stock});
        }
        const auto contracts=Labour::Match(applicants,sites,*rules);
        if(int(contracts.size())>capacity) return -1;
        int index=0;
        for(const auto& r:contracts) out[index++]={r.Worker,r.Site,r.Wage};
        return index;
    } catch (...) { return -1; }
}
