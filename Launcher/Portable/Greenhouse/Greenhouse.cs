using System.Runtime.InteropServices;

namespace Grok.Farm
{
    public enum Job { Update, ShareStore, ShareKitchen, Prime }
    public enum Status { Done, Unneeded, Missing, Invalid }

    [System.Serializable, StructLayout(LayoutKind.Sequential)]
    public struct Rates
    {
        public int Ordinary, Priority, NurseryBonus, TrustCost;
        public static Rates Defaults { get { Native.farm1_defaults(out var r); return r; } }
    }
    [System.Serializable, StructLayout(LayoutKind.Sequential)]
    public struct Site
    {
        public int Built, Seeds, Water, Power, Housing, PrioritizeCrop, Farms, Nursery;
        public Forecast Preview(Rates rates){
            Native.farm1_preview(ref this,ref rates,out var f);return f;
        }
    }
    [StructLayout(LayoutKind.Sequential)]
    public struct Forecast { public int Growing, Heated, Yield; }

    [System.Serializable, StructLayout(LayoutKind.Sequential)]
    public struct Irrigation
    {
        public int LastDay, WaterDays, WorkshopDays, KitchenDays, Stores, Trust;
        public int Lost, Dry, Warning, HandWatered, Stranded;
        public Status Service(Job job,int day,Rates rates)=>Native.farm1_service(ref this,job,day,ref rates);
        public int Settle(int amount,int arrivalDay)=>Native.farm1_settle(ref this,amount,arrivalDay);
    }
    static class Native
    {
        const string Library="GrokGreenhouse";
        [DllImport(Library,CallingConvention=CallingConvention.Cdecl)]
        internal static extern void farm1_defaults(out Rates r);
        [DllImport(Library,CallingConvention=CallingConvention.Cdecl)]
        internal static extern void farm1_preview(ref Site s,ref Rates r,out Forecast f);
        [DllImport(Library,CallingConvention=CallingConvention.Cdecl)]
        internal static extern Status farm1_service(ref Irrigation c,Job job,int day,ref Rates r);
        [DllImport(Library,CallingConvention=CallingConvention.Cdecl)]
        internal static extern int farm1_settle(ref Irrigation c,int amount,int day);
    }
}
