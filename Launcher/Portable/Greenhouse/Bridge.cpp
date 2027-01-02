#include "Greenhouse.h"
using namespace GrokFarm;
static_assert(sizeof(Site)==32 && sizeof(Forecast)==12 && sizeof(Rates)==16 && sizeof(Irrigation)==44);
#if defined(_WIN32)
#define API_EXPORT extern "C" __declspec(dllexport)
#else
#define API_EXPORT extern "C" __attribute__((visibility("default")))
#endif
API_EXPORT void farm1_defaults(Rates* r){*r=Rates{};}
API_EXPORT void farm1_preview(const Site* s,const Rates* r,Forecast* f){*f=Preview(*s,*r);}
API_EXPORT Status farm1_service(Irrigation* c,Job action,I day,const Rates* r){return Service(*c,action,day,*r);}
API_EXPORT I farm1_settle(Irrigation* c,I amount,I day){return Settle(*c,amount,day);}
