using System;
using System.Runtime.InteropServices;

namespace Grok.Social
{
    public enum Goal { Rest, Work, Visit }
    public enum Intent { Admit, Bluff, Persuade }
    public enum Outcome { Thanks, Refused, Believed, Exposed, Vouched, Silence }
    public enum Allocation { Quiet, Protect, Divert }
    public enum BookChange { None, Failed, Recovered }
    public enum Attitude { Stranger, Ally, Hurt, Rival, Estranged, Reconciled }
    public enum Housing { None, Invite, Strain, Split, ReturnKey, MoveOn }
    public enum Activity { Home, ShiftWork, Shopping, Socialising }
    public enum Confidence { Unconfirmed, FirstHand }
    public enum Status { None, Active, Strained, Lost }

    [StructLayout(LayoutKind.Sequential)]
    public struct Rules
    {
        public int RestBase, LowCash, UrgentIncome, NormalIncome, VisitCash, VisitSafety, VisitSolidarity;
        public int AdmitTrust, AdmitRespect, ExposureTrust, ExposureRespect, ExposureNotoriety, BluffTrust, BluffFavour, RumourBarrier, PersuasionBarrier, VouchTrust, VouchFavour;
        public int DiversionBias, MissLimit;
        public int EstrangedAfter, RivalAfter, EstrangedPrice, RivalPrice, ShareInterval, ShareTrust;
        public int RefusalAge, DiscountMonths, Discount;
        public int ReferralBonus, Qualification, CoverMinimum;
        public int InviteInterval, SplitAfter, StrainAfter, StayAfter;
        public int Closing, BreakLength, ShoppingTime, FatigueLimit, ShoppingCash, ScarcityFactor, ScarcityMarkup, DiscountTrust, TrustDiscount, MinimumPrice;
        public int BondScale, ServiceScale;
        public static Rules Defaults {
            get {
                Rules value;
                if (Native.gs1_Defaults(out value, Marshal.SizeOf(typeof(Rules)))!=0)
                    throw new InvalidOperationException("GrokSocial binding mismatch");
                return value;
            }
        }
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct Needs { public int Safety; public int Solidarity; public int Income; }
    [StructLayout(LayoutKind.Sequential)]
    public struct Perception { public int Heard; public int Witness; public int Rumour; public int Trust; public int Respect; public int Fear; }
    [StructLayout(LayoutKind.Sequential)]
    public struct Turn { public Outcome Reply; public int Trust; public int Respect; public int Notoriety; public int Favour; }
    [StructLayout(LayoutKind.Sequential)]
    public struct Option { public int Feasible; public int Safety; public int Solidarity; public int Income; }
    [StructLayout(LayoutKind.Sequential)]
    public struct Books { public int Misses; public int Until; }
    [StructLayout(LayoutKind.Sequential)]
    public struct Account { public int Stock; public int Till; public int Debt; }
    [StructLayout(LayoutKind.Sequential)]
    public struct Terms { public int Capacity; public int Unit; public int Lot; }
    [StructLayout(LayoutKind.Sequential)]
    public struct History { public int Picked; public int Passed; public int Peace; }
    [StructLayout(LayoutKind.Sequential)]
    public struct Cut { public int Principal; public int Since; }
    [StructLayout(LayoutKind.Sequential)]
    public struct Applicant { public int Home; public int Waiting; public int Experience; public int Reference; }
    [StructLayout(LayoutKind.Sequential)]
    public struct Vacancy { public int Site; public int Ally; public int Till; public int Wage; public int Stock; }
    [StructLayout(LayoutKind.Sequential)]
    public struct Contract { public int Worker; public int Site; public int Wage; }
    [StructLayout(LayoutKind.Sequential)]
    public struct Household { public int Since; public int Protected; public int Last; }
    [StructLayout(LayoutKind.Sequential)]
    public struct Shift { public int Start; public int End; }
    [StructLayout(LayoutKind.Sequential)]
    public struct Decision { public Activity What; public int Destination; }
    [StructLayout(LayoutKind.Sequential)]
    public struct Trade { public int Cash; public int Till; public int Stock; }
    [StructLayout(LayoutKind.Sequential)]
    public struct Trip { public int From; public int To; public int Visit; public int Start; public int End; public int Rear; public int Pause; }
    [StructLayout(LayoutKind.Sequential)]
    public struct Listener { public int Person; public int Place; public int Public; public int Knows; }
    [StructLayout(LayoutKind.Sequential)]
    public struct Report { public int Holder; public int Subject; public int Source; public int Event; public int Month; public Confidence Confidence; }
    [StructLayout(LayoutKind.Sequential)]
    public struct Contact { public Status Status; public int Bond; public int Seen; public int Owed; }

