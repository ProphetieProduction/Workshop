#pragma once
#include "Memory.h"
#include "CivilLife.h"
#include "CrewTies.h"
#include "HouseholdRules.h"
#include "Neighbours.h"
#include <algorithm>
#include <cstdint>
#include <string_view>
#include <string>
#include <map>
#include <limits>

namespace Social {
struct Resident {
    int id,place,witness,trust,respect,fear;
    Civil::Needs priorities{};
    int fatigue=0,notoriety=0;
    int source=0,month=0,bond=0,seen=0,owed=0,job=0,wage=0;
    Civil::ContactState status{};
    CrewTies::History crew{};
    Neighbours::Household home{};
    bool knows() const { return witness || source; }
};

struct Contact {
    int reply=-1,newReports=0,invite=0,repair=0;
};
// One-based roster and location numbers match the exported host extension.
// The caller owns time and funds. No shop, schedule or quest is required.
struct Encounter {
    enum class Status { Applied,Unknown,Invalid };
    std::vector<Resident> people;
    std::vector<Civil::Account<int>> history;
    struct Memo { int witness,source,month; };
    std::vector<std::vector<Memo>> accounts{{}};
    int incident=1;
    void store(){
        auto& entries=accounts[incident-1];
        entries.clear();
        for(auto& q:people)entries.push_back({q.witness,q.source,q.month});
    }
    // Rehearsal and runtime publish the same facts. A statement about
    // the current gesture must not survive a later, unrelated gesture.
    std::map<std::string,int> facts(std::string_view action,int target,int priorPlace,
                                    int now,const Contact& result) const {
        const auto& p=people.at(target-1);
        const auto reply=[&](Civil::Outcome value){return result.reply==int(value);};
        return {
            {"group.actor",target},{"group.month",now},{"group.place",p.place},
            {"group.trust",p.trust},{"group.favours",p.owed},{"group.witness",p.witness},
            {"group.rumour",!!p.source},{"group.incident",incident},
            {"group.arrived",action=="travel"&&priorPlace!=p.place},
            {"group.confided",action=="confide"&&result.newReports>0},
            {"group.shared",result.newReports>0},{"group.admitted",reply(Civil::Outcome::Thanks)},
            {"group.believed",reply(Civil::Outcome::Believed)},{"group.vouched",reply(Civil::Outcome::Vouched)},
            {"group.exposed",reply(Civil::Outcome::Exposed)},{"group.reconciled",result.repair>0},
            {"group.welcomed",result.invite==int(Neighbours::Change::Invite)}
        };
    }
    Status apply(std::string_view action,int target,int via,int now,int lifetime,
                 const Rules& r,int& cash,int& till,Contact& result){
        const int total=int(people.size());
        if(target<1||target>total)return Status::Invalid;
        auto& p=people[target-1];
        result={};
        auto& [reply,newReports,invite,repair]=result;
        if(action=="incident"){
            store();
            accounts.emplace_back();
            incident=int(accounts.size());
            for(auto& q:people){
                q.witness=q.id==target;q.source=0;q.month=q.witness?now:0;
            }
        } else if(action=="recall"){
            store();
            if(via<1||via>int(accounts.size()))return Status::Invalid;
            incident=via;
            for(auto& q:people){
                const auto& m=accounts[incident-1][q.id-1];
                q.witness=m.witness;q.source=m.source;q.month=m.month;
            }
        } else if(action=="travel"){
            const int destination=via;
            if(destination<1)return Status::Invalid;
            p.place=destination;
        } else if(action=="spread" || action=="confide"){
            // A confidence is a meeting of two people in a shared place.
            // The studio rules still decide if information can travel.
            const int speaker=action=="confide"?via:0;
            if((action=="confide"&&speaker<1)||speaker>total||speaker==target)return Status::Invalid;
            std::vector<Civil::Listener<int>> group;
            for(const auto& q:people){
                if(speaker && q.id!=speaker && q.id!=target)continue;
                if(speaker && q.id==speaker && !q.knows())continue;
                if(speaker && q.id==target && q.knows())continue;
                if(!speaker && q.place!=p.place)continue;
                const bool shares=!q.knows()||Civil::CanPass(true,!q.place,false,now-q.month,lifetime);
                group.push_back({q.id,q.place,q.place!=0 && shares,q.knows()});
            }
            for(auto& record:Civil::Spread(group,total+1,incident,now)){
                if(!record.NewTo(history))continue;
                history.push_back(record);
                auto& q=people[record.Holder-1];
                q.source=record.Source; q.month=record.Month; ++newReports;
            }
        } else if(action=="admit" || action=="bluff" || action=="appeal"){
            auto intent=action=="admit"?Civil::Intent::Admit:
                action=="bluff"?Civil::Intent::Bluff:Civil::Intent::Persuade;
            const auto fits=[](int64_t n){return n>=std::numeric_limits<int>::min()&&n<=std::numeric_limits<int>::max();};
            const auto opinion=int64_t(p.priorities.Solidarity)+p.trust;
            const auto barrier=int64_t(p.priorities.Safety)+p.fear;
            if(!fits(opinion)||!fits(opinion+p.respect)||!fits(barrier)||
               !fits(barrier+(p.source?r.RumourBarrier:r.PersuasionBarrier)))return Status::Invalid;
            auto t=Civil::Decide(intent,p.priorities,{p.place!=0,bool(p.witness),p.source!=0,p.trust,p.respect,p.fear},r);
            const auto bond=int64_t(t.Trust)*r.BondScale,service=int64_t(t.Favour)*r.ServiceScale;
            if(!fits(bond)||!fits(bond+p.bond)||!fits(service)||!fits(service+p.owed)
                ||!fits(int64_t(p.respect)+t.Respect)||!fits(int64_t(p.notoriety)+t.Notoriety))return Status::Invalid;
            reply=int(t.Reply);
            p.trust=int(std::clamp<int64_t>(int64_t(p.trust)+t.Trust,-100,100));
            p.respect+=t.Respect;p.notoriety+=t.Notoriety;
            if(t.Reply!=Civil::Outcome::Silence)
                Civil::Adjust(p.status,p.bond,p.seen,p.owed,now,t.Trust,t.Favour,r);
        } else if(action=="invite"){
            auto change=p.home.Review(now,true,true,p.bond>0,false,r);
            invite=int(change);
            if(change==Neighbours::Change::Invite)p.home.Since=now;
            if(change==Neighbours::Change::Split){p.home.Since=0;p.home.Last=now;}
        } else if(action=="settle"){
            const int cost=p.crew.Repair(now,r);
            Household::Cut cut{cost,1};
            if(cut.Collect(cash,till)){repair=cost;p.crew.Peace=now;}
        } else return Status::Unknown;
        return Status::Applied;
    }
};
}
