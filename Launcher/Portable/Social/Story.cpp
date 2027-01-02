#include "Story.h"
#include "Simulation/Encounter.h"
#include "Simulation/RuleFields.h"
#include "../Quests/QuestRules.h"
#include <nlohmann/json.hpp>
#include <stdexcept>

namespace Social {
namespace {
using Json=nlohmann::json;
using namespace QuestRules;
using Tale=Quest<std::string>;
void requireStory(bool ok,const char* why) { if(!ok)throw std::invalid_argument(why); }
int number(const Json& j) {
    requireStory(j.is_number_integer() && j>=INT32_MIN && j<=INT32_MAX,"Expected an int32");
    return j.get<int>();
}
int natural(const Json& j) {
    const int n=number(j);
    requireStory(n>=0,"Expected a nonnegative integer");
    return n;
}
int64_t counter(const Json& j) {
    requireStory(j.is_number_integer() && j>=0 && j<INT64_MAX,"Invalid clock");
    return j.get<int64_t>();
}
std::string text(const Json& j) { return j.get<std::string>(); }
// Accumulate all requirements in the actual reader, so one inspection
// covers every branch instead of stopping at the first external action.
struct NeedsHost : std::invalid_argument {
    Json items=Json::array();
    Key quest,step;
    std::set<Key> ids;
    NeedsHost():std::invalid_argument("This story requires its own host"){}
    void add(const Key& kind,const Json& value){
        items.push_back({{"quest",quest},{"step",step},{"kind",kind},{"value",value}});
    }
    bool link(const Key& key){
        return (key.starts_with("outcome:")||key.starts_with("step:"))&&ids.contains(key.substr(key.find(':')+1));
    }
};
Predicate guard(const Json& j,const std::map<Key,int>& vocabulary,NeedsHost& needs) {
    for(auto op:{"all","any","not"})if(j.contains(op)) {
        Predicate p{"",op,"",{}};
        const auto& parts=j.at(op);
        requireStory(parts.is_array()&&!parts.empty(),"Empty predicate");
        for(const auto& part:parts)p.children.push_back(guard(part,vocabulary,needs));
        return p;
    }
    const auto key=text(j.at("fact"));
    if(!vocabulary.contains(key)&&!needs.link(key))needs.add("fact",j);
    const auto& value=j.at("value");
    return {key,text(j.at("op")),value.is_string()?text(value):value.dump(),{}};
}
Edge<Key> readEdge(const Json& j,const std::map<Key,int>& vocabulary,NeedsHost& needs) {
    for(auto field:{"actions","conditions"})if(j.contains(field))
        for(const auto& item:j.at(field))needs.add(field,item);
    if(j.contains("scene"))needs.add("scene",j.at("scene"));
    Edge<Key> e;
    e.anchor=text(j.at("anchor"));e.data=j.value("label","");
    if(e.anchor!="encounter"&&!(e.anchor.starts_with("outcome:")&&needs.link(e.anchor)))needs.add("event",e.anchor);
    e.next=j.value("next","");e.outcome=j.value("outcome","");
    requireStory(e.next.empty()!=e.outcome.empty(),"Invalid transition");
    if(j.contains("when"))e.when=guard(j.at("when"),vocabulary,needs);
    return e;
}
std::vector<Tale> readTable(const Json& root,const std::map<Key,int>& vocabulary,NeedsHost& needs) {
    requireStory(root.at("schema")=="grok.logic.quests/2","Expected grok.logic.quests/2");
    std::vector<Tale> book;
    std::set<Key> ids;
    for(const auto& q:root.at("quests"))needs.ids.insert(text(q.at("id")));
    for(const auto& j:root.at("quests")){
        needs.quest=text(j.at("id"));needs.step.clear();
        for(auto field:{"role","roles"})if(j.contains(field))needs.add("binding",j.at(field));
        Tale q;
        q.id=text(j.at("id"));q.priority=number(j.at("priority"));
        requireStory(!q.id.empty()&&ids.insert(q.id).second,"Duplicate or missing quest");
        q.group=j.value("group","");q.repeat=j.value("repeat","once")=="cycle";
        q.weight=natural(j.value("weight",Json(1)));
        q.cooldown=natural(j.value("cooldown",Json(0)));
        q.start=readEdge(j.at("start"),vocabulary,needs);
        if(j.contains("steps"))for(const auto& [name,step]:j.at("steps").items()){
            needs.step=name;
            if(step.value("block",false))needs.add("block",name);
            auto& row=q.steps.emplace_back(name,std::vector<Edge<Key>>{});
            for(const auto& edge:step.at("edges"))row.second.push_back(readEdge(edge,vocabulary,needs));
        }
        const auto valid=[&](const Edge<Key>& edge){
            requireStory(edge.next.empty()||(j.contains("steps")&&j.at("steps").contains(edge.next)),"Missing destination");
        };
        valid(q.start);
        for(const auto& step:q.steps)for(const auto& e:step.second)valid(e);
        book.push_back(std::move(q));
    }
    requireStory(!book.empty(),"Missing quests");
    return book;
}
int year(int month){
    requireStory(month>0&&month<=372,"The memory calendar covers 2030 to 2060");
    return 2030+(month-1)/12;
}
std::string person(int i){return "neighbour-"+std::to_string(i);}
std::string eventName(int i){return "incident-"+std::to_string(i);}
}

struct Story::State {
    Rules policy;
    Encounter group;
    struct Definition {
        Json primary,config,table;
        std::vector<Tale> book;
        std::map<Key,size_t> index;
    };
    // Immutable material is shared by trial turns. The route is appended
    // only after successful dispatch and UTF-8 encoding.
    std::shared_ptr<const Definition> source;
    std::shared_ptr<Json> route;
    std::vector<Key> recordOrder,anchorOrder,texts;
    std::map<Key,Record> records;
    std::map<Key,Key> seen;
    int64_t tick=0,nextTick=1,revision=0;
    int month=0,lifetime=0,cash=0,ledger=0,places=0;

