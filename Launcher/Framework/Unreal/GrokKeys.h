#pragma once
#include "CoreMinimal.h"
#include "HAL/PlatformMisc.h"
#include "InputCoreTypes.h"

// Launcher keyboard snapshot for this process. Standalone builds keep their defaults.
namespace GrokKeys
{
    inline const FKey& Bound(const FKey& Default)
    {
        static const TMap<FKey, FKey> Bindings = []()
        {
            TMap<FKey, FKey> Result;
            TArray<FString> Pairs;
            FPlatformMisc::GetEnvironmentVariable(TEXT("GROK_GAME_KEYS")).ParseIntoArray(Pairs, TEXT(";"), true);
            for (const FString& Pair : Pairs)
            {
                FString From, To;
                if (!Pair.Split(TEXT("="), &From, &To)) continue;
                const FKey Source{FName(*From)}, Target{FName(*To)};
                if (Source.IsValid() && Target.IsValid()) Result.Add(Source, Target);
            }
            return Result;
        }();
        const FKey* Assigned = Bindings.Find(Default);
        return Assigned ? *Assigned : Default;
    }
}
