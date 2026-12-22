# -*- coding: utf-8 -*-
"""Smoke-check Perfect Motion hub assets (no level rebuild)."""
import unreal

CHECKS = [
    ("body", "/Game/PerfectMotion/Character/Orlando/SKM_MHC_Base_Homme_BodyMesh.SKM_MHC_Base_Homme_BodyMesh"),
    ("face", "/Game/PerfectMotion/Character/Orlando/SKM_MHC_Base_Homme_FaceMesh.SKM_MHC_Base_Homme_FaceMesh"),
    ("outfit", "/Game/PerfectMotion/Clothing/MHC_Base_Homme_Outfits.MHC_Base_Homme_Outfits"),
    ("fallback", "/Game/PerfectMotion/Character/Orlando/Orlando_rig_UE5/SkeletalMeshes/Orlando_00_Body.Orlando_00_Body"),
    ("idle", "/MetaHumanCharacter/Optional/Animation/UEFNAnimPreset/Locomotion/AS_MH_Neutral_Stand_Idle_Loop.AS_MH_Neutral_Stand_Idle_Loop"),
    ("walk", "/MetaHumanCharacter/Optional/Animation/UEFNAnimPreset/Locomotion/AS_MH_Neutral_Walk_Loop_F.AS_MH_Neutral_Walk_Loop_F"),
    ("run", "/MetaHumanCharacter/Optional/Animation/UEFNAnimPreset/Locomotion/AS_MH_Neutral_Run_Loop_F.AS_MH_Neutral_Run_Loop_F"),
    ("car_body", "/GrokGarage/Vehicles/La_Vieille/SM_LaVieille_Body.SM_LaVieille_Body"),
    ("car_fl", "/GrokGarage/Vehicles/La_Vieille/SM_LaVieille_Wheel_FL.SM_LaVieille_Wheel_FL"),
    ("level", "/Game/PerfectMotion/Lvl_PerfectMotion.Lvl_PerfectMotion"),
]

GM = "/Script/PerfectMotion.PerfectMotionGameMode"


def main():
    ok = 0
    bad = 0
    for name, path in CHECKS:
        asset = unreal.EditorAssetLibrary.load_asset(path)
        if asset:
            unreal.log(f"PM OK {name}: {path}")
            ok += 1
        else:
            unreal.log_error(f"PM MISSING {name}: {path}")
            bad += 1

    gm = unreal.load_class(None, GM)
    if gm:
        unreal.log(f"PM OK GameMode class: {gm.get_name()}")
        ok += 1
    else:
        unreal.log_error(f"PM MISSING GameMode: {GM}")
        bad += 1

    unreal.log(f"PM validate: {ok} ok, {bad} missing")
    if bad:
        unreal.log_error("PM validate FAILED")
    else:
        unreal.log("PM validate PASSED — Play Lvl_PerfectMotion")


if __name__ == "__main__":
    main()
