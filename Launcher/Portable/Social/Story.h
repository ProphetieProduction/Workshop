#pragma once
#include <memory>
#include <string>
#include <string_view>

namespace Social {
// A session owns its authored table and a single cast. Public strings are
// UTF-8. Construction and failed turns throw, without committing a partial
// change. The native plugin catches all exceptions at the C ABI boundary.
class Story {
    struct State;
    std::unique_ptr<State> state;
public:
    Story(std::string_view tableJson, std::string_view primaryMemoryJson);
    ~Story();
    // Uses the same constructor as playback. No interaction is committed.
    static std::string Inspect(std::string_view tableJson, std::string_view primaryMemoryJson);
    Story(Story&&) noexcept;
    Story& operator=(Story&&) noexcept;
    int Count() const noexcept;
    // Scene title, current incident, cast, locations, goals and quest states.
    std::string Describe() const;
    // One-based roster slots. via is the speaker for confide, destination
    // for travel or account number for recall. Text is for a new incident.
    std::string Act(std::string_view verb, int who, int via=0, std::string_view text={});
    // Slot one contains the complete resumption point for the same table.
    std::string Save(int who=1) const;
};
}
