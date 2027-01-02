#pragma once

// Runtime module for standalone Unreal games. The mailbox matches StationRemote.cs.
#include "CoreMinimal.h"
#include "Modules/ModuleManager.h"
#include "Engine/World.h"
#include "Engine/GameViewportClient.h"
#include "GameFramework/PlayerController.h"
#include "Framework/Application/SlateApplication.h"
#include "InputKeyEventArgs.h"
#include "Misc/CommandLine.h"
#include "Misc/FileHelper.h"
#include "HAL/FileManager.h"
#include "HAL/IConsoleManager.h"
#include "UnrealClient.h"
#include "AudioDevice.h"
#include "ISubmixBufferListener.h"
#include "Sound/SoundSubmix.h"
#include "Sound/SoundBase.h"
#include "Components/AudioComponent.h"
#include "UObject/UObjectIterator.h"
#include "Misc/App.h"
#include "Misc/CoreDelegates.h"
#include "Misc/Paths.h"
#include "Misc/ScopeLock.h"
#include "Serialization/Archive.h"

namespace StationRemote
{
inline FString Directory()
{
    const TCHAR* Cursor = FCommandLine::Get();
    FString Token;
    while (FParse::Token(Cursor, Token, false))
    {
        if (Token.Equals(TEXT("-stationRemote"), ESearchCase::IgnoreCase))
        {
            if (FParse::Token(Cursor, Token, false) && !Token.IsEmpty() && !Token.StartsWith(TEXT("-")))
                return FPaths::ConvertRelativePathToFull(Token);
            break;
        }
    }
    return {};
}

inline bool Enabled()
{
    static const bool Active = !Directory().IsEmpty();
    return Active;
}

// Copies the main submix to a 32-bit float stereo WAV. Float keeps overs above full scale.
class FAudioTap final : public ISubmixBufferListener
{
    mutable FCriticalSection Lock;
    TUniquePtr<FArchive> File;
    FString Path, Name = TEXT("StationRemote");
    int64 Frames = 0;
    int32 Rate = 48000;
    bool Open = true;
    TArray<float> Stereo;

    void Header()
    {
        const uint32 Bytes = uint32(FMath::Min<int64>(Frames*8, 0xFFFFFF00LL));
        auto Tag=[this](const char* T){ File->Serialize(const_cast<char*>(T),4); };
        auto U32=[this](uint32 V){ File->Serialize(&V,4); };
        auto U16=[this](uint16 V){ File->Serialize(&V,2); };
        File->Seek(0);
        Tag("RIFF"); U32(36+Bytes); Tag("WAVE"); Tag("fmt "); U32(16);
        U16(3); U16(2); U32(Rate); U32(Rate*8); U16(8); U16(32);
        Tag("data"); U32(Bytes);
        File->Seek(44+Frames*8);
    }
public:
    FAudioTap(const FString& InPath,int32 InRate):Path(InPath),Rate(InRate>0?InRate:48000)
    {
        File.Reset(IFileManager::Get().CreateFileWriter(*Path,FILEWRITE_AllowRead));
        if (File) Header();
    }
    bool IsOpen() const { FScopeLock L(&Lock); return File.IsValid(); }
    double Seconds() const { FScopeLock L(&Lock); return double(Frames)/Rate; }
    void Flush() { FScopeLock L(&Lock); if (File) { Header(); File->Flush(); } }
    void Close()
    {
        FScopeLock L(&Lock);
        Open=false;
        if (File) { Header(); File->Close(); File.Reset(); }
    }
    void OnNewSubmixBuffer(const USoundSubmix*,float* Data,int32 NumSamples,int32 Channels,const int32 SampleRate,double) override
    {
        if (!Data || Channels<=0 || NumSamples<=0) return;
        {
            FScopeLock L(&Lock);
            if (Open && File && Frames*8<0xF0000000LL)
            {
                if (Frames==0 && SampleRate>0) Rate=SampleRate;
                const int32 Count=NumSamples/Channels;
                Stereo.SetNumUninitialized(Count*2);
                for (int32 I=0;I<Count;++I)
                {
                    const float* F=Data+I*Channels;
                    float Left=F[0], Right=Channels>1?F[1]:F[0];
                    // Fold surround layouts (FL FR FC LFE BL BR ...) into stereo.
                    if (Channels>=6)
                    {
                        Left+=0.707f*F[2]; Right+=0.707f*F[2];
                        for (int32 C=4;C+1<Channels;C+=2) { Left+=0.707f*F[C]; Right+=0.707f*F[C+1]; }
                    }
                    Stereo[I*2]=Left; Stereo[I*2+1]=Right;
                }
                File->Serialize(Stereo.GetData(),int64(Count)*8);
                Frames+=Count;
            }
        }
        // The speakers stay silent even after the capture is closed.
        FMemory::Memzero(Data,sizeof(float)*NumSamples);
    }
    bool IsRenderingAudio() const override { return true; }
    const FString& GetListenerName() const override { return Name; }
};

class FGameModule final : public FDefaultGameModuleImpl
{
    TSharedPtr<FAudioTap,ESPMode::ThreadSafe> Tap;
    FDelegateHandle ExitHandle;
    bool Listening=false, Started=false;
    int32 Batch=0;
    double NextFlush=0, NextScan=0;
    TSet<TWeakObjectPtr<UAudioComponent>> Playing;

