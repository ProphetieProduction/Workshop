#include "Story.h"
#include <limits>
#include <new>

#ifdef _WIN32
#define GSS_API extern "C" __declspec(dllexport)
#else
#define GSS_API extern "C" __attribute__((visibility("default")))
#endif

namespace {
// The marshalled UTF-8 buffer belongs to this instance and is valid until
// the next call. No pointer to caller-owned data or process-wide state.
struct Session {
    std::unique_ptr<Social::Story> host;
    std::string output;
    template<class Fn> int attempt(Fn fn) noexcept {
        try {
            fn();
            return 1;
        } catch(const std::exception& e) {
            try {output=e.what();} catch(...) {output.clear();}
        } catch(...) {output.clear();}
        return 0;
    }
};
}

GSS_API Session* gss1_open(const char* table,int a,const char* memory,int b) noexcept {
    if(!table||!memory||a<0||b<0)return nullptr;
    auto* session=new(std::nothrow) Session;
    if(session)session->attempt([&]{
        session->host=std::make_unique<Social::Story>(
            std::string_view(table,size_t(a)),std::string_view(memory,size_t(b)));
    });
    return session;
}
GSS_API int gss1_count(Session* s) noexcept {return s&&s->host?s->host->Count():0;}
GSS_API int gss1_act(Session* s,const char* word,int n,int who,int via,const char* text,int len) noexcept {
    if(!s||!s->host||!word||n<=0||len<0||(!text&&len))return 0;
    return s->attempt([&]{s->output=s->host->Act({word,size_t(n)},who,via,{text?text:"",size_t(len)});});
}
GSS_API int gss1_describe(Session* s) noexcept {
    if(!s||!s->host)return 0;
    return s->attempt([&]{s->output=s->host->Describe();});
}
GSS_API int gss1_save(Session* s,int who) noexcept {
    if(!s||!s->host)return 0;
    return s->attempt([&]{s->output=s->host->Save(who);});
}
GSS_API int gss1_read(Session* s,const char** data) noexcept {
    if(!s||!data||s->output.size()>size_t(std::numeric_limits<int>::max()))return -1;
    *data=s->output.c_str();return int(s->output.size());
}
GSS_API void gss1_close(Session* s) noexcept {delete s;}
