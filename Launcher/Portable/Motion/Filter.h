#pragma once
// Public, allocation-free rules. Distances in metres, speed in m/s, time in seconds.
// An adapter measures the scene and applies the result. No skeleton or engine types.
namespace GrokMotion {
template<class T> constexpr T Smaller(T a,T b){return a<b?a:b;}
template<class T> constexpr T Larger(T a,T b){return a>b?a:b;}
constexpr float Unit(float v){return v>=0.f?Smaller(v,1.f):0.f;}

// Stable feature bits from Perfect Motion recordings. Side 0 is left, side 1 right.
enum EFeature : unsigned
{
    SlingLeft=1, SlingRight=2, Linked=4, SoftSole=8, Tread=16,
    HurtLeft=32, HurtRight=64, Guarded=128, Pack=256
};
enum class EFit : unsigned char { None, Support, Link, Sole, Load };
struct FInfluence
{
    unsigned Id;
    EFit Fit;
    unsigned char Sides;
    float Load=0, Slip=0, Pain=0, Vigilance=0;
    double Limit=0; // link length as a fraction of arm span (one arm)
};
constexpr FInfluence Effects[]={
    {SlingLeft, EFit::Support,1}, {SlingRight, EFit::Support,2},
    {Linked, EFit::Link,3,0,0,0,0,.32},
    {SoftSole, EFit::Sole,3,0,.36f}, {Tread, EFit::Sole,3,0,-.55f},
    {HurtLeft, EFit::None,1,0,0,.85f}, {HurtRight, EFit::None,2,0,0,.85f},
    {Guarded, EFit::None,3,0,0,0,1}, {Pack, EFit::Load,3,.85f}
};

struct Limits {
    int Hands=3, Supported=0;
    double Link=0;
    float Pain[2]={}, Load=0, Sole=0, Vigilance=0, Exhaustion=0;
    void Add(const FInfluence& E) {
        // A denial wins over any request, regardless of provider order.
        if(E.Fit==EFit::Support) Supported|=E.Sides;
        if(E.Fit==EFit::Link) Link=Link>0?Smaller(Link,E.Limit):E.Limit;
        Load=Smaller(1.f,Load+E.Load);
        Sole+=E.Slip;
        Vigilance=Larger(Vigilance,E.Vigilance);
        for(int S=0;S<2;++S)
            if(E.Sides&(1<<S))
            {
                Pain[S]=Larger(Pain[S],E.Pain);
                if(E.Fit==EFit::Support || E.Fit==EFit::Link || Pain[S]>=.8f)
                    Hands&=~(1<<S);
            }
    }
    static Limits Resolve(unsigned features,float fatigue) {
        Limits out;
        out.Exhaustion=Unit(fatigue);
        for(const auto& e:Effects) if(features&e.Id) out.Add(e);
        return out;
    }
    bool CanUse(int side) const {return (side==0||side==1) && (Hands&(1<<side));}
    float Slip(float surface) const {
        const float s=Unit(surface);
        return Unit(s*(1+Smaller(Sole,0.f))+Larger(Sole,0.f)*(1-s));
    }
    float Energy() const {return Unit(1.f-Exhaustion-.42f*Load);}
    float Pace() const {return 1.f-.23f*Load-.09f*Vigilance-.055f*(Pain[0]+Pain[1]);}
    float Traction(float surface) const {return 1.f-.78f*Slip(surface);}
    double Lean() const {return .15*Load*(1.+.45*Exhaustion)+.08*Vigilance;}
    double Tilt() const {return .045*(Pain[0]-Pain[1]);}
    double Protect(int side) const {return Supported&(1<<side)?0.:Larger(.72*Pain[side],.29*Vigilance);}
};

struct Movement {
    float Friction,Braking,Acceleration,Pace,Rate;
};
inline Movement Drive(float slip,float fatigue,float factor) {
    const float s=Unit(slip),f=Unit(fatigue);
    return {1.f+(.055f-1.f)*s,1.f+(.075f-1.f)*s,(1-.82f*s)*(1-.24f*f),
            (1-.21f*f)*(1-.18f*s)*factor,(1.f-.10f*f+.16f*s)*factor};
}
inline float Approach(float now,float target,float dt,float speed) {
    const float delta=target-now;
    return delta*delta<1.e-8f?target:now+delta*Unit(dt*speed);
}
struct Response {
    float Fatigue=0,Ice=0;
    void Advance(const Limits& limits,float surface,bool grounded,float dt) {
        Fatigue=Approach(Fatigue,1.f-limits.Energy(),dt,5.f);
        if(grounded) Ice=Approach(Ice,limits.Slip(surface),dt,7.f);
    }
};

// Rise is relative to the support plane. A continuous slope is never a step.
inline bool Step(float rise,float normalUp,bool stairs) {
    return !stairs && normalUp>.985f && rise>.04f && rise<.32f;
}
inline bool Staircase(float span,float deviation) {
    return (span>.23f && span<.65f) || (span>.05f && span<.23f && deviation>.04f);
}
inline float WallPressure(float distance,bool facing,bool performing) {
    if(!facing || performing || distance<0) return 0;
    const float t=Unit((.87f-distance)/.38f);
    return t*t*(3-2*t);
}
inline bool CanCatch(int hands,bool armed,float forward,float verticalSpeed) {
    return hands==3 && armed && forward>=.5f && verticalSpeed<=.9f && verticalSpeed>=-1.4f;
}
inline bool CanStartWallRun(float forward,float speed,float vertical,float energy,float grip) {
    return forward>=.5f && speed>=2.45f && vertical>=-1.95f && energy>=.12f && grip>=.4f;
}
inline double WallPower(double energy,double grip){return (.52+.48*energy)*grip;}

// Joint angles in degrees. The caller supplies the breathing phase and sensor weights.
struct Posture {
    float Brace,Lower,Upper,Neck,Head;
};
inline Posture Pose(float fatigue,float slip,float motion,bool ground,
                    float breath,float step,float bump,float wall) {
    const float brace=slip*(ground?.50f+.5f*motion:.18f);
    return {brace,fatigue*8+brace*5+step*11+bump*12+wall*5,
        fatigue*8+breath*1.7f+step*6+bump*14,
        fatigue*5+breath*2+bump*19-brace*3-wall*6,-fatigue*3+bump*9};
}
inline float StepLift(float blend) {return .21f*blend;}
inline float StepReach(float blend) {return .13f*blend;}
}
