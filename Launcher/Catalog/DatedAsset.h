#pragma once

#include "CoreMinimal.h"
#include "Dom/JsonObject.h"
#include "Misc/App.h"
#include "Misc/FileHelper.h"
#include "Misc/SecureHash.h"
#include "Serialization/JsonSerializer.h"

// Both adapters filter the manifest before reading the potentially large binary.
namespace StudioAssets
{
	struct FPin
	{
		FString Id, Group, JsonSha1, GlbSha1;
	};

	// Both the editor and packaged game use only this production's installed set.
	// No directory scan: an abandoned revision or a stray file is never a candidate.
	inline TArray<FPin> Selected(const FString& Group)
	{
		FString Json, Schema, Project;
		TSharedPtr<FJsonObject> List;
		const TArray<TSharedPtr<FJsonValue>>* Rows = nullptr;
		if (!FFileHelper::LoadFileToString(Json, *(FPaths::ProjectDir() / TEXT("CatalogueSelection.json"))) ||
			!FJsonSerializer::Deserialize(TJsonReaderFactory<>::Create(Json), List) || !List ||
			!List->TryGetStringField(TEXT("schema"), Schema) || Schema != TEXT("grok.project.selection/1") ||
			!List->TryGetStringField(TEXT("project"), Project) || Project != FApp::GetProjectName() ||
			!List->TryGetArrayField(TEXT("assets"), Rows))
		{
			UE_LOG(LogTemp, Warning, TEXT("Missing or invalid project Catalogue selection"));
			return {};
		}
		auto Digest = [](const FString& Value)
		{
			if (Value.Len() != 40) { return false; }
			for (TCHAR Ch : Value) { if (!FChar::IsHexDigit(Ch)) { return false; } }
			return true;
		};
		TSet<FString> Seen;
		TArray<FPin> Pins;
		for (const auto& Value : *Rows)
		{
			const TSharedPtr<FJsonObject>* Row = nullptr;
			FPin Pin;
			if (!Value->TryGetObject(Row) || !(*Row)->TryGetStringField(TEXT("group"), Pin.Group) ||
				(Pin.Group != TEXT("Fleet") && Pin.Group != TEXT("Arsenal")) ||
				!(*Row)->TryGetStringField(TEXT("id"), Pin.Id) || Pin.Id.IsEmpty() || Seen.Contains(Pin.Id) ||
				!(*Row)->TryGetStringField(TEXT("glbSha1"), Pin.GlbSha1) || !Digest(Pin.GlbSha1) ||
				!(*Row)->TryGetStringField(TEXT("jsonSha1"), Pin.JsonSha1) || !Digest(Pin.JsonSha1)) { return {}; }
			for (TCHAR Ch : Pin.Id)
				if (!FChar::IsAlnum(Ch) && Ch != '-' && Ch != '_') { return {}; }
			Seen.Add(Pin.Id);
			if (Pin.Group == Group) { Pins.Add(MoveTemp(Pin)); }
		}
		Pins.Sort([](const FPin& A, const FPin& B) { return A.Id < B.Id; });
		return Pins;
	}

	inline bool Available(const FJsonObject& Doc, int32 Year)
	{
		double From = 0, Until = 0;
		if (!Doc.TryGetNumberField(TEXT("availableFromYear"), From) || From < 2030 || From > 2050 ||
			From != FMath::FloorToDouble(From) || Year < From) { return false; }
		if (!Doc.HasField(TEXT("retiredYear")) || Doc.HasTypedField<EJson::Null>(TEXT("retiredYear"))) { return true; }
		return Doc.TryGetNumberField(TEXT("retiredYear"), Until) && Until == FMath::FloorToDouble(Until)
			&& Until <= 2060 && Year < Until;
	}

	struct FPair
	{
		FString Id, Name;
		TSharedPtr<FJsonObject> Doc;
		TArray<uint8> Bytes;

		bool Read(const FPin& Pin, const FString& Contract, TFunctionRef<bool(const FJsonObject&)> Accept)
		{
			const FString Base = FPaths::ProjectContentDir() / Pin.Group / Pin.JsonSha1 / Pin.Id;
			TArray<uint8> Raw;
			if (!FFileHelper::LoadFileToArray(Raw, *(Base + TEXT(".json"))) || Raw.IsEmpty() ||
				!FSHA1::HashBuffer(Raw.GetData(), Raw.Num()).ToString().Equals(Pin.JsonSha1, ESearchCase::IgnoreCase))
			{
				UE_LOG(LogTemp, Warning, TEXT("Missing or changed approved companion for %s"), *Pin.Id);
				return false;
			}
			FString Json, Schema, Glb, Companion, Digest;
			FFileHelper::BufferToString(Json, Raw.GetData(), Raw.Num());
			const TSharedPtr<FJsonObject>* Asset = nullptr;
			const TSharedPtr<FJsonObject>* Provenance = nullptr;
			const TSharedPtr<FJsonObject>* Output = nullptr;
			FString File;
			double Length = 0;
			if (!FJsonSerializer::Deserialize(TJsonReaderFactory<>::Create(Json), Doc) || !Doc ||
				!Doc->TryGetStringField(TEXT("schema"), Schema) || Schema != Contract ||
				!Doc->TryGetStringField(TEXT("id"), Id) || Id != Pin.Id ||
				!Doc->TryGetStringField(TEXT("name"), Name) || Name.TrimStartAndEnd().IsEmpty() ||
				!Accept(*Doc) || !Doc->TryGetObjectField(TEXT("asset"), Asset) ||
				!(*Asset)->TryGetStringField(TEXT("glb"), Glb) || Glb != Id + TEXT(".glb") ||
				!(*Asset)->TryGetStringField(TEXT("provenance"), Companion) || Companion != Id + TEXT(".json") ||
				!(*Asset)->TryGetStringField(TEXT("sha1"), Digest) || !Digest.Equals(Pin.GlbSha1, ESearchCase::IgnoreCase) ||
				!Doc->TryGetObjectField(TEXT("provenance"), Provenance) ||
				!(*Provenance)->TryGetObjectField(TEXT("output"), Output) ||
				!(*Output)->TryGetStringField(TEXT("filename"), File) || File != Glb ||
				!(*Output)->TryGetNumberField(TEXT("bytes"), Length)) { return false; }
			const FString Path = Base + TEXT(".glb");
			const int64 Size = IFileManager::Get().FileSize(*Path);
			return Size >= 28 && Size == Length && Size <= 32 * 1024 * 1024 && FFileHelper::LoadFileToArray(Bytes, *Path)
				&& Bytes.Num() == Size && !FMemory::Memcmp(Bytes.GetData(), "glTF", 4)
				&& FSHA1::HashBuffer(Bytes.GetData(), Bytes.Num()).ToString().Equals(Digest, ESearchCase::IgnoreCase);
		}
	};
}
