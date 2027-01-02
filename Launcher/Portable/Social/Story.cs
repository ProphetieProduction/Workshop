// No engine or JSON library dependency. Text in and out is UTF-8 JSON.
// Unity can read the events array with JsonUtility, or its own JSON parser.
using System;
using System.Text;
using System.Runtime.InteropServices;

namespace Grok.Social
{
    public sealed class Story : IDisposable
    {
        const string Library = "GrokStory";
        const CallingConvention Cdecl = CallingConvention.Cdecl;
        sealed class Session : SafeHandle
        {
            internal Session(IntPtr p) : base(IntPtr.Zero,true) { SetHandle(p); }
            public override bool IsInvalid { get { return handle==IntPtr.Zero; } }
            protected override bool ReleaseHandle() { gss1_close(handle); return true; }
        }
        [DllImport(Library,CallingConvention=Cdecl)] static extern IntPtr gss1_open(byte[] book,int a,byte[] memory,int b);
        [DllImport(Library,CallingConvention=Cdecl)] static extern int gss1_count(Session s);
        [DllImport(Library,CallingConvention=Cdecl)] static extern int gss1_act(Session s,byte[] word,int n,int who,int via,byte[] text,int len);
        [DllImport(Library,CallingConvention=Cdecl)] static extern int gss1_describe(Session s);
        [DllImport(Library,CallingConvention=Cdecl)] static extern int gss1_save(Session s,int who);
        [DllImport(Library,CallingConvention=Cdecl)] static extern int gss1_read(Session s,out IntPtr bytes);
        [DllImport(Library,CallingConvention=Cdecl)] static extern void gss1_close(IntPtr s);

        readonly Session session;
        public int Count { get; private set; }

        public Story(string tableJson,string primaryMemoryJson)
        {
            var table=Encoding.UTF8.GetBytes(tableJson);
            var memory=Encoding.UTF8.GetBytes(primaryMemoryJson);
            session=new Session(gss1_open(table,table.Length,memory,memory.Length));
            if(session.IsInvalid)throw new ArgumentException("Cannot open story");
            Count=gss1_count(session);
            if(Count==0)
            {
                try { throw new ArgumentException(Read()); }
                finally { session.Dispose(); }
            }
        }

        string Read()
        {
            IntPtr data;
            int length=gss1_read(session,out data);
            if(length<0)throw new InvalidOperationException("Native response is too large");
            byte[] bytes=new byte[length];
            Marshal.Copy(data,bytes,0,bytes.Length);
            GC.KeepAlive(session);
            return Encoding.UTF8.GetString(bytes);
        }

        // who is the one-based roster number. For confide use the recipient
        // as who and the speaker as via. The returned JSON contains events
        // even for a wait, with an empty batch when nothing changed.
        public string Act(string verb,int who,int via=0,string text="")
        {
            if(String.IsNullOrEmpty(verb))throw new ArgumentException("Missing verb");
            var word=Encoding.UTF8.GetBytes(verb);
            var payload=Encoding.UTF8.GetBytes(text);
            lock(session)
            {
                if(gss1_act(session,word,word.Length,who,via,payload,payload.Length)==0)
                    throw new ArgumentException(Read());
                return Read();
            }
        }

        public string Describe()
        {
            lock(session)
            {
                if(gss1_describe(session)==0)throw new InvalidOperationException(Read());
                return Read();
            }
        }

        public string Save(int who=1)
        {
            lock(session)
            {
                if(gss1_save(session,who)==0)throw new ArgumentException(Read());
                return Read();
            }
        }

        public void Dispose() { lock(session)session.Dispose(); }
    }
}