    void Mark(const TCHAR* Kind,FString Detail)
    {
        if (!Listening) return;
        Detail.ReplaceInline(TEXT("\t"),TEXT(" "));
        Detail.ReplaceInline(TEXT("\r"),TEXT(""));
        Detail.ReplaceInline(TEXT("\n"),TEXT(" | "));
        const FString Row=FString::Printf(TEXT("%.3f\t%s\t%d\t%s\n"),Tap?Tap->Seconds():0.0,Kind,Batch,*Detail.TrimStartAndEnd());
        FFileHelper::SaveStringToFile(Row,*(Dir/TEXT("audio-timeline.tsv")),FFileHelper::EEncodingOptions::ForceUTF8WithoutBOM,
            &IFileManager::Get(),FILEWRITE_Append);
    }

    void Listen(UWorld* World)
    {
        if (!Listening) return;
        const double Now=FPlatformTime::Seconds();
        if (!Started)
        {
            Started=true;
            FAudioDevice* Device=World->GetAudioDeviceRaw();
            if (!Device) { Mark(TEXT("off"),TEXT("no audio device")); Listening=false; return; }
            Tap=MakeShared<FAudioTap,ESPMode::ThreadSafe>(Dir/TEXT("audio.wav"),int32(Device->GetSampleRate()));
            if (!Tap->IsOpen()) { Mark(TEXT("off"),TEXT("cannot write audio.wav")); Tap.Reset(); Listening=false; return; }
            Device->RegisterSubmixBufferListener(Tap.ToSharedRef(),Device->GetMainSubmixObject());
            Mark(TEXT("start"),FString::Printf(TEXT("unreal %s"),FApp::GetProjectName()));
        }
        if (!Tap) return;
        if (Now>=NextFlush) { Tap->Flush(); NextFlush=Now+1.0; }
        if (Now>=NextScan)
        {
            NextScan=Now+0.05;
            TSet<TWeakObjectPtr<UAudioComponent>> Seen;
            for (TObjectIterator<UAudioComponent> It;It;++It)
            {
                UAudioComponent* C=*It;
                if (!IsValid(C) || C->GetWorld()!=World || !C->Sound || !C->IsPlaying()) continue;
                Seen.Add(C);
                if (!Playing.Contains(C)) Mark(TEXT("sound"),C->Sound->GetName());
            }
            Playing=MoveTemp(Seen);
        }
    }

    void StopListening()
    {
        if (!Tap || !Listening) return;
        Mark(TEXT("end"),TEXT(""));
        Tap->Close();
        Listening=false;
    }

    FString Dir, Capture;
    TArray<FString> Lines;
    int32 Next = 0;
    bool Busy = false;
    double Until = 0;
    FVector2D Delta = FVector2D::ZeroVector;
    TArray<FKey> Held;
    TWeakObjectPtr<APlayerController> Player;
    FDelegateHandle Handle;