    // One element of social-memory/1.memories, owned by the receiving NPC.
    // Extra details remain in the host's existing localExtensions.
    [Serializable]
    public sealed class MemoryEntry
    {
        public string id, summary, source, heardFromId;
        public int year;
        public double certainty;
    }

    [Serializable,StructLayout(LayoutKind.Sequential)]
    public struct Senses {
        public float Cone,TargetMargin,NearRange,ListeningRange,OneScreen,ManyScreens,ContactRange;
        public static Senses Defaults { get { Native.gs1_Senses(out var rules);return rules; } }
    }
    [StructLayout(LayoutKind.Sequential)]
    public struct Stimulus {
        public int Eligible,Concealed,InShell,Screens,Attentive,Touching;
        public float Distance,FirstHit,Facing,Energy,Vertical;
        public Reading Perceive(Senses rules){
            Native.gs1_Perceive(ref this,ref rules,out var reading);
            return reading;
        }
    }
    [StructLayout(LayoutKind.Sequential)]
    public struct Reading {
        public int Valid,Seen;
        public float Air,Contact,Cutoff;
        public Report Witness(int who,int month,int actor,int sightEvent,int sound,int soundEvent,float floor){
            Native.gs1_Witness(ref this,who,month,actor,sightEvent,sound,soundEvent,floor,out var entry);
            return entry;
        }
    }
    public enum PayAction { Ask, Accept, Reduce, Decline, Sign, Request, Collect }
    public enum PayResult { Blocked, Refused, Quoted, Declined, Requested, Advanced, Signed, Delivered }
    [Serializable,StructLayout(LayoutKind.Sequential)]
    public struct PayTerms {
        public int Small,Medium,Full,Reduced;
        public static PayTerms Defaults { get { Native.gs1_PayTerms(out var t);return t; } }
    }
    [Serializable,StructLayout(LayoutKind.Sequential)]
    public struct Balance {
        public int Cash,Counterparty;
        public bool Settle(int delta)=>Native.gs1_Settle(ref this,delta)!=0;
    }
    [StructLayout(LayoutKind.Sequential)]
    public struct PayContext {
        public int Month,Verified,CanClaim,Ended,CanCall,BoundaryCrossed,ReturnedItem,WalkedTogether;
    }
    [Serializable,StructLayout(LayoutKind.Sequential)]
    public struct Envelope {
        public int Wage,Quote,QuotedMonth,Declined,Advance,RequestedMonth,Paid,Reduced;
        public PayResult Payroll(ref Balance b,PayContext c,PayAction action,PayTerms terms)
            =>Native.gs1_Payroll(ref this,ref b,ref c,action,ref terms);
    }
    public sealed class World
    {
        public Rules Policy;
        public World():this(Rules.Defaults) {}
        public World(Rules policy) { Policy=policy; }

