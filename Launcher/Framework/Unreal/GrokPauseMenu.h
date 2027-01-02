#pragma once
#include "CoreMinimal.h"
#include "GrokKeys.h"
#include "InputCoreTypes.h"

#include "Engine/Engine.h"
#include "Engine/World.h"
#include "GameFramework/GameUserSettings.h"
#include "GameFramework/PlayerController.h"
#include "InputCoreTypes.h"
#include "Kismet/KismetSystemLibrary.h"
#include "Misc/ConfigCacheIni.h"

// All menu geometry is relative to the centre of the game viewport.
namespace GrokMenu
{
    inline const FKey& InteractionKey() { return GrokKeys::Bound(EKeys::E); }
    inline const FKey& ContextKey() { return GrokKeys::Bound(EKeys::Tab); }
    inline const FKey& PauseKey() { return GrokKeys::Bound(EKeys::Escape); }
    enum Item { Mouse, Stick, Invert, Distance, ShoulderSide, Jog, Turn, Hints, Display, Controls, Restart, Exit, Defaults, Resume, Count };
    constexpr int Sliders = Display;
    struct Setting
    {
        const TCHAR* Label;
        const TCHAR* Key;
        int Min, Max, Step, DefaultValue;
    };
    // One internal unit is 0.25% of the new mouse baseline. The on-disk value
    // stays an absolute gain, so older profiles retain their exact physical speed.
    constexpr int MouseUnitsPerPercent = 4;
    constexpr float MouseUnitGain = .0012f;
    constexpr float MouseGain(int Units) { return Units * MouseUnitGain; }
    inline constexpr Setting Rows[Sliders] = {
        {TEXT("Mouse sensitivity"),TEXT("MouseSensitivity"),1,400*MouseUnitsPerPercent,1,100*MouseUnitsPerPercent},
        {TEXT("Stick sensitivity"),TEXT("StickSensitivity"),10,300,5,100},
        {TEXT("Invert vertical look"),TEXT("InvertVertical"),0,1,1,0},
        {TEXT("Camera distance"),TEXT("CameraDistance"),72,160,2,100},
        {TEXT("Camera shoulder"),TEXT("CameraShoulderRight"),0,1,1,1},
        {TEXT("Jog by default"),TEXT("JogByDefault"),0,1,1,0},
        {TEXT("Turn speed"),TEXT("TurnSpeed"),50,200,5,100},
        {TEXT("Show hints"),TEXT("ShowHints"),0,1,1,1}
    };
    constexpr int Canonical(int Index, int Value)
    {
        const auto& R = Rows[Index];
        if (Value <= R.Min) return R.Min;
        if (Value >= R.Max) return R.Max;
        return R.Min + ((Value-R.Min+R.Step/2)/R.Step)*R.Step;
    }
    constexpr int Offset(int Index)
    {
        return -180+Index*36+(Index>=Jog?27:0)+(Index>=Hints?27:0);
    }
    inline float ScaleFor(int W,int H) { return FMath::Min(W/860.f,H/640.f); }
    constexpr int Hit(float X,float Y,bool AllowExit)
    {
        if (X < -362 || X > 362) return -1;
        for (int I=0;I<=(AllowExit?Display:Display-1);++I)
            if (Y>=Offset(I)-16 && Y<=Offset(I)+16) return I;
        if (Y>=204 && Y<=244)
        {
            if (X<=-224) return Controls;
            if (X>=-216 && X<=-78) return Restart;
            if (X>=-70 && X<=68) return Exit;
            if (X>=76 && X<=214) return Defaults;
            if (X>=222) return Resume;
        }
        return -1;
    }
    static_assert(Hit(0,Offset(Mouse),true)==Mouse && Hit(0,Offset(Display),true)==Display);
    static_assert(Hit(0,224,false)==Exit && Hit(0,224,true)==Exit && Hit(290,224,false)==Resume);
    static_assert(MouseGain(Rows[Mouse].DefaultValue)==400*.0012f);
    static_assert(Canonical(Mouse,10)==10 && Canonical(Mouse,105)==105 && Canonical(Mouse,1601)==1600);
    static_assert(Rows[Stick].DefaultValue==100 && Rows[Stick].Step==5);
}
struct FGrokPauseMenu
{
    explicit FGrokPauseMenu(const TCHAR* Section) : Profile(Section) {}
    const TCHAR* Profile;
    int Values[GrokMenu::Sliders] = {};
    int Selected = GrokMenu::Mouse;
    int Page = GrokMenu::Resume;
    FVector2D Pointer = FVector2D(-10000,-10000);
    bool Open = false;
    bool Drag = false;
    bool Confirm = false;
    bool AllowExit = false;

