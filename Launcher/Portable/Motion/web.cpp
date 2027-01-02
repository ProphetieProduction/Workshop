#include "Filter.h"

// Stateless ABI. Each caller owns its response, including when comparing two takes.
extern "C" const float* sample(unsigned features,float fatigue,float ice,int grounded,
    float dt,float priorFatigue,float priorSlip,float rise,float normalUp,int stairs,
    float wall,float verticalSpeed,int armed,float forward,float speed,float breath,float stepBlend,int performing,float bump) {
    using namespace GrokMotion;
    const auto limits=Limits::Resolve(features,fatigue);
    Response state{priorFatigue,priorSlip};
    state.Advance(limits,ice,grounded!=0,dt);
    const auto m=Drive(state.Ice,state.Fatigue,limits.Pace());
    static float out[26];
    out[0]=state.Fatigue; out[1]=state.Ice;
    out[2]=m.Friction; out[3]=m.Braking; out[4]=m.Acceleration;
    out[5]=m.Pace; out[6]=m.Rate; out[7]=limits.Energy();
    out[8]=limits.Traction(ice); out[9]=float(limits.Hands);
    out[10]=float(limits.Lean()); out[11]=float(limits.Tilt());
    out[12]=float(limits.Protect(0)); out[13]=float(limits.Protect(1));
    out[14]=float(grounded && speed>.15f && Step(rise,normalUp,stairs!=0));
    out[15]=WallPressure(wall,wall>=0,performing!=0);
    out[16]=float(CanCatch(limits.Hands,armed!=0,forward,verticalSpeed));
    const float step=Unit(stepBlend)*out[14];
    const auto pose=Pose(state.Fatigue,state.Ice,Unit(speed/1.3f),grounded!=0,
        breath*state.Fatigue,.95f*step,Unit(bump),out[15]);
    out[17]=pose.Lower; out[18]=pose.Upper; out[19]=pose.Neck; out[20]=pose.Head;
    out[21]=StepLift(step); out[22]=StepReach(step);
    out[23]=float(CanStartWallRun(forward,speed,verticalSpeed,out[7],out[8]));
    out[24]=float(WallPower(out[7],out[8])); out[25]=pose.Brace;
    return out;
}