    static FKey Resolve(FString Name)
    {
        static const TMap<FString,FKey> Alias = {
            {TEXT("!l"),EKeys::LeftMouseButton},{TEXT("!r"),EKeys::RightMouseButton},
            {TEXT("space"),EKeys::SpaceBar},{TEXT("leftarrow"),EKeys::Left},
            {TEXT("rightarrow"),EKeys::Right},{TEXT("uparrow"),EKeys::Up},{TEXT("downarrow"),EKeys::Down},
            {TEXT("leftctrl"),EKeys::LeftControl},{TEXT("rightctrl"),EKeys::RightControl},
            {TEXT("backquote"),EKeys::Tilde},{TEXT("equals"),EKeys::Equals},
            {TEXT("quote"),EKeys::Apostrophe},{TEXT("leftbracket"),EKeys::LeftBracket},
            {TEXT("rightbracket"),EKeys::RightBracket},{TEXT("backslash"),EKeys::Backslash}
        };
        Name.ToLowerInline();
        if (const FKey* Key = Alias.Find(Name)) return *Key;
        if (Name.StartsWith(TEXT("digit"))) Name.RightChopInline(5);
        if (Name.Len()==1 && FChar::IsDigit(Name[0]) && Name[0]<=TEXT('9'))
        {
            static const FKey Digits[]={EKeys::Zero,EKeys::One,EKeys::Two,EKeys::Three,EKeys::Four,
                EKeys::Five,EKeys::Six,EKeys::Seven,EKeys::Eight,EKeys::Nine};
            return Digits[Name[0]-TEXT('0')];
        }
        const FKey Key{FName(*Name)};
        return Key.IsValid() && !Key.IsAnalog() ? Key : EKeys::Invalid;
    }

    static void Edge(APlayerController& PC, FKey Key, bool Down)
    {
        // Give Slate menus and input preprocessors the same first refusal as a real key.
        if (!Key.IsMouseButton() && FSlateApplication::IsInitialized())
        {
            FSlateApplication& Slate = FSlateApplication::Get();
            const FKeyEvent Event(Key,FModifierKeysState(),0,false,0,0);
            if (Down && Slate.ProcessKeyDownEvent(Event)) return;
            if (!Down) Slate.ProcessKeyUpEvent(Event);
        }
        PC.InputKey(FInputKeyEventArgs::CreateSimulated(Key,Down?IE_Pressed:IE_Released,Down?1.f:0.f));
    }

    void Apply(APlayerController& PC,const TArray<FKey>& Keys)
    {
        for (const auto& K : Held) if (!Keys.Contains(K)) Edge(PC,K,false);
        for (const auto& K : Keys) if (!Held.Contains(K)) Edge(PC,K,true);
        Held=Keys;
    }

    void Finish(APlayerController& PC,const FString& Result)
    {
        Apply(PC,{});
        if (Tap) Tap->Flush();
        Mark(TEXT("done"),Result);
        Lines.Reset(); Next=0; Until=0; Busy=false; Delta=FVector2D::ZeroVector; Capture.Reset();
        const FString Tmp=Dir/TEXT("done.tmp");
        if (FFileHelper::SaveStringToFile(Result,*Tmp,FFileHelper::EEncodingOptions::ForceUTF8WithoutBOM))
            IFileManager::Get().Move(*(Dir/TEXT("done.txt")),*Tmp,true);
    }