    enum { Video=100, Check=101 };
    FIntPoint PreviousSize = FIntPoint::ZeroValue;
    int PreviousMode = 0;
    int Mode = 0;
    int Quality = -1;
    bool VSync = false;
    double Deadline = 0;
    FIntPoint Size = FIntPoint::ZeroValue;
    TArray<FIntPoint> Choices;
    void VideoStart();
    void VideoChange(int Direction);
    void VideoEnd(bool Keep);
    void Load();
    void Save() const;
    void Reset();
};

inline void FGrokPauseMenu::Reset()
{
    for (int I=0;I<GrokMenu::Sliders;I++) Values[I]=GrokMenu::Rows[I].DefaultValue;
}

inline void FGrokPauseMenu::Load()
{
    Reset();
    float Speed=GrokMenu::MouseGain(Values[GrokMenu::Mouse]);
    GConfig->GetFloat(Profile,TEXT("MouseSensitivity"),Speed,GGameUserSettingsIni);
    Values[GrokMenu::Mouse]=GrokMenu::Canonical(GrokMenu::Mouse,FMath::RoundToInt(Speed/GrokMenu::MouseUnitGain));
    UE_LOG(LogTemp,Display,TEXT("%s mouse sensitivity %.2f%% / gain %.9f"),Profile,Values[GrokMenu::Mouse]/float(GrokMenu::MouseUnitsPerPercent),GrokMenu::MouseGain(Values[GrokMenu::Mouse]));
    for (int I=1;I<GrokMenu::Sliders;I++)
    {
        GConfig->GetInt(Profile,GrokMenu::Rows[I].Key,Values[I],GGameUserSettingsIni);
        Values[I]=GrokMenu::Canonical(I,Values[I]);
    }
}

inline void FGrokPauseMenu::Save() const
{
    GConfig->SetFloat(Profile,TEXT("MouseSensitivity"),GrokMenu::MouseGain(Values[GrokMenu::Mouse]),GGameUserSettingsIni);
    for (int I=1;I<GrokMenu::Sliders;I++)
        GConfig->SetInt(Profile,GrokMenu::Rows[I].Key,Values[I],GGameUserSettingsIni);
    GConfig->Flush(false,GGameUserSettingsIni);
}

inline void FGrokPauseMenu::VideoStart()
{
    auto* Settings=GEngine->GetGameUserSettings();
    if (!Settings || !AllowExit) return;
    Mode=PreviousMode=int(Settings->GetFullscreenMode());
    Size=PreviousSize=Settings->GetScreenResolution();
    Quality=Settings->GetOverallScalabilityLevel();
    VSync=Settings->IsVSyncEnabled();
    Page=Video;
    Selected=0;
    VideoChange(0);
}