    State(std::string_view quests,std::string_view memory){
        auto loaded=std::make_shared<Definition>();
        auto& [primary,config,table,book,index]=*loaded;
        primary=Json::parse(memory);
        requireStory(primary.at("schema")=="grok.studio.contracts/social-memory/1"&&primary.at("npcId")==person(1),
              "Expected the primary social-memory.json from an authored story");
        config=std::move(primary.at("localExtensions").at("market"));
        route=std::make_shared<Json>(std::move(config.at("route")));
        requireStory(route->is_array(),"Invalid story route");
        NeedsHost needs;
        const auto world=config.value("world",Json{{"places",Json::array({"square"})}});
        if(!config.contains("world"))needs.add("context","market");
        else if(world.value("guest",false))needs.add("context","guest");
        places=natural(world.at("places").size());
        requireStory(places>0,"Missing locations");
        const auto& rules=config.at("policy");
        for(const auto& field:RuleFields)policy.*(field.member)=number(rules.at(field.name));
        const auto& resume=config.at("resume");
        if(resume.at("anchor")!="encounter")needs.add("contextEvent",resume.at("anchor"));
        const auto& clock=resume.at("market");
        month=natural(clock.at("month"));year(month);
        lifetime=natural(config.at("lifetime"));
        cash=natural(clock.value("cash",Json(0)));ledger=natural(clock.value("till",Json(0)));
        requireStory(int64_t(cash)+ledger<=INT32_MAX,"Invalid balance");
        texts.push_back(text(config.at("incident")));
        for(const auto& m:*route)if(m.at("verb")=="incident")texts.push_back(text(m.at("text")));
        const auto& people=config.at("people");
        const auto& saved=resume.at("people");
        requireStory(people.is_array()&&people.size()==saved.size()&&!people.empty()&&people.size()<INT32_MAX,"Invalid cast");
        for(const auto& row:saved){
            const auto& start=people.at(group.people.size());
            const auto weight=[&](const char* key){
                const auto& n=start.at(key);
                return natural(n.is_null()?config.at(key):n);
            };
            Resident p{};
            p.id=int(group.people.size()+1);
            p.priorities={weight("safety"),weight("solidarity"),weight("income")};
            p.place=natural(row.at("place"));p.witness=natural(row.at("witness"));
            p.trust=number(row.at("trust"));p.respect=number(row.at("respect"));p.fear=natural(row.at("fear"));
            p.bond=natural(row.at("bond"));p.owed=natural(row.at("owed"));p.seen=natural(row.at("seen"));
            p.notoriety=number(row.at("notoriety"));
            p.source=natural(row.at("source"));p.month=natural(row.at("month"));
            const auto state=natural(row.at("status"));
            requireStory(p.place<=places&&p.witness<=1&&state<=int(Civil::ContactState::Lost)&&p.trust>=-100&&p.trust<=100,"Invalid resident");
            p.status=Civil::ContactState(state);
            p.crew={natural(row.at("picked")),natural(row.at("passed")),natural(row.at("peace"))};
            p.home={natural(row.at("since")),natural(row.at("protected")),natural(row.at("last"))};
            p.wage=natural(row.at("wage"));p.job=natural(row.at("job"));
            group.people.push_back(p);
        }
        group.incident=natural(resume.value("incident",Json(1)));
        requireStory(group.incident>0&&size_t(group.incident)<=texts.size(),"Missing incident");
        group.accounts.assign(texts.size(),{});
        if(texts.size()>1)requireStory(resume.at("accounts").size()==texts.size(),"Missing memories");
        for(size_t i=0;i<texts.size();++i){
            const auto& accounts=texts.size()==1?saved:resume.at("accounts").at(i);
            requireStory(accounts.size()==people.size(),"Invalid account count");
            for(const auto& p:group.people){
                const auto& j=accounts.at(p.id-1);
                Encounter::Memo m{natural(j.at("witness")),natural(j.at("source")),natural(j.at("month"))};
                requireStory(m.witness<=1&&m.source!=p.id&&size_t(m.source)<=people.size()&&m.month<=month&&
                      !(m.witness&&m.source)&&bool(m.month)==bool(m.witness||m.source),"Invalid memory");
                if(i+1==size_t(group.incident))
                    requireStory(p.witness==m.witness&&p.source==m.source&&p.month==m.month,"Conflicting memories");
                if(m.source)group.history.push_back({p.id,int(people.size()+1),m.source,int(i+1),m.month});
                group.accounts[i].push_back(m);
            }
        }
        table=Json::parse(quests);
        book=readTable(table,group.facts("",1,0,month,{}),needs);
        if(!needs.items.empty())throw needs;
        for(size_t i=0;i<book.size();++i)index.emplace(book[i].id,i);
        source=loaded;
        const auto& q=resume.at("quests");
        nextTick=counter(resume.at("nextTick"));tick=counter(q.at("tick"));revision=counter(q.at("revision"));
        requireStory(nextTick>tick&&q.at("requests").size()==q.at("anchors").size(),"Invalid quest checkpoint");
        for(const auto& a:q.at("anchors")){
            auto key=text(a);requireStory(!seen.contains(key),"Duplicate anchor");
            seen[key]=text(q.at("requests").at(anchorOrder.size()));
            anchorOrder.push_back(key);
        }
        for(const auto& j:q.at("records")){
            const Key id=text(j.at("id"));
            const auto it=std::find_if(book.begin(),book.end(),[&](const auto& item){return item.id==id;});
            requireStory(it!=book.end()&&!records.contains(id),"Orphaned quest");
            Record r{text(j.at("step")),text(j.at("actor")),text(j.at("outcome")),text(j.at("last")),natural(j.at("cycle"))};
            requireStory(r.actor.empty()&&j.at("roles").empty()&&j.at("actors").empty(),"External role required");
            requireStory(r.step.empty()||std::any_of(it->steps.begin(),it->steps.end(),[&](const auto& row){return row.first==r.step;}),"Orphaned step");
            records[id]=r;recordOrder.push_back(id);
        }
    }

