using System;
using System.IO;
using System.Collections.Generic;
using System.Globalization;
using Newtonsoft.Json.Linq;
using Newtonsoft.Json;

// Adapted from Station Invaders / GlueLab / PortableQuests.cs.
namespace Grok.Logic
{
    // grok.logic.quests/2. Parse once. The host supplies facts and silent
    // effects, never an instruction to pause play, navigation or the clock.
    public sealed class PortableQuests
    {
        [Serializable] public sealed class Record
        {
            public string id,step,outcome,last,actor;
            public int cycle;
            public string[] roles,actors;
        }
        [Serializable] public sealed class Save
        {
            public long tick;
            public int revision;
            public string[] anchors,requests;
            public Record[] records;
        }
        public readonly struct Fact
        {
            readonly string text;
            Fact(string s){text=s;}
            public static implicit operator Fact(int n)=>new Fact(n.ToString(CultureInfo.InvariantCulture));
            public static implicit operator Fact(string s)=>new Fact(s);
            static bool Number(string s,out long n)
            {
                n=0;
                if(string.IsNullOrEmpty(s))return false;
                for(int i=s[0]=='-'?1:0;i<s.Length;i++)if(s[i]<'0'||s[i]>'9')return false;
                return long.TryParse(s,NumberStyles.AllowLeadingSign,CultureInfo.InvariantCulture,out n);
            }
            public bool Test(string op,string value)
            {
                if(text==null)return false;
                if(op=="eq"||op=="ne")return (text==value)==(op=="eq");
                if(!Number(value,out long b)||!Number(text,out long a))return false;
                return op=="lt"?a<b:op=="lte"?a<=b:op=="gt"?a>b:op=="gte" && a>=b;
            }
        }
        public sealed class Proposal
        {
            public Record after;
            public JObject edge;
            public string path;
            public bool continuation;
            public JToken Expand(JToken field)
            {
                var result=field.DeepClone();
                void Visit(JToken t){
                    if(t is JValue v && t.Type==JTokenType.String){
                        string s=(string)t;
                        for(int i=0;i<after.roles.Length;i++)s=s.Replace("$"+after.roles[i]+"$",after.actors[i]);
                        v.Value=s.Replace("$actor",after.actor);
                    }else foreach(var child in t.Children())Visit(child);
                }
                Visit(result);return result;
            }
        }
        public sealed class Host
        {
            public IEnumerable<string> actors=Array.Empty<string>();
            public Func<string,string,Fact> read=(key,id)=>default;
            public Func<JObject,string,bool> allowed=(edge,id)=>edge["conditions"]==null;
            public Func<JObject,JObject,bool> exclusive=(edge,quest)=>edge["scene"]!=null||
                (edge["next"]!=null&&(bool?)quest["steps"]?[(string)edge["next"]]?["block"]==true);
        }
        public int Revision {get;private set;}
        long tick;
        readonly Dictionary<string,string> seen=new Dictionary<string,string>();
        readonly Dictionary<string,Record> memory=new Dictionary<string,Record>();
        static Record Copy(Record r)=>new Record{id=r.id,step=r.step,outcome=r.outcome,cycle=r.cycle,actor=r.actor,last=r.last,
            roles=(string[])r.roles?.Clone(),actors=(string[])r.actors?.Clone()};
        public string Outcome(string id)=>memory.TryGetValue(id,out var r)?r.outcome:null;
        public string Step(string id)=>memory.TryGetValue(id,out var r)?r.step:null;
        public Save Snapshot()
        {
            var records=new Record[memory.Count];int i=0;
            foreach(var r in memory.Values)records[i++]=Copy(r);
            var save=new Save{records=records,tick=tick,revision=Revision,anchors=new string[seen.Count],requests=new string[seen.Count]};
            i=0;foreach(var entry in seen){save.anchors[i]=entry.Key;save.requests[i++]=entry.Value;}
            return save;
        }
        public void Restore(Save save)
        {
            var loaded=new Dictionary<string,Record>();
            var stamps=new Dictionary<string,string>();
            if(save?.anchors!=null)for(int i=0;i<save.anchors.Length;i++)stamps.Add(save.anchors[i],save.requests[i]);
            foreach(var r in save?.records??Array.Empty<Record>()){
                if(!book.ContainsKey(r.id)||(!string.IsNullOrEmpty(r.step)&&!book[r.id].steps.ContainsKey(r.step))||
                   (r.roles?.Length??0)!=(r.actors?.Length??0))throw new InvalidDataException(r.id);
                loaded.Add(r.id,Copy(r));
            }
            memory.Clear();seen.Clear();
            foreach(var pair in loaded)memory.Add(pair.Key,pair.Value);
            foreach(var pair in stamps)seen.Add(pair.Key,pair.Value);
            tick=save?.tick??0;Revision=save?.revision??0;
        }
        delegate bool Check(string actor);
        sealed class Role
        {
            public string name;
            public Check eligible;
            public readonly Dictionary<string,int> weights=new Dictionary<string,int>();
            public readonly List<(double rank,string id)> choices=new List<(double,string)>();
        }
        sealed class Edge
        {
            public string anchor,next,outcome;
            public Check when;
            public JObject data,owner;
        }
        sealed class Quest
        {
            public string id,group;
            public int priority,weight,cooldown,index;
            public bool repeat;
            public Edge start;
            public readonly Dictionary<string,List<Edge>> steps=new Dictionary<string,List<Edge>>();
            public readonly List<Role> roles=new List<Role>();
        }
        readonly Dictionary<string,Quest> book=new Dictionary<string,Quest>();
        readonly SortedDictionary<string,string> cast=new SortedDictionary<string,string>(StringComparer.Ordinal);
        string Bind(string key)
        {
            if(key==null || key.IndexOf('$')<0)return key;
            foreach(var pair in cast)key=key.Replace("$"+pair.Key+"$",pair.Value);
            return key;
        }
        Check Predicate(JToken p,bool role=false)
        {
            if(p==null)return actor=>true;
            foreach(var join in new[]{"all","any","not"})
            {
                if(!(p[join] is JArray list))continue;
                var checks=new List<Check>();
                foreach(var child in list)checks.Add(Predicate(child,role));
                if(checks.Count==0 || join=="not" && checks.Count!=1)throw new InvalidDataException(join);
                if(join=="not")return actor=>!checks[0](actor);
                bool all=join=="all";
                return actor=>{
                    foreach(var test in checks)if(test(actor)!=all)return !all;
                    return all;
                };
            }
            string key=(string)p["fact"],op=(string)p["op"],value=(string)p["value"];
            if(key==null || value==null || op==null)throw new InvalidDataException("Unknown predicate");
            return actor=>host.read(role?key:Bind(key),actor).Test(op,value=="$actor"?actor:value);
        }