        public MemoryEntry ToMemory(Report report, int owner, string memoryId, int year,
            string summary, double certainty, Func<int,string> resolveId)
        {
            if (!Valid(report) || owner!=report.Holder || string.IsNullOrEmpty(memoryId) || summary==null)
                throw new ArgumentException("Invalid report or owner");
            if (year<2030 || year>2060 || !(certainty>=0 && certainty<=1))
                throw new ArgumentOutOfRangeException("year or certainty");
            bool direct=report.Confidence==Confidence.FirstHand;
            if (!direct && report.Confidence!=Confidence.Unconfirmed)
                throw new ArgumentException("Unknown confidence");
            string speaker=direct ? null : resolveId(report.Source);
            if (!direct && string.IsNullOrEmpty(speaker))
                throw new ArgumentException("Unknown speaker");
            return new MemoryEntry { id=memoryId, year=year, summary=summary,
                source=direct ? "direct_witness" : "rumor", heardFromId=speaker, certainty=certainty };
        }

        public int Value(Needs n, Needs effects)
        {
            return Native.gs1_Value(ref n, ref effects);
        }

        public int Choose(Needs n, Option[] options)
        {
            if (options==null) throw new ArgumentNullException(nameof(options));
            int status=Native.gs1_Choose(ref n, options, options.Length);
            if (status<0) throw new InvalidOperationException("Invalid Choose request or native allocation failure");
            return status;
        }

        public Goal PlanMonth(Needs n, int cash, int fatigue, int missed)
        {
            return (Goal)Native.gs1_PlanMonth(ref Policy, ref n, cash, fatigue, missed);
        }

        public Turn Decide(Intent intent, Needs n, Perception p)
        {
            Turn output;
            int status=Native.gs1_Decide(ref Policy, (int)intent, ref n, ref p, out output);
            if (status<0) throw new InvalidOperationException("Invalid Decide request or native allocation failure");
            return output;
        }

        public Allocation ChooseStock(int stock, int reserve, int need, int loyalty, int trust, int favours, int pressure)
        {
            return (Allocation)Native.gs1_ChooseStock(ref Policy, stock, reserve, need, loyalty, trust, favours, pressure);
        }

        public BookChange Close(ref Books b, int month, bool shortage, int term)
        {
            return (BookChange)Native.gs1_Close(ref Policy, ref b, month, shortage ? 1 : 0, term);
        }

        public bool Cover(ref Account buyer, int wage)
        {
            return Native.gs1_Cover(ref buyer, wage)!=0;
        }

        public int Receive(ref Account buyer, Terms offer, ref Account supplier, int limit)
        {
            return Native.gs1_Receive(ref buyer, ref offer, ref supplier, limit);
        }

        public int Pay(ref Account buyer, ref Account supplier)
        {
            return Native.gs1_Pay(ref buyer, ref supplier);
        }

        public Attitude AttitudeAt(History h, int now)
        {
            return (Attitude)Native.gs1_AttitudeAt(ref Policy, ref h, now);
        }

        public bool Refuses(History h, int now)
        {
            return Native.gs1_Refuses(ref Policy, ref h, now)!=0;
        }

        public int Repair(History h, int now)
        {
            return Native.gs1_Repair(ref Policy, ref h, now);
        }

        public bool Shares(History h, int now, int previous, int trust)
        {
            return Native.gs1_Shares(ref Policy, ref h, now, previous, trust)!=0;
        }

        public bool CanHire(bool open, bool together, int available, int invoice, int wage, int prior, int now)
        {
            return Native.gs1_CanHire(open ? 1 : 0, together ? 1 : 0, available, invoice, wage, prior, now)!=0;
        }

        public int Age(Cut cut, int now)
        {
            return Native.gs1_Age(ref cut, now);
        }

        public bool Refused(Cut cut, int now)
        {
            return Native.gs1_Refused(ref Policy, ref cut, now)!=0;
        }

        public bool Collect(ref Cut cut, ref int wallet, ref int till)
        {
            return Native.gs1_Collect(ref cut, ref wallet, ref till)!=0;
        }

        public int Rate(int month, int reopened, int price, bool used)
        {
            return Native.gs1_Rate(ref Policy, month, reopened, price, used ? 1 : 0);
        }

        public bool Sponsor(int searching, int funded, int cost, int cash)
        {
            return Native.gs1_Sponsor(searching, funded, cost, cash)!=0;
        }

