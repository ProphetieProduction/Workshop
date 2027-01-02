#pragma once
#include <algorithm>
#include <cmath>
#include <map>
#include <set>
#include <charconv>
#include <cstdint>
#include <string>
#include <vector>
#include <optional>

// No engine, clock, JSON library, gameplay vocabulary or dialogue dependency.
// The host owns facts, candidate order and the atomic application of a proposal.
namespace QuestRules
{
using Key=std::string;
struct Request { Key id,anchor; int64_t tick; int cycle; };
using Cast=std::map<Key,Key>;
struct Record
{
    Key step,actor,outcome,last;
    int cycle=0;
    Cast cast{};
};
struct Predicate
{
    Key fact,op,value;
    std::vector<Predicate> children;
};
inline bool Compare(const Key& left,const Key& op,const Key& right)
{
    if (op=="eq") return left==right;
    if (op=="ne") return left!=right;
    auto number=[](const Key& s,int64_t& n) {
        const auto end=s.data()+s.size();
        const auto r=std::from_chars(s.data(),end,n);
        return r.ec==std::errc{} && r.ptr==end;
    };
    int64_t a=0,b=0;
    if (!number(left,a) || !number(right,b)) return false;
    return op=="lt"?a<b:op=="gt"?a>b:op=="gte"?a>=b:op=="lte" && a<=b;
}
template<class Read>
bool Match(const Predicate& p,const Key& actor,const Read& read)
{
    auto child=[&](const Predicate& item)->bool {return Match(item,actor,read);};
    if (p.op=="all") return std::all_of(p.children.begin(),p.children.end(),child);
    if (p.op=="any") return std::any_of(p.children.begin(),p.children.end(),child);
    if (p.op=="not") return p.children.size()==1 && !child(p.children.front());
    const auto found=read(p.fact,actor);
    return found && Compare(*found,p.op,p.value=="$actor"?actor:p.value);
}
template<class Payload>
struct Edge
{
    Key anchor,next,outcome;
    Predicate when{"","all","",{}};
    Payload data{};
    bool exclusive=false;
};
struct Role { Key name; Predicate when; std::map<Key,int> weights; };
template<class Payload>
struct Quest
{
    Key id;
    int priority=0;
    bool repeat=false;
    std::optional<Predicate> role;
    int weight=1,cooldown=0;
    Key group;
    std::vector<Role> roles;
    Edge<Payload> start;
    std::vector<std::pair<Key,std::vector<Edge<Payload>>>> steps;
};
template<class Payload>
struct Proposal
{
    Key quest;
    Record after;
    Payload action;
    bool continuation=false;
};
// Independent exponential clocks give proportional draws without replacement.
// The event identity is the seed. Candidate enumeration never consumes randomness.
inline double Rank(const Key& seed,int weight)
{
    uint64_t h=1469598103934665603ULL;
    for (unsigned char c:seed) h=(h^c)*1099511628211ULL;
    h=(h^(h>>30))*0xbf58476d1ce4e5b9ULL;
    h=(h^(h>>27))*0x94d049bb133111ebULL;
    h^=h>>31;
    return -std::log((double(h>>12)+.5)/4503599627370496.)/weight;
}
inline Key Bind(Key text,const Cast& cast)
{
    for (const auto& [name,id]:cast)
    {
        const Key tag="$"+name+"$";
        for (auto pos=text.find(tag);pos!=Key::npos;pos=text.find(tag,pos+id.size()))
            text.replace(pos,tag.size(),id);
    }
    return text;
}
inline bool EventName(const Key& stored,const Key& name)
{
    if (stored==name) return true;
    return stored.starts_with(name+".") && stored.size()>name.size()+1 &&
        stored.find_first_not_of("0123456789",name.size()+1)==Key::npos;
}
template<class Payload,class Load,class Read,class Allowed>
std::vector<Proposal<Payload>> Select(const std::vector<Quest<Payload>>& book,
    const Request& request,const Key& last,int64_t tick,const std::vector<Key>& actors,
    const Load& load,const Read& read,const Allowed& allowed)
{
    if (request.id.empty() || request.id==last || request.tick<tick) return {};
    struct Entry {const Quest<Payload>* quest; Record state; double rank;};
    std::vector<Entry> order;
    std::set<Key> reserved;
    for (const auto& q:book)
    {
        auto state=load(q.id);
        if (!q.group.empty() && !state.step.empty()) reserved.insert(q.group);
        if (state.last==request.id || q.weight<=0) continue;
        if (state.step.empty() && !state.outcome.empty() &&
            (!q.repeat || request.cycle-state.cycle<=q.cooldown)) continue;
        order.push_back({&q,state,Rank(request.id+"/"+q.id,q.weight)});
    }
    std::stable_sort(order.begin(),order.end(),[](const Entry& a,const Entry& b){
        if (a.state.step.empty()!=b.state.step.empty()) return b.state.step.empty();
        if (a.quest->priority!=b.quest->priority) return a.quest->priority>b.quest->priority;
        return a.rank<b.rank;
    });
    std::vector<Proposal<Payload>> result;
    std::set<Key> used,groups;
    bool exclusive=false;
    for (const auto& entry:order)
    {
        const auto& q=*entry.quest;
        const auto& state=entry.state;
        const bool active=!state.step.empty();
        if (!q.group.empty() && (groups.count(q.group) || (!active && reserved.count(q.group)))) continue;
        Cast cast=active?state.cast:Cast{};
        if (active && !state.actor.empty()) cast["actor"]=state.actor;
        auto offer=[&](const Edge<Payload>& edge,const Key& actor){
            if (edge.exclusive && exclusive) return false;
            Key anchor=Bind(edge.anchor,cast);
            const auto pos=anchor.find("$actor");
            if (pos!=Key::npos) anchor.replace(pos,6,actor);
            auto facts=[&](const Key& k,const Key& a){return read(Bind(k,cast),a);};
            if (anchor!=request.anchor || !Match(edge.when,actor,facts) || !allowed(edge.data,actor)) return false;
            for (const auto& pair:cast) if (used.count(pair.second)) return false;
            for (const auto& pair:cast) used.insert(pair.second);
            if (!q.group.empty()) groups.insert(q.group);
            exclusive|=edge.exclusive;
            result.push_back({q.id,{edge.next,actor,edge.outcome,request.id,request.cycle,cast},edge.data,active});
            return true;
        };
        if (active)
        {
            for (const auto& step:q.steps) if (step.first==state.step)
                for (const auto& edge:step.second) if (offer(edge,state.actor)) break;
            continue;
        }
        if (q.start.anchor!=request.anchor && q.start.anchor.find('$')==Key::npos) continue;
        auto assign=[&](auto&& self,size_t i)->bool {
            if (i==q.roles.size()+(q.role?1u:0u))
                return offer(q.start,cast.count("actor")?cast.at("actor"):Key{});
            const Role* role=q.role && i==0?nullptr:&q.roles[i-(q.role?1:0)];
            const Key name=role?role->name:"actor";
            std::vector<std::pair<double,Key>> choices;
            for (const auto& id:actors)
            {
                if (used.count(id) || std::any_of(cast.begin(),cast.end(),[&](const auto& p){return p.second==id;})) continue;
                const int w=role && role->weights.count(id)?role->weights.at(id):1;
                if (w>0 && Match(role?role->when:*q.role,id,read))
                    choices.emplace_back(Rank(request.id+"/"+q.id+"/"+name+"/"+id,w),id);
            }
            std::sort(choices.begin(),choices.end());
            for (const auto& choice:choices)
            {
                cast[name]=choice.second;
                if (self(self,i+1)) return true;
                cast.erase(name);
            }
            return false;
        };
        assign(assign,0);
    }
    return result;
}
}