        public PortableQuests(string json,Action<JObject> validate=null)
        {
            JObject root;
            using(var reader=new JsonTextReader(new StringReader(json)){DateParseHandling=DateParseHandling.None}){
                root=JObject.Load(reader,new JsonLoadSettings{DuplicatePropertyNameHandling=DuplicatePropertyNameHandling.Error});
                if(reader.Read())throw new InvalidDataException("Trailing data");
            }
            if((string)root["schema"]!="grok.logic.quests/2" || !(root["quests"] is JArray rows) || rows.Count==0)
                throw new InvalidDataException("Expected grok.logic.quests/2");
            foreach(var item in rows)
            {
                var q=new Quest{id=(string)item["id"],priority=(int)item["priority"],weight=(int?)item["weight"]??1,
                    group=(string)item["group"],cooldown=(int?)item["cooldown"]??0,repeat=(string)item["repeat"]=="cycle"};
                q.index=book.Count;
                if(q.weight<1 || q.cooldown<0)throw new InvalidDataException(q.id);
                book.Add(q.id,q);
                if(item["role"]!=null)q.roles.Add(new Role{name="actor",eligible=Predicate(item["role"],true)});
                if(item["roles"] is JArray roles)foreach(var role in roles)
                {
                    var r=new Role{name=(string)role["name"],eligible=Predicate(role["when"],true)};
                    if(q.roles.Exists(other=>other.name==r.name))throw new InvalidDataException(r.name);
                    if(role["weights"] is JObject weights)
                        foreach(var pair in weights){
                            var w=(int)pair.Value;
                            if(w<0)throw new InvalidDataException("Negative role weight");
                            r.weights.Add(pair.Key,w);
                        }
                    q.roles.Add(r);
                }
                var steps=item["steps"] as JObject;
                Edge Read(JToken e)
                {
                    var edge=new Edge{anchor=(string)e["anchor"],next=(string)e["next"],outcome=(string)e["outcome"]};
                    if(string.IsNullOrEmpty(edge.anchor) || (edge.next==null)==(edge.outcome==null) ||
                       edge.next!=null && steps?[edge.next]==null)
                        throw new InvalidDataException("Invalid edge "+q.id);
                    edge.data=(JObject)e;edge.owner=(JObject)item;
                    edge.when=Predicate(e["when"]);
                    if(e["actions"] is JArray actions)foreach(JObject action in actions)validate?.Invoke(action);
                    return edge;
                }
                q.start=Read(item["start"]);
                if(steps!=null)foreach(var pair in steps)
                {
                    var edges=new List<Edge>();
                    foreach(var e in pair.Value["edges"])edges.Add(Read(e));
                    q.steps.Add(pair.Key,edges);
                }
            }
        }