        public bool TakeOver(int outsideJobs, int shifts, bool local)
        {
            return Native.gs1_TakeOver(ref Policy, outsideJobs, shifts, local ? 1 : 0)!=0;
        }

        public Housing Review(Household home, int now, bool need, bool canHost, bool close, bool parted)
        {
            return (Housing)Native.gs1_Review(ref Policy, ref home, now, need ? 1 : 0, canHost ? 1 : 0, close ? 1 : 0, parted ? 1 : 0);
        }

        public bool CanStay(Household home, int now, bool spare)
        {
            return Native.gs1_CanStay(ref Policy, ref home, now, spare ? 1 : 0)!=0;
        }

        public bool Contains(Shift hours, int minute)
        {
            return Native.gs1_Contains(ref hours, minute)!=0;
        }

        public Decision At(Shift hours, int minute, Goal goal, int money, int fatigue, bool clerk, bool isPrivate, int phase)
        {
            Decision output;
            int status=Native.gs1_At(ref Policy, ref hours, minute, (int)goal, money, fatigue, clerk ? 1 : 0, isPrivate ? 1 : 0, phase, out output);
            if (status<0) throw new InvalidOperationException("Invalid At request or native allocation failure");
            return output;
        }

        public bool Buy(ref Trade trade, int price, Shift hours, int minute, int duration)
        {
            return Native.gs1_Buy(ref trade, price, ref hours, minute, duration)!=0;
        }

        public int Quote(int price, int stock, int capacity, int trust)
        {
            return Native.gs1_Quote(ref Policy, price, stock, capacity, trust);
        }

        public Trip Round(int time, int origin, int stop, int back, int start, int arrive, int leave, int until, bool rear, int pause)
        {
            Trip output;
            int status=Native.gs1_Round(time, origin, stop, back, start, arrive, leave, until, rear ? 1 : 0, pause, out output);
            if (status<0) throw new InvalidOperationException("Invalid Round request or native allocation failure");
            return output;
        }

        public bool Moving(Trip trip)
        {
            return Native.gs1_Moving(ref trip)!=0;
        }

        public bool CanPass(bool samePlace, bool hidden, bool known, int age, int lifetime)
        {
            return Native.gs1_CanPass(samePlace ? 1 : 0, hidden ? 1 : 0, known ? 1 : 0, age, lifetime)!=0;
        }

        public void Adjust(ref Contact link, int when, int delta, int service)
        {
            Native.gs1_Adjust(ref Policy, ref link, when, delta, service);
        }

        public bool Valid(Report item)
        {
            return Native.gs1_Valid(ref item)!=0;
        }

        public bool Matches(Report item, int who, int about, int through)
        {
            return Native.gs1_Matches(ref item, who, about, through)!=0;
        }

        public bool NewTo(Report item, Report[] previous)
        {
            if (previous==null) throw new ArgumentNullException(nameof(previous));
            int status=Native.gs1_NewTo(ref item, previous, previous.Length);
            if (status<0) throw new InvalidOperationException("Invalid NewTo request or native allocation failure");
            return status!=0;
        }

        public Report[] Spread(Listener[] people, int subject, int eventId, int month)
        {
            if (people==null) throw new ArgumentNullException(nameof(people));
            var output=new Report[people.Length];
            int status=Native.gs1_Spread(people, people.Length, subject, eventId, month, output, output.Length);
            if (status<0) throw new InvalidOperationException("Invalid Spread request or native allocation failure");
            Array.Resize(ref output, status);
            return output;
        }

        public Contract[] Match(Applicant[] pool, Vacancy[] jobs)
        {
            if (pool==null) throw new ArgumentNullException(nameof(pool));
            if (jobs==null) throw new ArgumentNullException(nameof(jobs));
            var output=new Contract[Math.Min(pool.Length,jobs.Length)];
            int status=Native.gs1_Match(ref Policy, pool, pool.Length, jobs, jobs.Length, output, output.Length);
            if (status<0) throw new InvalidOperationException("Invalid Match request or native allocation failure");
            Array.Resize(ref output, status);
            return output;
        }
    }

