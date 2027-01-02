using System;
using System.IO;
using System.Text;
using Grok.Social;

class StoryClient
{
    static void Write(string file,string json){File.WriteAllText("managed."+file+".json",json,new UTF8Encoding(false));}
    static void Main()
    {
        string book=File.ReadAllText("quests.json");
        if(File.Exists("opening.social-memory.json"))
        using(var start=new Story(File.ReadAllText("opening.quests.json"),File.ReadAllText("opening.social-memory.json")))
        {
            start.Act("confide",2,1);
            Write("chain",start.Act("admit",2));
        }
        if(File.Exists("tougher.json"))
        using(var harder=new Story(book,File.ReadAllText("tougher.json")))
        {
            harder.Act("travel",2,2);
            Write("refusal",harder.Act("appeal",2));
        }
        using(var session=new Story(book,File.ReadAllText("social-memory.json")))
        {
            if(session.Count!=3)throw new Exception("cast");
            Write("describe",session.Describe());
            var before=session.Save();
            try {session.Act("confide",2,2);throw new Exception("self disclosure accepted");}
            catch(ArgumentException){}
            if(before!=session.Save())throw new Exception("failed action changed state");
            Write("arrive",session.Act("travel",2,2));
            Write("mid",session.Save());
        }
        using(var dock=new Story(book,File.ReadAllText("native.mid.json")))
        {
            Write("cross",dock.Act("appeal",2));
            for(int i=1;i<=dock.Count;i++)Write(i+".memory",dock.Save(i));
            Write("news",dock.Act("incident",3,0,"Le bateau est retrouvé."));
            Write("tell",dock.Act("confide",1,3));
            using(var next=new Story(book,dock.Save()))
            {
                Write("return",next.Act("recall",1,1));
                Write("return.memory",next.Save());
            }
        }
        Console.WriteLine((Type.GetType("Mono.Runtime")==null?"CLR ":"Mono ")+(IntPtr.Size*8)+"-bit resumed the native checkpoint");
    }
}