        // Same seeded exponential race as UTL QuestRules.h.
        public static double Rank(string key,int weight)
        {
            unchecked
            {
                ulong h=1469598103934665603UL;
                foreach(byte b in System.Text.Encoding.UTF8.GetBytes(key))h=(h^b)*1099511628211UL;
                h=(h^(h>>30))*0xbf58476d1ce4e5b9UL;
                h=(h^(h>>27))*0x94d049bb133111ebUL;
                h^=h>>31;
                return -Math.Log(((h>>12)+.5)/4503599627370496.0)/weight;
            }
        }
        readonly HashSet<string> used=new HashSet<string>(),groups=new HashSet<string>(),reserved=new HashSet<string>();
        readonly List<(Quest q,Record state,double rank)> order=new List<(Quest,Record,double)>();
        Host host;
        bool foreground;
        string request,anchor;
        bool Accept(Edge e)
        {
            cast.TryGetValue("actor",out string actor);
            actor=actor??"";
            var a=Bind(e.anchor);int i=a.IndexOf("$actor",StringComparison.Ordinal);
            if(i>=0)a=a.Remove(i,6).Insert(i,actor);
            return a==anchor && !(foreground&&host.exclusive(e.data,e.owner)) && e.when(actor) && host.allowed(e.data,actor);
        }
        bool Assign(Quest q,int index)
        {
            if(index==q.roles.Count)return Accept(q.start);
            var role=q.roles[index];
            role.choices.Clear();
            foreach(var id in host.actors)
            {
                int weight=role.weights.TryGetValue(id,out int w)?w:1;
                if(weight>0 && !used.Contains(id) && !cast.ContainsValue(id) && role.eligible(id))
                    role.choices.Add((Rank(request+"/"+q.id+"/"+role.name+"/"+id,weight),id));
            }
            role.choices.Sort((a,b)=>{
                int c=a.rank.CompareTo(b.rank);if(c!=0)return c;
                var x=System.Text.Encoding.UTF8.GetBytes(a.id);var y=System.Text.Encoding.UTF8.GetBytes(b.id);
                for(int k=0;k<Math.Min(x.Length,y.Length);k++)if(x[k]!=y[k])return x[k]-y[k];
                return x.Length-y.Length;
            });
            foreach(var choice in role.choices)
            {
                cast[role.name]=choice.id;
                if(Assign(q,index+1))return true;
                cast.Remove(role.name);
            }
            return false;
        }
        void LoadCast(Record r)
        {
            cast.Clear();
            if(r?.roles!=null)for(int i=0;i<r.roles.Length;i++)cast[r.roles[i]]=r.actors[i];
            if(!string.IsNullOrEmpty(r?.actor))cast["actor"]=r.actor;
        }
        // Read-only host callbacks run against one snapshot. Calls on one
        // instance are sequential, never reentrant.
        public List<Proposal> Select(string id,string at,long stamp,int cycle,Host policy)
        {
            var batch=new List<Proposal>();
            if(string.IsNullOrEmpty(id)||stamp<tick||seen.TryGetValue(at,out string last)&&last==id)return batch;
            request=id;anchor=at;host=policy;foreground=false;
            order.Clear();groups.Clear();reserved.Clear();used.Clear();
            foreach(var q in book.Values)
            {
                memory.TryGetValue(q.id,out var r);
                bool active=!string.IsNullOrEmpty(r?.step);
                if(active && q.group!=null)reserved.Add(q.group);
                if(r?.last==request||(!active&&!string.IsNullOrEmpty(r?.outcome)&&(!q.repeat||cycle-r.cycle<=q.cooldown)))continue;
                if(!active&&q.start.anchor!=at&&q.start.anchor.IndexOf('$')<0)continue;
                order.Add((q,active?r:null,Rank(request+"/"+q.id,q.weight)));
            }
            order.Sort((a,b)=>{
                if((a.state==null)!=(b.state==null))return a.state==null?1:-1;
                int priority=b.q.priority.CompareTo(a.q.priority);
                if(priority!=0)return priority;
                int rank=a.rank.CompareTo(b.rank);return rank!=0?rank:a.q.index-b.q.index;
            });
            foreach(var entry in order)
            {
                var q=entry.q;
                var r=entry.state;
                if(q.group!=null && (groups.Contains(q.group) || r==null && reserved.Contains(q.group)))continue;
                LoadCast(r);
                Edge edge=null;
                if(r==null)
                {
                    if(Assign(q,0))edge=q.start;
                }
                else
                {
                    if(used.Overlaps(cast.Values))continue;
                    foreach(var e in q.steps[r.step])if(Accept(e)){edge=e;break;}
                }
                if(edge==null)continue;
                if(q.group!=null)groups.Add(q.group);
                foreground|=host.exclusive(edge.data,edge.owner);
                var state=new Record{id=q.id,last=id,actor=cast.TryGetValue("actor",out string primary)?primary:"",
                    cycle=cycle,step=edge.next??"",outcome=edge.outcome??"",
                    roles=new string[cast.Count],actors=new string[cast.Count]};
                int i=0;
                foreach(var binding in cast)
                {
                    used.Add(binding.Value);
                    state.roles[i]=binding.Key;state.actors[i++]=binding.Value;
                }
                batch.Add(new Proposal{after=state,path=edge.data.Path,edge=(JObject)edge.data.DeepClone(),continuation=r!=null});
            }
            return batch;
        }
        // The host stages all effects on a copy and swaps only on success.
        public bool Dispatch(string id,string at,long stamp,int cycle,Host policy,Func<List<Proposal>,bool> commit)
        {
            var batch=Select(id,at,stamp,cycle,policy);
            if(batch.Count==0)return false;
            var records=batch.ConvertAll(p=>Copy(p.after));
            if(!commit(batch))return false;
            foreach(var record in records)memory[record.id]=record;
            seen[at]=id;tick=stamp;Revision++;
            return true;
        }
    }
}
