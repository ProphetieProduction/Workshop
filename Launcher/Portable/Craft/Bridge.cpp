#include "Craft.h"
using namespace GrokCraft;
static_assert(sizeof(Slot)==12 && sizeof(Equipment)==16 && sizeof(Order)==8 && sizeof(Receipt)==8);
#if defined(_WIN32)
#define API_EXPORT extern "C" __declspec(dllexport)
#else
#define API_EXPORT extern "C" __attribute__((visibility("default")))
#endif
API_EXPORT I craft1_recipe(I job,Slot* rows,I n,Effect* e){return Recipe(job,rows,n,*e);}
API_EXPORT void craft1_make(Slot* rows,I n,Equipment* t,Effect e,I preview,Receipt* r){
    *r=Craft(rows,n,*t,e,preview!=0);
}
API_EXPORT void craft1_work(Order* job,I recipe,float work,Slot* rows,I n,Equipment* t,Effect e,Receipt* r){
    *r=Bench(*job,recipe,work,rows,n,*t,e);
}