    Json describe()const{
        const auto& c=source->config;
        Json result={{"title",c.at("world").at("title")},{"places",c.at("world").at("places")},
                     {"month",month},{"incident",group.incident},{"text",texts.at(group.incident-1)},
                     {"people",Json::array()},{"quests",Json::array()}};
        for(const auto& p:group.people)
            result["people"].push_back({{"who",p.id},{"name",c.at("people").at(p.id-1).at("name")},
                {"place",p.place},{"trust",p.trust},{"bond",p.bond},{"source",p.source},
                {"witness",bool(p.witness)},{"canTell",p.knows()&&Civil::CanPass(true,!p.place,false,month-p.month,lifetime)}});
        for(const auto& item:source->book){
            const auto& r=records.contains(item.id)?records.at(item.id):Record{};
            result["quests"].push_back({{"quest",item.id},{"title",item.start.data},{"step",r.step},
                {"outcome",r.outcome},{"goal",goal(item.id,r.step)}});
        }
        return result;
    }

    Key goal(const Key& id,const Key& step)const{
        if(step.empty())return {};
        const auto& q=source->table.at("quests").at(source->index.at(id));
        return q.at("steps").at(step).value("text","");
    }

    Json dispatch(const std::map<Key,int>& facts){
        const auto& book=source->book;
        Json events=Json::array();
        std::vector<Key> pending{"encounter"};
        std::set<Key> notified;
        for(size_t i=0;i<pending.size();++i){
            requireStory(nextTick<INT64_MAX&&revision<INT64_MAX,"Clock overflow");
            const Key at=pending[i],id=at+"/"+std::to_string(nextTick);
            const Request request{id,at,nextTick++,month};
            const auto last=seen.contains(at)?seen.at(at):Key{};
            const auto batch=Select(book,request,last,tick,{},
                [&](const Key& key){return records.contains(key)?records.at(key):Record{};},
                [&](const Key& key,const Key&)->std::optional<Key>{
                    if(key.starts_with("step:")||key.starts_with("outcome:")){
                        auto found=records.find(key.substr(key.find(':')+1));
                        if(found==records.end())return {};
                        return key.starts_with("step:")?found->second.step:found->second.outcome;
                    }
                    auto value=facts.find(key);
                    if(value==facts.end())return {};
                    return std::to_string(value->second);
                },[](const Key&,const Key&){return true;});
            Json changes=Json::array();
            if(!batch.empty()){
                tick=request.tick;++revision;
                if(!seen.contains(at))anchorOrder.push_back(at);
                seen[at]=id;
                for(const auto& p:batch){
                    if(!records.contains(p.quest))recordOrder.push_back(p.quest);
                    records[p.quest]=p.after;
                    changes.push_back({{"quest",p.quest},{"step",p.after.step},{"outcome",p.after.outcome},
                                       {"continuation",p.continuation},{"label",p.action},
                                       {"goal",goal(p.quest,p.after.step)}});
                    if(p.after.outcome.empty()||!notified.insert(p.quest).second)continue;
                    const auto next="outcome:"+p.quest;
                    if(std::any_of(book.begin(),book.end(),[&](const auto& q){return q.start.anchor==next;}))
                        pending.push_back(next);
                }
            }
            events.push_back({{"id",id},{"anchor",at},{"tick",request.tick},{"cycle",month},{"batch",changes}});
        }
        return events;
    }

