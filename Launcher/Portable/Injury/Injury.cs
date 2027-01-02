using System.Runtime.InteropServices;

namespace Grok.Injury
{
    [System.Serializable, StructLayout(LayoutKind.Sequential)]
    public struct Rules {
        public int Moderate,Severe,Limit;
        public float PaceLoss,CycleCost,ReloadFactor,SkillLoss;
        public static Rules Defaults { get { Native.injury1_defaults(out var r);return r; } }
    }
    [System.Serializable, StructLayout(LayoutKind.Sequential)]
    public struct Round {
        public int Stun,Physical,Out;
        public Report Resolve(Impact pending,Rules rules){
            Native.injury1_resolve(ref this,ref pending,ref rules,out var report);
            return report;
        }
    }
    [StructLayout(LayoutKind.Sequential)]
    public struct Impact { public int Stun,Physical; }
    [StructLayout(LayoutKind.Sequential)]
    public struct Report {
        public int Accepted,Withdraw,Critical,Penalty;
        public float Pace,Cycle;
    }
    [StructLayout(LayoutKind.Sequential)]
    public struct Handling { public float ReloadFactor,SkillLoss; }
    [System.Serializable, StructLayout(LayoutKind.Sequential)]
    public struct Career {
        public int Wrist,Fitted,Credits;
        public bool RecordWrist(bool confirmed)=>Native.injury1_record(ref this,confirmed?1:0)!=0;
        public Handling Modifiers(Rules rules){
            Native.injury1_handling(ref this,ref rules,out var h);
            return h;
        }
        public Status Clinic(Visit visit,bool confirm)=>Native.injury1_clinic(ref this,ref visit,confirm?1:0);
    }
    [StructLayout(LayoutKind.Sequential)]
    public struct Visit { public int Year,FirstYear,Fee,Listed,Available,Committed; }
    public enum Status { Unneeded, Busy, Unavailable, TooEarly, Funds, Quoted, Installed }
    static class Native {
        const string Library="GrokInjury";
        [DllImport(Library,CallingConvention=CallingConvention.Cdecl)]
        internal static extern void injury1_defaults(out Rules r);
        [DllImport(Library,CallingConvention=CallingConvention.Cdecl)]
        internal static extern void injury1_resolve(ref Round state,ref Impact pending,ref Rules rules,out Report result);
        [DllImport(Library,CallingConvention=CallingConvention.Cdecl)]
        internal static extern void injury1_handling(ref Career c,ref Rules r,out Handling h);
        [DllImport(Library,CallingConvention=CallingConvention.Cdecl)]
        internal static extern int injury1_record(ref Career c,int confirmed);
        [DllImport(Library,CallingConvention=CallingConvention.Cdecl)]
        internal static extern Status injury1_clinic(ref Career c,ref Visit v,int confirm);
    }
}
