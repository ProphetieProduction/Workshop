using System.Runtime.InteropServices;

namespace Grok.Objects
{
    public enum Kind : uint { Scenery, Pickup, Exhibit, Panel, Chair, Bunk, Hatch, Station, Repair, Control }
    public enum Verb : uint { None, Inspect, Take, MovePanel, Sit, LieDown, Stand, Seal, Open, Refill, Fix, Activate }
    public enum Reason : uint { Ready, Covered, TooHigh, Locked, Occupied, NeedsTool, Full, NoSupply, Invalid }
    [System.Flags] public enum Flags : uint { Covered=1, Locked=2, Occupied=4, NeedsSeal=8, MissingTool=16, Taken=32, Empty=64, NoSpace=128 }
    public enum Input : uint { Aim, Press, Hold, Release, Confirm, Cancel, Step }

    [System.Serializable, StructLayout(LayoutKind.Sequential)]
    public struct Policy
    {
        public float Reach, Sweep, Lift, RefillReach, RefillBelow, Capacity;
        public static Policy Defaults { get { Native.grok_objects_defaults_v1(out var p); return p; } }
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct Hit
    {
        public uint Object;
        public Kind Type;
        public Flags Flags;
        public float Distance, AboveFeet, Seconds;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct Result
    {
        public uint Target;
        public Verb Prompt;
        public Reason Block;
        public Verb Effect;
        public float Progress, FillTo;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct Cursor
    {
        public uint Target;
        public Verb Action;
        public float Elapsed;
        public uint Inspecting, Resting;

        public Result Tick(Policy policy, Hit direct, Hit assisted, Input input, float dt, float charge, bool toggle=false)
        {
            Native.grok_objects_tick_v1(ref this,ref policy,ref direct,ref assisted,input,dt,charge,toggle?1:0,out var result);
            return result;
        }
    }

    [System.Serializable, StructLayout(LayoutKind.Sequential)]
    public struct Offer
    {
        public uint Action, Block;
        public float Seconds, Reach;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct Decision
    {
        public uint Target, Prompt, Block, Effect;
        public float Progress;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct Gesture
    {
        public uint Target, Action;
        public float Elapsed;

        public Decision Choose(uint id, float distance, Offer[] offers, uint selected,
                               Input input, float dt, bool toggle=false)
        {
            var list=offers??System.Array.Empty<Offer>();
            Native.grok_objects_choose_v1(ref this,id,distance,list,list.Length,
                selected,input,dt,toggle?1:0,out var result);
            return result;
        }
    }

    static class Native
    {
        [DllImport("GrokObjects", CallingConvention=CallingConvention.Cdecl)]
        internal static extern void grok_objects_choose_v1(ref Gesture cursor,uint id,float distance,
            [In] Offer[] offers,int count,uint selected,Input input,float dt,int toggle,out Decision result);
        [DllImport("GrokObjects", CallingConvention=CallingConvention.Cdecl)]
        internal static extern void grok_objects_defaults_v1(out Policy policy);
        [DllImport("GrokObjects", CallingConvention=CallingConvention.Cdecl)]
        internal static extern void grok_objects_tick_v1(ref Cursor cursor,ref Policy policy,ref Hit direct,
            ref Hit assisted,Input input,float dt,float charge,int toggle,out Result result);
    }
}
