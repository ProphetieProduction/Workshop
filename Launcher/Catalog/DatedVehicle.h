#pragma once

#include "DatedAsset.h"

// Unreal adapter for vehicles-equipment/1. Keep filtering independent of the
// game's calendar and load only siblings of the manifest, never arbitrary URIs.
namespace StudioVehicles
{
	inline bool Available(const FJsonObject& Doc, int32 Year, const FString& Environment)
	{
		TArray<FString> Places;
		return StudioAssets::Available(Doc, Year) &&
			Doc.TryGetStringArrayField(TEXT("environments"), Places) && Places.Contains(Environment);
	}

	struct FVehicle : StudioAssets::FPair
	{
		bool Read(const StudioAssets::FPin& Pin, int32 Year, const FString& Environment, const FString& Category)
		{
			return FPair::Read(Pin, TEXT("grok.studio.contracts/vehicles-equipment/1"), [&](const FJsonObject& Info)
			{
				FString Kind;
				return Info.TryGetStringField(TEXT("category"), Kind) && Kind == Category && Available(Info, Year, Environment);
			});
		}
	};
}