    void Tick(UWorld* World,ELevelTick,float)
    {
        if (!World || World->WorldType!=EWorldType::Game || !World->GetGameViewport()) return;
        Listen(World);
        APlayerController* PC=World->GetFirstPlayerController();
        if (!PC || !PC->IsLocalController() || !PC->PlayerInput) return;
        if (Player.Get()!=PC) { Player=PC; Held.Reset(); }
        auto& Files=IFileManager::Get();
        if (!Capture.IsEmpty())
        {
            if (FScreenshotRequest::IsScreenshotRequested()) return;
            if (Files.FileSize(*Capture)<=0) return Finish(*PC,TEXT("error capture failed"));
            Capture.Reset();
        }
        if (!Busy)
        {
            const FString Input=Dir/TEXT("input.txt");
            if (!Files.FileExists(*Input)) return;
            FString Text;
            if (!FFileHelper::LoadFileToString(Text,*Input) || !Files.Delete(*Input,true)) return;
            Files.Delete(*(Dir/TEXT("done.txt")));
            Text.ParseIntoArrayLines(Lines,true);
            Busy=true;
            ++Batch;
            Mark(TEXT("batch"),Text);
        }
        const double Now=FPlatformTime::Seconds();
        if (Now>=Until)
        {
            TArray<FString> Words;
            while (Next<Lines.Num() && Words.IsEmpty()) Lines[Next++].ParseIntoArrayWS(Words);
            Delta=FVector2D::ZeroVector;
            if (Words.IsEmpty())
                return Finish(*PC,FString::Printf(TEXT("ok paused=%d at=%s view=%s"),
                    World->IsPaused(),*PC->PlayerCameraManager->GetCameraLocation().ToString(),
                    *PC->PlayerCameraManager->GetCameraRotation().ToString()));
            if (Words[0]==TEXT("quit"))
            {
                StopListening();
                Finish(*PC,TEXT("ok quit"));
                FPlatformMisc::RequestExit(false);
                return;
            }
            if (Words[0]==TEXT("shot"))
            {
                Apply(*PC,{});
                const FString Stem=Words.Num()>1?FPaths::GetBaseFilename(Words[1]):TEXT("shot");
                if (Stem.IsEmpty() || Stem.Contains(TEXT(":")) || Stem.Contains(TEXT("\\")) || Stem.Contains(TEXT("/")))
                    return Finish(*PC,TEXT("error invalid shot name"));
                Capture=Dir/(Stem+TEXT(".png"));
                if (Files.FileExists(*Capture) && !Files.Delete(*Capture,true)) return Finish(*PC,TEXT("error capture busy"));
                Mark(TEXT("shot"),Stem+TEXT(".png"));
                FScreenshotRequest::RequestScreenshot(Capture,true,false);
                return;
            }
            double Seconds=0;
            if (!LexTryParseString(Seconds,*Words[0]) || !FMath::IsFinite(Seconds) || Seconds<0)
                return Finish(*PC,TEXT("error invalid duration"));
            TArray<FKey> Keys;
            for (int32 I=1;I<Words.Num();++I)
            {
                if (Words[I].StartsWith(TEXT("+"))) continue; // Expected sound, read by the report.
                if (Words[I].StartsWith(TEXT("~")))
                {
                    FString X,Y;
                    if (!Words[I].Mid(1).Split(TEXT(","),&X,&Y) ||
                        !LexTryParseString(Delta.X,*X) || !LexTryParseString(Delta.Y,*Y) || Delta.ContainsNaN())
                        return Finish(*PC,TEXT("error invalid mouse delta"));
                }
                else
                {
                    const FKey K=Resolve(Words[I]);
                    if (!K.IsValid()) return Finish(*PC,TEXT("error unknown key ")+Words[I]);
                    Keys.AddUnique(K);
                }
            }
            Mark(TEXT("input"),Lines[Next-1]);
            Apply(*PC,Keys);
            Until=Now+Seconds;
        }
        if (Delta.X) PC->InputKey(FInputKeyEventArgs::CreateSimulated(EKeys::MouseX,IE_Axis,float(Delta.X),1));
        if (Delta.Y) PC->InputKey(FInputKeyEventArgs::CreateSimulated(EKeys::MouseY,IE_Axis,float(Delta.Y),1));
    }

public:
    void StartupModule() override
    {
        if (!Enabled()) return;
        Dir=Directory();
        IFileManager::Get().MakeDirectory(*Dir,true);
        if (auto* Idle=IConsoleManager::Get().FindConsoleVariable(TEXT("t.IdleWhenNotForeground")))
            Idle->Set(0,ECVF_SetByCommandline);
        Handle=FWorldDelegates::OnWorldTickStart.AddRaw(this,&FGameModule::Tick);
#if !UE_BUILD_SHIPPING
        // -muteaudio silences the speakers after the main submix, from the first buffer.
        if (FApp::IsAudioMuted())
        {
            Listening=true;
            IFileManager::Get().Delete(*(Dir/TEXT("audio-timeline.tsv")));
            if (auto* App=IConsoleManager::Get().FindConsoleVariable(TEXT("au.DisableAppVolume")))
                App->Set(1,ECVF_SetByCommandline);
            ExitHandle=FCoreDelegates::OnEnginePreExit.AddRaw(this,&FGameModule::StopListening);
        }
#endif
    }
    void ShutdownModule() override
    {
        if (Handle.IsValid()) FWorldDelegates::OnWorldTickStart.Remove(Handle);
        if (ExitHandle.IsValid()) FCoreDelegates::OnEnginePreExit.Remove(ExitHandle);
        StopListening();
    }
};
}
