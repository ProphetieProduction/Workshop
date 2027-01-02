using System.Runtime.InteropServices;
namespace Grok.Craft
{
    public enum Result { Complete, Working, Missing, Away, AlreadyDone, Invalid, Idle }
    public enum Effect { None, Refit, Upgrade }
    public enum Stock { Stores, Blanks, Ice, Membranes, Filters, Coolant, Meals, AirCases, MealCases, Count }
    [System.Serializable, StructLayout(LayoutKind.Sequential)]
    public struct Slot { public int Available, Consume, Produce; }
    [System.Serializable, StructLayout(LayoutKind.Sequential)]
    public struct Equipment { public int Away, LongFilter, Upgraded; public float Wear; }
    [System.Serializable, StructLayout(LayoutKind.Sequential)]
    public struct Order { public int Job; public float Progress; }
    [StructLayout(LayoutKind.Sequential)]
    public struct Receipt { public Result Status; public int MissingSlot; }

    public static class Bench
    {
        const string Library="GrokCraft";
        [DllImport(Library,CallingConvention=CallingConvention.Cdecl)]
        static extern int craft1_recipe(int job,[In,Out] Slot[] rows,int n,out Effect effect);
        [DllImport(Library,CallingConvention=CallingConvention.Cdecl)]
        static extern void craft1_make([In,Out] Slot[] rows,int n,ref Equipment t,Effect e,int preview,out Receipt r);
        [DllImport(Library,CallingConvention=CallingConvention.Cdecl)]
        static extern void craft1_work(ref Order order,int recipe,float work,[In,Out] Slot[] rows,int n,ref Equipment t,Effect e,out Receipt r);

        public static Effect Recipe(int id,Slot[] rows){
            if(craft1_recipe(id,rows,rows.Length,out var effect)==0)throw new System.ArgumentException("Invalid job or stock layout");
            return effect;
        }
        public static Receipt Make(Slot[] rows,ref Equipment target,Effect effect,bool preview=false){
            craft1_make(rows,rows.Length,ref target,effect,preview?1:0,out var r);
            return r;
        }
        public static Receipt Work(ref Order order,int recipe,float work,Slot[] rows,ref Equipment target,Effect effect){
            craft1_work(ref order,recipe,work,rows,rows.Length,ref target,effect,out var r);
            return r;
        }
    }
}
