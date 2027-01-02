#include "Injury.h"
using namespace GrokInjury;
static_assert(sizeof(Rules)==28 && sizeof(Round)==12 && sizeof(Impact)==8 && sizeof(Report)==24);
static_assert(sizeof(Career)==12 && sizeof(Visit)==24 && sizeof(Handling)==8);
#if defined(_WIN32)
#define API_EXPORT extern "C" __declspec(dllexport)
#else
#define API_EXPORT extern "C" __attribute__((visibility("default")))
#endif
API_EXPORT void injury1_defaults(Rules* r){*r=Rules{};}
API_EXPORT void injury1_resolve(Round* s,const Impact* p,const Rules* r,Report* out){*out=Resolve(*s,*p,*r);}
API_EXPORT void injury1_handling(const Career* c,const Rules* r,Handling* h){*h=Modifiers(*c,*r);}
API_EXPORT I injury1_record(Career* c,I confirmed){return RecordWrist(*c,confirmed!=0);}
API_EXPORT Status injury1_clinic(Career* c,const Visit* v,I confirm){return Clinic(*c,*v,confirm!=0);}
