#include "Interaction.h"
using namespace GrokObjects;
static_assert(sizeof(Cursor)==20 && sizeof(Hit)==24 && sizeof(Policy)==24 && sizeof(Result)==24);
#if defined(_WIN32)
#define OBJECT_API __declspec(dllexport)
#else
#define OBJECT_API __attribute__((visibility("default")))
#endif
static_assert(sizeof(Offer)==16 && sizeof(Gesture)==12 && sizeof(Decision)==20);
extern "C" OBJECT_API void grok_objects_choose_v1(Gesture* g,Id object,float distance,
    const Offer* offers,int count,Id selected,Input input,float dt,int toggle,Decision* out) {
    *out=Choose(*g,object,distance,offers,count,selected,input,dt,toggle!=0);
}
extern "C" OBJECT_API void grok_objects_defaults_v1(Policy* p) { *p=Policy{}; }
extern "C" OBJECT_API void grok_objects_tick_v1(Cursor* c,const Policy* p,const Hit* direct,
    const Hit* assisted,Input input,float dt,float charge,int toggle,Result* out) {
    *out=Tick(*c,*p,*direct,*assisted,input,dt,charge,toggle!=0);
}