inline void FGrokPauseMenu::VideoChange(int Direction)
{
    if (Selected==0)
    {
        Mode=(Mode+Direction+3)%3;
        Choices.Reset();
        if (Mode==2) UKismetSystemLibrary::GetConvenientWindowedResolutions(Choices);
        else if (Mode==0) UKismetSystemLibrary::GetSupportedFullscreenResolutions(Choices);
        const FIntPoint Desktop=GEngine->GetGameUserSettings()->GetDesktopResolution();
        if (Mode==1) Size=Desktop;
        else if (Mode==PreviousMode) Size=PreviousSize;
        else if (Choices.Num()) Size=Choices.Last();
        if (Choices.IsEmpty() && Mode==2) Size=FIntPoint(Desktop.X*3/4,Desktop.Y*3/4);
        Choices.AddUnique(Size);
        Choices.Sort([](const FIntPoint& A,const FIntPoint& B){return A.X==B.X ? A.Y<B.Y : A.X<B.X;});
    }
    else if (Selected==1 && Mode!=1 && !Choices.IsEmpty())
        Size=Choices[(Choices.IndexOfByKey(Size)+Direction+Choices.Num())%Choices.Num()];
    else if (Selected==2) VSync=!VSync;
    else if (Selected==3) Quality=Quality<0 ? 2 : (Quality+Direction+5)%5;
}

inline void FGrokPauseMenu::VideoEnd(bool Keep)
{
    auto* Settings=GEngine->GetGameUserSettings();
    if (Keep)
    {
        Settings->ConfirmVideoMode();
        Settings->SetVSyncEnabled(VSync);
        if (Quality>=0 && Quality!=Settings->GetOverallScalabilityLevel()) Settings->SetOverallScalabilityLevel(Quality);
        Settings->ApplyNonResolutionSettings();
        Settings->SaveSettings();
    }
    else
    {
        Settings->SetFullscreenMode(EWindowMode::Type(PreviousMode));
        Settings->SetScreenResolution(PreviousSize);
        Settings->ApplyResolutionSettings(false);
    }
    Page=GrokMenu::Resume;
    Selected=GrokMenu::Display;
    Confirm=false;
}