    internal static class Native
    {
#if UNITY_IOS && !UNITY_EDITOR
        private const string Library="__Internal";
#else
        private const string Library="GrokSocial";
#endif
        [DllImport(Library, CallingConvention=CallingConvention.Cdecl)]
        internal static extern int gs1_Defaults(out Rules value, int bytes);
        [DllImport(Library, CallingConvention=CallingConvention.Cdecl)]
        internal static extern int gs1_Value(ref Needs n, ref Needs effects);
        [DllImport(Library, CallingConvention=CallingConvention.Cdecl)]
        internal static extern int gs1_Choose(ref Needs n, [In] Option[] options, int count);
        [DllImport(Library, CallingConvention=CallingConvention.Cdecl)]
        internal static extern int gs1_PlanMonth(ref Rules policy, ref Needs n, int cash, int fatigue, int missed);
        [DllImport(Library, CallingConvention=CallingConvention.Cdecl)]
        internal static extern int gs1_Decide(ref Rules policy, int intent, ref Needs n, ref Perception p, out Turn output);
        [DllImport(Library, CallingConvention=CallingConvention.Cdecl)]
        internal static extern int gs1_ChooseStock(ref Rules policy, int stock, int reserve, int need, int loyalty, int trust, int favours, int pressure);
        [DllImport(Library, CallingConvention=CallingConvention.Cdecl)]
        internal static extern int gs1_Close(ref Rules policy, ref Books b, int month, int shortage, int term);
        [DllImport(Library, CallingConvention=CallingConvention.Cdecl)]
        internal static extern int gs1_Cover(ref Account buyer, int wage);
        [DllImport(Library, CallingConvention=CallingConvention.Cdecl)]
        internal static extern int gs1_Receive(ref Account buyer, ref Terms offer, ref Account supplier, int limit);
        [DllImport(Library, CallingConvention=CallingConvention.Cdecl)]
        internal static extern int gs1_Pay(ref Account buyer, ref Account supplier);
        [DllImport(Library, CallingConvention=CallingConvention.Cdecl)]
        internal static extern int gs1_AttitudeAt(ref Rules policy, ref History h, int now);
        [DllImport(Library, CallingConvention=CallingConvention.Cdecl)]
        internal static extern int gs1_Refuses(ref Rules policy, ref History h, int now);
        [DllImport(Library, CallingConvention=CallingConvention.Cdecl)]
        internal static extern int gs1_Repair(ref Rules policy, ref History h, int now);
        [DllImport(Library, CallingConvention=CallingConvention.Cdecl)]
        internal static extern int gs1_Shares(ref Rules policy, ref History h, int now, int previous, int trust);
        [DllImport(Library, CallingConvention=CallingConvention.Cdecl)]
        internal static extern int gs1_CanHire(int open, int together, int available, int invoice, int wage, int prior, int now);
        [DllImport(Library, CallingConvention=CallingConvention.Cdecl)]
        internal static extern int gs1_Age(ref Cut cut, int now);
        [DllImport(Library, CallingConvention=CallingConvention.Cdecl)]
        internal static extern int gs1_Refused(ref Rules policy, ref Cut cut, int now);
        [DllImport(Library, CallingConvention=CallingConvention.Cdecl)]
        internal static extern int gs1_Collect(ref Cut cut, ref int wallet, ref int till);
        [DllImport(Library, CallingConvention=CallingConvention.Cdecl)]
        internal static extern int gs1_Rate(ref Rules policy, int month, int reopened, int price, int used);
        [DllImport(Library, CallingConvention=CallingConvention.Cdecl)]
        internal static extern int gs1_Sponsor(int searching, int funded, int cost, int cash);
        [DllImport(Library, CallingConvention=CallingConvention.Cdecl)]
        internal static extern int gs1_TakeOver(ref Rules policy, int outsideJobs, int shifts, int local);
        [DllImport(Library, CallingConvention=CallingConvention.Cdecl)]
        internal static extern int gs1_Review(ref Rules policy, ref Household home, int now, int need, int canHost, int close, int parted);
        [DllImport(Library, CallingConvention=CallingConvention.Cdecl)]
        internal static extern int gs1_CanStay(ref Rules policy, ref Household home, int now, int spare);
        [DllImport(Library, CallingConvention=CallingConvention.Cdecl)]
        internal static extern int gs1_Contains(ref Shift hours, int minute);
        [DllImport(Library, CallingConvention=CallingConvention.Cdecl)]
        internal static extern int gs1_At(ref Rules policy, ref Shift hours, int minute, int goal, int money, int fatigue, int clerk, int isPrivate, int phase, out Decision output);
        [DllImport(Library, CallingConvention=CallingConvention.Cdecl)]
        internal static extern int gs1_Buy(ref Trade trade, int price, ref Shift hours, int minute, int duration);
        [DllImport(Library, CallingConvention=CallingConvention.Cdecl)]
        internal static extern int gs1_Quote(ref Rules policy, int price, int stock, int capacity, int trust);
        [DllImport(Library, CallingConvention=CallingConvention.Cdecl)]
        internal static extern int gs1_Round(int time, int origin, int stop, int back, int start, int arrive, int leave, int until, int rear, int pause, out Trip output);
        [DllImport(Library, CallingConvention=CallingConvention.Cdecl)]
        internal static extern int gs1_Moving(ref Trip trip);
        [DllImport(Library, CallingConvention=CallingConvention.Cdecl)]
        internal static extern int gs1_CanPass(int samePlace, int hidden, int known, int age, int lifetime);
        [DllImport(Library, CallingConvention=CallingConvention.Cdecl)]
        internal static extern int gs1_Adjust(ref Rules policy, ref Contact link, int when, int delta, int service);
        [DllImport(Library, CallingConvention=CallingConvention.Cdecl)]
        internal static extern int gs1_Valid(ref Report item);
        [DllImport(Library,CallingConvention=CallingConvention.Cdecl)]
        internal static extern void gs1_Senses(out Senses rules);
        [DllImport(Library,CallingConvention=CallingConvention.Cdecl)]
        internal static extern void gs1_PayTerms(out PayTerms terms);
        [DllImport(Library,CallingConvention=CallingConvention.Cdecl)]
        internal static extern PayResult gs1_Payroll(ref Envelope e,ref Balance b,ref PayContext c,PayAction action,ref PayTerms terms);
        [DllImport(Library,CallingConvention=CallingConvention.Cdecl)]
        internal static extern int gs1_Settle(ref Balance b,int delta);
        [DllImport(Library,CallingConvention=CallingConvention.Cdecl)]
        internal static extern void gs1_Perceive(ref Stimulus s,ref Senses rules,out Reading result);
        [DllImport(Library,CallingConvention=CallingConvention.Cdecl)]
        internal static extern void gs1_Witness(ref Reading r,int who,int month,int actor,int sightEvent,int sound,int soundEvent,float floor,out Report result);
        [DllImport(Library, CallingConvention=CallingConvention.Cdecl)]
        internal static extern int gs1_Matches(ref Report item, int who, int about, int through);
        [DllImport(Library, CallingConvention=CallingConvention.Cdecl)]
        internal static extern int gs1_NewTo(ref Report item, [In] Report[] previous, int count);
        [DllImport(Library, CallingConvention=CallingConvention.Cdecl)]
        internal static extern int gs1_Spread([In] Listener[] people, int count, int subject, int eventId, int month, [Out] Report[] output, int capacity);
        [DllImport(Library, CallingConvention=CallingConvention.Cdecl)]
        internal static extern int gs1_Match(ref Rules policy, [In] Applicant[] pool, int count, [In] Vacancy[] jobs, int jobCount, [Out] Contract[] output, int capacity);
    }
}
