# -*- coding: utf-8 -*-
"""
Import corps exporté Orlando + tenue Unreal de base (MHC Outfits) into /Game/PerfectMotion.
Fallback: Orlando_rig_UE5.glb si les FBX MH manquent.
"""
import unreal
import os

PROJECT = unreal.Paths.project_dir()
RAW = os.path.join(PROJECT, "Content", "PerfectMotion", "Raw")
DEST_CHAR = "/Game/PerfectMotion/Character/Orlando"
DEST_CLOTH = "/Game/PerfectMotion/Clothing"


def ensure_dir(path: str):
    if not unreal.EditorAssetLibrary.does_directory_exist(path):
        unreal.EditorAssetLibrary.make_directory(path)


def import_file(src: str, dest_path: str, asset_name: str):
    ensure_dir(dest_path)
    full = f"{dest_path}/{asset_name}"
    if unreal.EditorAssetLibrary.does_asset_exist(full):
        unreal.log(f"PM already: {full}")
        return full
    if not os.path.isfile(src):
        unreal.log_error(f"PM missing file: {src}")
        return None

    task = unreal.AssetImportTask()
    task.filename = src
    task.destination_path = dest_path
    task.destination_name = asset_name
    task.replace_existing = True
    task.automated = True
    task.save = True

    lower = src.lower()
    if lower.endswith(".fbx"):
        options = unreal.FbxImportUI()
        options.import_mesh = True
        options.import_as_skeletal = True
        options.import_animations = False
        options.import_materials = True
        options.import_textures = True
        options.skeletal_mesh_import_data.import_uniform_scale = 1.0
        task.options = options
        unreal.AssetToolsHelpers.get_asset_tools().import_asset_tasks([task])
    else:
        try:
            factory = unreal.InterchangeManager.get_interchange_manager_scripted()
            source_data = unreal.InterchangeManager.create_source_data(src)
            params = unreal.ImportAssetParameters()
            params.is_automated = True
            factory.import_asset(dest_path, source_data, params)
        except Exception as e:
            unreal.log_warning(f"PM Interchange failed ({e}), AssetTools fallback")
            unreal.AssetToolsHelpers.get_asset_tools().import_asset_tasks([task])

    if unreal.EditorAssetLibrary.does_asset_exist(full):
        unreal.log(f"PM imported {full}")
        return full
    assets = unreal.EditorAssetLibrary.list_assets(dest_path, recursive=True)
    unreal.log_warning(f"PM expected {full}; folder={assets}")
    return full if unreal.EditorAssetLibrary.does_asset_exist(full) else None


def main():
    ensure_dir("/Game/PerfectMotion")
    ensure_dir(DEST_CHAR)
    ensure_dir(DEST_CLOTH)

    body = os.path.join(RAW, "Character", "Orlando", "SKM_MHC_Base_Homme_BodyMesh.fbx")
    face = os.path.join(RAW, "Character", "Orlando", "SKM_MHC_Base_Homme_FaceMesh.fbx")
    outfit = os.path.join(RAW, "Clothing", "MHC_Base_Homme_Outfits.fbx")
    fallback = os.path.join(RAW, "Character", "Orlando", "Orlando_rig_UE5.glb")

    ok = 0
    if import_file(body, DEST_CHAR, "SKM_MHC_Base_Homme_BodyMesh"):
        ok += 1
    if import_file(face, DEST_CHAR, "SKM_MHC_Base_Homme_FaceMesh"):
        ok += 1
    if import_file(outfit, DEST_CLOTH, "MHC_Base_Homme_Outfits"):
        ok += 1
    if import_file(fallback, DEST_CHAR, "Orlando_rig_UE5"):
        ok += 1

    unreal.EditorAssetLibrary.save_directory("/Game/PerfectMotion", only_if_is_dirty=False, recursive=True)
    unreal.log(f"PM character/clothing import done ({ok} assets attempted)")


if __name__ == "__main__":
    main()