inline bool GrokHandlePause(FGrokPauseMenu& M, UObject* Host, APlayerController* Player, float& ZoomScale,
    TFunctionRef<void(bool)> SetPaused, TFunctionRef<void()> ResetPositions)
{
    using namespace GrokMenu;
    auto Press=[Player](const FKey& Key){return Player->WasInputKeyJustPressed(Key);};
    const bool Toggle=Press(PauseKey())||Press(EKeys::Gamepad_Special_Right);
    if (!M.Open)
    {
        if (!Toggle) return false;
        M.Open=true;
        M.AllowExit=Host->GetWorld()->WorldType==EWorldType::Game && !GIsEditor;
        M.Selected=Mouse;
        M.Page=Resume;
        M.Drag=M.Confirm=false;
        SetPaused(true);
        M.Pointer=FVector2D::ZeroVector;
        return true;
    }
    auto Close=[&]()
    {
        M.Open=false;
        M.Save();
        SetPaused(false);
    };
    int32 W=0,H=0;
    Player->GetViewportSize(W,H);
    const float S=ScaleFor(W,H);
    float X=0,Y=0;
    const bool Cursor=S>0 && Player->GetMousePosition(X,Y);
    if (Cursor) { X=(X-W*.5f)/S; Y=(Y-H*.5f)/S; }
    const bool Click=Cursor && Press(EKeys::LeftMouseButton);
    const bool Moved=Cursor && (Click || !M.Pointer.Equals(FVector2D(X,Y),.1));
    if (Cursor) M.Pointer=FVector2D(X,Y);
    const bool Back=Toggle || Press(EKeys::Gamepad_FaceButton_Right) || Press(EKeys::RightMouseButton);
    const bool Select=Press(EKeys::Enter)||Press(EKeys::Gamepad_FaceButton_Bottom);
    const int Vertical=int(Press(GrokKeys::Bound(EKeys::Down))||Press(EKeys::Gamepad_DPad_Down))-int(Press(GrokKeys::Bound(EKeys::Up))||Press(EKeys::Gamepad_DPad_Up));
    const int Horizontal=int(Press(GrokKeys::Bound(EKeys::Right))||Press(EKeys::Gamepad_DPad_Right)||Press(EKeys::MouseScrollUp))
        -int(Press(GrokKeys::Bound(EKeys::Left))||Press(EKeys::Gamepad_DPad_Left)||Press(EKeys::MouseScrollDown));
    if (M.Page==Exit || M.Page==FGrokPauseMenu::Check)
    {
        const bool Testing=M.Page==FGrokPauseMenu::Check;
        const bool Expired=Testing && FPlatformTime::Seconds()>=M.Deadline;
        const bool Over=FMath::Abs(Y-53)<=24 && FMath::Abs(X)>=8 && FMath::Abs(X)<=210;
        if (Moved && Over) M.Confirm=X>0;
        if (Horizontal || Vertical) M.Confirm=!M.Confirm;
        if (Back || Expired || Select || (Click && Over))
        {
            const bool Yes=M.Confirm && !Back && !Expired;
            if (Testing) M.VideoEnd(Yes);
            else if (Yes)
            {
                Close();
                if (M.AllowExit) UKismetSystemLibrary::QuitGame(Host,Player,EQuitPreference::Quit,false);
#if WITH_EDITOR
                else if (Host->GetWorld()->WorldType==EWorldType::PIE)
                    Player->ConsoleCommand(TEXT("quit"));
#endif
            }
            else M.Page=Resume;
        }
        return true;
    }
    if (M.Page==Controls)
    {
        if (Back || Select || (Click && FMath::Abs(X)<=150 && FMath::Abs(Y-224)<=22)) M.Page=Resume;
        return true;
    }
    if (M.Page==FGrokPauseMenu::Video)
    {
        if (Back) { M.Page=Resume; M.Selected=Display; return true; }
        int Hover=-1;
        if (FMath::Abs(X)<=362)
            for (int I=0;I<4;++I) if (FMath::Abs(Y-(-145+I*62))<=26) Hover=I;
        if (FMath::Abs(Y-224)<=22 && FMath::Abs(X)<=362 && FMath::Abs(X)>8) Hover=X<0?4:5;
        if (Moved && Hover>=0) M.Selected=Hover;
        if (Vertical) M.Selected=(M.Selected+Vertical+6)%6;
        const bool Activate=Select || (Click && Hover>=0);
        if (M.Selected<4 && (Horizontal || Activate)) M.VideoChange(Horizontal ? Horizontal : (Click && X<0 ? -1:1));
        else if (M.Selected>=4 && Horizontal) M.Selected=M.Selected==4?5:4;
        else if (Activate && M.Selected==4) { M.Page=Resume; M.Selected=Display; }
        else if (Activate && M.Selected==5)
        {
            auto* Settings=GEngine->GetGameUserSettings();
            if (M.Size==M.PreviousSize && M.Mode==M.PreviousMode) M.VideoEnd(true);
            else
            {
                Settings->SetFullscreenMode(EWindowMode::Type(M.Mode));
                Settings->SetScreenResolution(M.Size);
                Settings->ApplyResolutionSettings(false);
                M.Page=FGrokPauseMenu::Check;
                M.Confirm=false;
                M.Deadline=FPlatformTime::Seconds()+15;
            }
        }
        return true;
    }
    if (Back) { Close(); return true; }
    const int Hover=Hit(X,Y,M.AllowExit);
    if (!M.Drag && Moved && Hover>=0) M.Selected=Hover;
    if (!M.Drag && (Vertical || (Horizontal && M.Selected>=Controls)))
    {
        const int Step=Vertical?Vertical:Horizontal;
        do { M.Selected=(M.Selected+Step+Count)%Count; }
        while (!M.AllowExit && M.Selected==Display);
        return true;
    }
    const int I=M.Selected;
    const bool Activate=Select || (Click && Hover==I);
    const int OldDistance=M.Values[Distance];
    if (I<Sliders)
    {
        const auto& Row=Rows[I];
        if (Row.Max==1)
        {
            if (Horizontal || Activate) M.Values[I]=1-M.Values[I];
        }
        else
        {
            if (Click && Hover==I && X>=-32) M.Drag=true;
            if (M.Drag && Cursor)
                M.Values[I]=Canonical(I,FMath::RoundToInt(Row.Min+(Row.Max-Row.Min)*FMath::Clamp((X+22.f)/290.f,0.f,1.f)));
            else if (Horizontal) M.Values[I]=Canonical(I,M.Values[I]+Horizontal*Row.Step);
        }
        if (Press(GrokKeys::Bound(EKeys::R))||Press(EKeys::Gamepad_FaceButton_Top)) M.Values[I]=Row.DefaultValue;
    }
    else if (Activate)
    {
        if (I==Resume || I==Restart)
        {
            Close();
            if (I==Restart) ResetPositions();
        }
        else if (I==Display) M.VideoStart();
        else if (I==Defaults) M.Reset();
        else { M.Page=I; M.Confirm=false; }
    }
    if (OldDistance!=M.Values[Distance]) ZoomScale=M.Values[Distance]*.01f;
    if (!Player->IsInputKeyDown(EKeys::LeftMouseButton)) M.Drag=false;
    return true;
}

