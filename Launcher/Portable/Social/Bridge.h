#pragma once
// C ABI v1. Scalars are int32 or float32. Flags use 0 or 1.
// No retained pointers. Use the matching binding and header with each binary.
#ifdef _WIN32
#ifdef GS_BUILD
#define GS_API __declspec(dllexport)
#else
#define GS_API __declspec(dllimport)
#endif
#else
#define GS_API __attribute__((visibility("default")))
#endif
#ifdef __cplusplus
#include "Simulation/Rules.h"
typedef Social::Rules GS_Rules;
extern "C" {
#else
typedef struct {
    int RestBase, LowCash, UrgentIncome, NormalIncome, VisitCash, VisitSafety, VisitSolidarity;
    int AdmitTrust, AdmitRespect, ExposureTrust, ExposureRespect, ExposureNotoriety, BluffTrust, BluffFavour, RumourBarrier, PersuasionBarrier, VouchTrust, VouchFavour;
    int DiversionBias, MissLimit;
    int EstrangedAfter, RivalAfter, EstrangedPrice, RivalPrice, ShareInterval, ShareTrust;
    int RefusalAge, DiscountMonths, Discount;
    int ReferralBonus, Qualification, CoverMinimum;
    int InviteInterval, SplitAfter, StrainAfter, StayAfter;
    int Closing, BreakLength, ShoppingTime, FatigueLimit, ShoppingCash, ScarcityFactor, ScarcityMarkup, DiscountTrust, TrustDiscount, MinimumPrice;
    int BondScale, ServiceScale;
} GS_Rules;
#endif

typedef struct { int Safety, Solidarity, Income; } GS_Needs;
typedef struct { int Heard, Witness, Rumour, Trust, Respect, Fear; } GS_Perception;
typedef struct { int Reply, Trust, Respect, Notoriety, Favour; } GS_Turn;
typedef struct { int Feasible, Safety, Solidarity, Income; } GS_Option;
typedef struct { int Misses, Until; } GS_Books;
typedef struct { int Stock, Till, Debt; } GS_Account;
typedef struct { int Capacity, Unit, Lot; } GS_Terms;
typedef struct { int Picked, Passed, Peace; } GS_History;
typedef struct { int Principal, Since; } GS_Cut;
typedef struct { int Home, Waiting, Experience, Reference; } GS_Applicant;
typedef struct { int Site, Ally, Till, Wage, Stock; } GS_Vacancy;
typedef struct { int Worker, Site, Wage; } GS_Contract;
typedef struct { int Since, Protected, Last; } GS_Household;
typedef struct { int Start, End; } GS_Shift;
typedef struct { int What, Destination; } GS_Decision;
typedef struct { int Cash, Till, Stock; } GS_Trade;
typedef struct { int From, To, Visit, Start, End, Rear, Pause; } GS_Trip;
typedef struct { int Person, Place, Public, Knows; } GS_Listener;
typedef struct { int Holder, Subject, Source, Event, Month, Confidence; } GS_Report;
typedef struct { int Status, Bond, Seen, Owed; } GS_Contact;

GS_API int gs1_Defaults(GS_Rules* out,int bytes);
GS_API int gs1_Value(const GS_Needs* n, const GS_Needs* effects);
GS_API int gs1_Choose(const GS_Needs* n, const GS_Option* options, int count);
GS_API int gs1_PlanMonth(const GS_Rules* rules, const GS_Needs* n, int cash, int fatigue, int missed);
GS_API int gs1_Decide(const GS_Rules* rules, int intent, const GS_Needs* n, const GS_Perception* p, GS_Turn* out);
GS_API int gs1_ChooseStock(const GS_Rules* rules, int stock, int reserve, int need, int loyalty, int trust, int favours, int pressure);
GS_API int gs1_Close(const GS_Rules* rules, GS_Books* b, int month, int shortage, int term);
GS_API int gs1_Cover(GS_Account* buyer, int wage);
GS_API int gs1_Receive(GS_Account* buyer, const GS_Terms* offer, GS_Account* supplier, int limit);
GS_API int gs1_Pay(GS_Account* buyer, GS_Account* supplier);
GS_API int gs1_AttitudeAt(const GS_Rules* rules, const GS_History* h, int now);
GS_API int gs1_Refuses(const GS_Rules* rules, const GS_History* h, int now);
GS_API int gs1_Repair(const GS_Rules* rules, const GS_History* h, int now);
GS_API int gs1_Shares(const GS_Rules* rules, const GS_History* h, int now, int previous, int trust);
GS_API int gs1_CanHire(int open, int together, int available, int invoice, int wage, int prior, int now);
GS_API int gs1_Age(const GS_Cut* cut, int now);
GS_API int gs1_Refused(const GS_Rules* rules, const GS_Cut* cut, int now);
GS_API int gs1_Collect(GS_Cut* cut, int* wallet, int* till);
GS_API int gs1_Rate(const GS_Rules* rules, int month, int reopened, int price, int used);
GS_API int gs1_Sponsor(int searching, int funded, int cost, int cash);
GS_API int gs1_TakeOver(const GS_Rules* rules, int outsideJobs, int shifts, int local);
GS_API int gs1_Review(const GS_Rules* rules, const GS_Household* home, int now, int need, int canHost, int close, int parted);
GS_API int gs1_CanStay(const GS_Rules* rules, const GS_Household* home, int now, int spare);
GS_API int gs1_Contains(const GS_Shift* hours, int minute);
GS_API int gs1_At(const GS_Rules* rules, const GS_Shift* hours, int minute, int goal, int money, int fatigue, int clerk, int isPrivate, int phase, GS_Decision* out);
GS_API int gs1_Buy(GS_Trade* trade, int price, const GS_Shift* hours, int minute, int duration);
GS_API int gs1_Quote(const GS_Rules* rules, int price, int stock, int capacity, int trust);
GS_API int gs1_Round(int time, int origin, int stop, int back, int start, int arrive, int leave, int until, int rear, int pause, GS_Trip* out);
GS_API int gs1_Moving(const GS_Trip* trip);
GS_API int gs1_CanPass(int samePlace, int hidden, int known, int age, int lifetime);
GS_API int gs1_Adjust(const GS_Rules* rules, GS_Contact* link, int when, int delta, int service);
GS_API int gs1_Valid(const GS_Report* item);
#ifdef __cplusplus
} // extern C
#include "Simulation/Perception.h"
#include "Simulation/Pay.h"
typedef Civil::PayTerms GS_PayTerms;
typedef Civil::Envelope GS_Envelope;
typedef Civil::Balance GS_Balance;
typedef Civil::PayContext GS_PayContext;
typedef Civil::Stimulus GS_Stimulus;
typedef Civil::Senses GS_Senses;
typedef Civil::Reading GS_Reading;
extern "C" {
#else
typedef struct { int Eligible,Concealed,InShell,Screens,Attentive,Touching; float Distance,FirstHit,Facing,Energy,Vertical; } GS_Stimulus;
typedef struct { float Cone,TargetMargin,NearRange,ListeningRange,OneScreen,ManyScreens,ContactRange; } GS_Senses;
typedef struct { int Valid,Seen; float Air,Contact,Cutoff; } GS_Reading;
typedef struct { int Small,Medium,Full,Reduced; } GS_PayTerms;
typedef struct { int Wage,Quote,QuotedMonth,Declined,Advance,RequestedMonth,Paid,Reduced; } GS_Envelope;
typedef struct { int Cash,Counterparty; } GS_Balance;
typedef struct { int Month,Verified,CanClaim,Ended,CanCall,BoundaryCrossed,ReturnedItem,WalkedTogether; } GS_PayContext;
#endif
GS_API void gs1_PayTerms(GS_PayTerms* terms);
GS_API int gs1_Payroll(GS_Envelope* e,GS_Balance* b,const GS_PayContext* c,int action,const GS_PayTerms* terms);
GS_API int gs1_Settle(GS_Balance* b,int delta);
GS_API void gs1_Senses(GS_Senses* rules);
GS_API void gs1_Perceive(const GS_Stimulus* s,const GS_Senses* rules,GS_Reading* result);
GS_API void gs1_Witness(const GS_Reading* r,int who,int month,int actor,int sightEvent,int sound,int soundEvent,float floor,GS_Report* result);
GS_API int gs1_Matches(const GS_Report* item, int who, int about, int through);
GS_API int gs1_NewTo(const GS_Report* item, const GS_Report* previous, int count);
GS_API int gs1_Spread(const GS_Listener* people, int count, int subject, int eventId, int month, GS_Report* out, int capacity);
GS_API int gs1_Match(const GS_Rules* rules, const GS_Applicant* pool, int count, const GS_Vacancy* jobs, int jobCount, GS_Contract* out, int capacity);
#ifdef __cplusplus
}
#endif
