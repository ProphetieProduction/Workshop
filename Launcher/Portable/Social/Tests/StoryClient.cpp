// A production-style client, no JSON dependency in the public API.
#include "Story.h"
#include <fstream>
#include <iostream>
#include <stdexcept>
using namespace std;
static string read(const string& path){
    ifstream f(path,ios::binary);
    if(!f)throw runtime_error("Open "+path);
    return {istreambuf_iterator<char>(f),{}};
}
static void write(const string& path,const string& s){
    ofstream f(path,ios::binary);f<<s;if(!f)throw runtime_error("Write "+path);
}
int main(int argc,char** argv){
    try{
        const auto table=read("quests.json");
        const auto memory=read(argc==2?argv[1]:"social-memory.json");
        Social::Story story(table,memory);
        if(story.Count()!=3)throw runtime_error("cast");
        if(argc==2){
            write("native.cross.json",story.Act("appeal",2));
            return 0;
        }
        if(ifstream("opening.social-memory.json")){
            Social::Story first(read("opening.quests.json"),read("opening.social-memory.json"));
            first.Act("confide",2,1);
            write("native.chain.json",first.Act("admit",2));
            write("native.replayed.memory.json",first.Save());
            if(first.Save()!=story.Save())throw runtime_error("Replay differs from author checkpoint");
        }
        write("native.describe.json",story.Describe());
        if(ifstream("tougher.json")){
            Social::Story harder(table,read("tougher.json"));
            harder.Act("travel",2,2);
            write("native.refusal.json",harder.Act("appeal",2));
        }
        const auto before=story.Save();
        try{story.Act("travel",2,999);throw runtime_error("accepted invalid place");}
        catch(const invalid_argument&){}
        if(story.Save()!=before)throw runtime_error("failed action changed state");
        write("native.arrive.json",story.Act("travel",2,2));
        write("native.mid.json",story.Save());
        Social::Story dock(table,read("native.mid.json"));
        write("native.appeal.json",dock.Act("appeal",2));
        for(int i=1;i<=dock.Count();++i)write("native."+to_string(i)+".memory.json",dock.Save(i));
        write("native.news.json",dock.Act("incident",3,0,"Le bateau est retrouvé."));
        write("native.tell.json",dock.Act("confide",1,3));
        Social::Story next(table,dock.Save());
        write("native.return.json",next.Act("recall",1,1));
        write("native.return.memory.json",next.Save());
        cout<<"Native C++ resumed "<<story.Count()<<" residents\n";
        return 0;
    }catch(const exception& e){cerr<<e.what()<<'\n';return 1;}
}