    std::string act(std::string_view verb,int who,int via,std::string_view incidentText){
        requireStory(who>0&&size_t(who)<=group.people.size(),"Unknown person");
        requireStory(verb!="travel"||(via>=1&&via<=places),"Unknown place");
        requireStory(verb!="incident"||(!incidentText.empty()&&texts.size()<INT32_MAX),"Incident needs text");
        const auto& resident=group.people[who-1];
        const auto prior=resident.place;
        Contact change;
        if(verb=="next")year(++month);
        else requireStory(group.apply(verb,who,via,month,lifetime,policy,cash,ledger,change)==Encounter::Status::Applied,
                   "Unsupported or invalid gesture");
        Json move={{"verb",std::string(verb)},{"who",who}};
        if(verb=="incident"){
            texts.emplace_back(incidentText);
            move["text"]=texts.back();
        }
        if(verb=="confide"||verb=="travel"||verb=="recall")move["via"]=via;
        group.store();
        const auto facts=group.facts(verb,who,prior,month,change);
        const auto events=dispatch(facts);
        auto result=Json{{"move",move},{"facts",facts},{"reply",change.reply},{"newReports",change.newReports},
                    {"housing",change.invite},{"repair",change.repair},{"events",events}}.dump();
        route->push_back(std::move(move));
        return result;
    }