template<class TLabel, class TBox, class TButton, class TGuide>
inline void GrokDrawPause(const FGrokPauseMenu& M, float W, float H, const FString& RoomTitle,
    const TCHAR* PauseTitle, const TCHAR* ExitTitle, const FKey& Interaction,
    TLabel Label, TBox Box, TButton Button, TGuide Guide,
    FLinearColor Ink, FLinearColor Charcoal, FLinearColor Focus, FLinearColor Ivory, FLinearColor Dust, FLinearColor Amber)
{
    const float CX=W*.5f, CY=H*.5f;
    Box(-CX,-CY,W,H,{.005f,.01f,.016f,.56f});
    if (M.Page==GrokMenu::Exit || M.Page==FGrokPauseMenu::Check)
    {
        const bool Check=M.Page==FGrokPauseMenu::Check;
        Box(-248,-112,496,224,Ink);
        Box(-248,-112,496,3,Amber);
        Label(Check?TEXT("Keep these display settings?"):ExitTitle,0,-62,Ivory,1.45f,.5f);
        Label(Check?FString::Printf(TEXT("Reverting in %d seconds"),FMath::Max(0,FMath::CeilToInt(float(M.Deadline-FPlatformTime::Seconds())))):FString(TEXT("Settings will be saved. This session will end.")),0,-15,Dust,1.f,.5f);
        Button(Check?TEXT("Revert"):TEXT("Cancel"),-109,53,202,!M.Confirm);
        Button(Check?TEXT("Keep"):TEXT("Quit"),109,53,202,M.Confirm);
        return;
    }
    const bool Controls=M.Page==GrokMenu::Controls;
    const bool Video=M.Page==FGrokPauseMenu::Video;
    Box(-398,-299,796,598,Ink);
    Box(-398,-299,796,3,Amber);
    Box(-362,-263,6,26,Amber);
    Label(Controls?TEXT("Controls"):Video?TEXT("Display"):PauseTitle,-338,-250,Ivory,1.6f);
    Label(RoomTitle,358,-250,Dust,.9f,1.f);
    if (Controls)
    {
        Guide(-325,-197,235);
        const FKey Key=Interaction;
        if(Key.IsValid())
        {
            Label(TEXT("Interact"),-325,37,Ivory);
            Label(Key.GetDisplayName().ToString(),-90,37,Dust);
        }
        Button(TEXT("Back"),0,224,300,true);
    }
    else if (Video)
    {
        const TCHAR* Modes[]={TEXT("Fullscreen"),TEXT("Borderless"),TEXT("Windowed")};
        const TCHAR* Presets[]={TEXT("Low"),TEXT("Medium"),TEXT("High"),TEXT("Epic"),TEXT("Cinematic")};
        const TCHAR* Fields[]={TEXT("Window mode"),TEXT("Resolution"),TEXT("Vertical sync"),TEXT("Graphics quality")};
        const FString Values[]={Modes[M.Mode],M.Mode==1?FString(TEXT("Desktop")):FString::Printf(TEXT("%d x %d"),M.Size.X,M.Size.Y),
            M.VSync?TEXT("On"):TEXT("Off"),M.Quality>=0 && M.Quality<5?Presets[M.Quality]:TEXT("Custom")};
        Label(TEXT("VIDEO OUTPUT"),-362,-205,Amber,.88f);
        for(int I=0;I<4;I++)
        {
            const int Y=-145+I*62;
            const bool Fixed=I==1 && M.Mode==1;
            Box(-362,Y-26,724,52,M.Selected==I?Focus:Charcoal);
            Label(Fields[I],-342,Y,Fixed?Dust:Ivory);
            Label(Values[I],157,Y,Fixed?Dust:Amber,1.06f,.5f);
            if (!Fixed) {Label(TEXT("<"),-18,Y,Dust); Label(TEXT(">"),331,Y,Dust);}
        }
        Label(TEXT("Click the left or right half of a row to change its value."),-362,110,Dust);
        Label(TEXT("Confirm a new screen mode within 15 seconds to keep it."),-362,141,Dust);
        Button(TEXT("Cancel"),-185,224,354,M.Selected==4);
        Button(TEXT("Apply"),185,224,354,M.Selected==5);
    }
    else
    {
        Label(TEXT("CAMERA"),-362,-211,Amber,.86f);
        Label(TEXT("MOVEMENT"),-362,GrokMenu::Offset(GrokMenu::Jog)-32,Amber,.86f);
        Label(TEXT("INTERFACE"),-362,GrokMenu::Offset(GrokMenu::Hints)-32,Amber,.86f);
        for (int I=0;I<=GrokMenu::Display;++I)
        {
            const int Y=GrokMenu::Offset(I);
            const bool Sel=M.Selected==I;
            Box(-362,Y-16,724,32,Sel?Focus:Charcoal);
            if (Sel) Box(-362,Y-16,3,32,Amber);
            if (I==GrokMenu::Display)
            {
                Label(TEXT("Display settings"),-343,Y,Ivory);
                Label(M.AllowExit?TEXT("Video  >"):TEXT("Standalone only"),343,Y,Dust,1.f,1.f);
                continue;
            }
            const auto& R=GrokMenu::Rows[I];
            Label(R.Label,-343,Y,Ivory);
            if (I==GrokMenu::ShoulderSide)
                Label(M.Values[I]?TEXT("Right"):TEXT("Left"),343,Y,Amber,1.f,1.f);
            else if (R.Max==1)
                Label(M.Values[I]?TEXT("On"):TEXT("Off"),343,Y,M.Values[I]?Amber:Dust,1.f,1.f);
            else
            {
                const float Fill=290.f*(M.Values[I]-R.Min)/(R.Max-R.Min);
                Box(-22,Y-2,290,4,{.18f,.2f,.21f,1});
                Box(-22,Y-2,Fill,4,Sel?Amber:Dust);
                Box(-26+Fill,Y-8,8,16,Ivory);
                const int Units=I==GrokMenu::Mouse?GrokMenu::MouseUnitsPerPercent:1;
                const int Fraction=M.Values[I]%Units;
                const FString Percent=Fraction
                    ? FString::Printf(TEXT("%d.%02d%%"),M.Values[I]/Units,Fraction*100/Units)
                    : FString::Printf(TEXT("%d%%"),M.Values[I]/Units);
                Label(Percent,343,Y,Sel?Amber:Ivory,Fraction?.89f:1.f,1.f);
            }
        }
        const TCHAR* Actions[]={TEXT("Controls"),TEXT("Restart"),TEXT("Quit"),TEXT("Defaults"),TEXT("Resume")};
        for (int I=0;I<5;I++)
            Button(Actions[I],-293+146*I,224,138,M.Selected==I+GrokMenu::Controls);
    }
    Label(Controls?TEXT("Esc / B    Back"):Video?TEXT("Arrows / D-pad    Adjust       Enter / A    Select       Esc / B    Cancel"):
          TEXT("Arrows / D-pad    Adjust      Enter / A    Select      R / Y    Reset row      Esc / B    Resume"),0,272,Dust,.89f,.5f);
}
