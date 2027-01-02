#include "Bridge.h"
#include <assert.h>
int main(void)
{
    GS_Rules rules;
    GS_Listener roster[]={{1,2,1,1},{2,2,1,0}};
    GS_Report msg;
    assert(gs1_Defaults(&rules,sizeof rules)==0);
    assert(gs1_Quote(&rules,5,2,6,4)==6);
    rules.ScarcityMarkup=5;
    assert(gs1_Quote(&rules,5,2,6,4)==9);
    assert(gs1_Spread(roster,2,3,4,5,&msg,1)==1);
    assert(msg.Holder==2 && msg.Source==1 && msg.Month==5);
    return 0;
}