    Json checkpoint()const{
        Json result=source->config.at("resume");
        auto& clock=result.at("market");
        clock["month"]=month;clock["cash"]=cash;clock["till"]=ledger;
        auto& q=result.at("quests");
        result["nextTick"]=nextTick;
        q["revision"]=revision;q["tick"]=tick;
        q["anchors"]=anchorOrder;q["requests"]=Json::array();q["records"]=Json::array();
        for(const auto& key:anchorOrder)q["requests"].push_back(seen.at(key));
        for(const auto& key:recordOrder){
            const auto& r=records.at(key);
            q["records"].push_back({{"id",key},{"step",r.step},{"actor",r.actor},{"outcome",r.outcome},
                {"cycle",r.cycle},{"last",r.last},{"actors",Json::array()},{"roles",Json::array()}});
        }
        for(const auto& p:group.people){
            auto& row=result.at("people").at(p.id-1);
            row.update({{"witness",p.witness},{"source",p.source},{"month",p.month},{"place",p.place},
                {"trust",p.trust},{"respect",p.respect},{"owed",p.owed},{"status",int(p.status)},
                {"notoriety",p.notoriety},{"seen",p.seen},{"bond",p.bond},{"peace",p.crew.Peace},
                {"since",p.home.Since},{"last",p.home.Last}});
        }
        if(group.accounts.size()>1){
            result["incident"]=group.incident;
            result["accounts"]=Json::array();
            for(const auto& report:group.accounts){
                Json row=Json::array();
                for(const auto& m:report)row.push_back({{"source",m.source},{"month",m.month},{"witness",m.witness}});
                result["accounts"].push_back(row);
            }
        }
        return result;
    }

    std::string save(int who)const{
        requireStory(who>0&&size_t(who)<=group.people.size(),"Unknown person");
        const auto& p=group.people[who-1];
        Json data=who==1?source->primary:Json::object();
        data["schema"]="grok.studio.contracts/social-memory/1";
        data["npcId"]=person(who);data["year"]=year(month);
        data["relationships"]=Json::array({{{"targetId","visitor"},{"trust",p.trust},{"fear",p.fear},
            {"affection",0},{"debt",0},{"favorsOwed",p.owed}}});
        data["memories"]=Json::array();
        for(size_t i=0;i<group.accounts.size();++i){
            const auto& m=group.accounts[i][who-1];
            if(!m.month)continue;
            data["memories"].push_back({{"id",eventName(int(i+1))},{"year",year(m.month)},
                {"source",m.witness?"direct_witness":"rumor"},{"heardFromId",m.source?Json(person(m.source)):Json(nullptr)},
                {"certainty",m.witness?1:0.5},{"summary",texts.at(i)}});
        }
        auto& ext=data["localExtensions"];
        ext.update({{"month",p.month},{"subject","visitor"},{"event",eventName(group.incident)},
                    {"bond",p.bond},{"earned",p.wage},{"notoriety",p.notoriety}});
        if(who==1){
            ext["market"]=source->config;
            ext["market"]["route"]=*route;
            ext["market"]["resume"]=checkpoint();
        }
        return data.dump();
    }
};

Story::Story(std::string_view table,std::string_view memory):state(std::make_unique<State>(table,memory)){}
std::string Story::Inspect(std::string_view table,std::string_view memory){
    try{
        Story opened(table,memory);
        return Json{{"status","ready"},{"scene",opened.state->describe()}}.dump();
    }catch(const NeedsHost& needs){
        return Json{{"status","host"},{"required",needs.items}}.dump();
    }catch(const std::exception&){
        return Json{{"status","invalid"}}.dump();
    }
}
Story::~Story()=default;
Story::Story(Story&&) noexcept=default;
Story& Story::operator=(Story&&) noexcept=default;
int Story::Count()const noexcept{return int(state->group.people.size());}
std::string Story::Act(std::string_view verb,int who,int via,std::string_view text){
    auto next=std::make_unique<State>(*state);
    auto result=next->act(verb,who,via,text);
    state.swap(next);
    return result;
}
std::string Story::Describe()const{return state->describe().dump();}
std::string Story::Save(int who)const{return state->save(who);}
}
