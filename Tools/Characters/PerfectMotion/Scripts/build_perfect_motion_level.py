# -*- coding: utf-8 -*-
"""
Build Lvl_PerfectMotion: hub pour valider motions, s'habiller, entrer en voiture.
Sol + murs atelier + zone garde-robe + aire voiture + PlayerStart.
"""
import unreal

MAP_PATH = "/Game/PerfectMotion/Lvl_PerfectMotion"
GM_CLASS = "/Script/PerfectMotion.PerfectMotionGameMode"


def ensure_dir(path: str):
    if not unreal.EditorAssetLibrary.does_directory_exist(path):
        unreal.EditorAssetLibrary.make_directory(path)


def spawn_mesh(world, mesh_path, loc, rot, scale, label, mat_path=None):
    mesh = unreal.EditorAssetLibrary.load_asset(mesh_path)
    if not mesh:
        unreal.log_error(f"PM missing mesh {mesh_path}")
        return None
    actor = unreal.EditorLevelLibrary.spawn_actor_from_class(
        unreal.StaticMeshActor.static_class(), loc, rot
    )
    smc = actor.static_mesh_component
    smc.set_static_mesh(mesh)
    actor.set_actor_scale3d(scale)
    smc.set_mobility(unreal.ComponentMobility.STATIC)
    actor.set_actor_label(label)
    if mat_path:
        mat = unreal.EditorAssetLibrary.load_asset(mat_path)
        if mat:
            smc.set_material(0, mat)
    return actor


def set_game_mode(world):
    ws = world.get_world_settings()
    gm = unreal.load_class(None, GM_CLASS)
    if not gm:
        gm = unreal.EditorAssetLibrary.load_blueprint_class(GM_CLASS)
    if gm:
        ws.set_editor_property("default_game_mode", gm)
        unreal.log(f"PM GameMode -> {gm}")
    else:
        unreal.log_error(f"PM could not load {GM_CLASS} — compile C++ first")


def spawn_lights():
    sun = unreal.EditorLevelLibrary.spawn_actor_from_class(
        unreal.DirectionalLight.static_class(),
        unreal.Vector(0.0, 0.0, 600.0),
        unreal.Rotator(-50.0, 35.0, 0.0),
    )
    sun.set_actor_label("PM_Sun")
    sky = unreal.EditorLevelLibrary.spawn_actor_from_class(
        unreal.SkyLight.static_class(),
        unreal.Vector(0.0, 0.0, 400.0),
        unreal.Rotator(0.0, 0.0, 0.0),
    )
    sky.set_actor_label("PM_Sky")
    try:
        atmo = unreal.EditorLevelLibrary.spawn_actor_from_class(
            unreal.SkyAtmosphere.static_class(),
            unreal.Vector(0.0, 0.0, 0.0),
            unreal.Rotator(0.0, 0.0, 0.0),
        )
        atmo.set_actor_label("PM_Atmosphere")
    except Exception as e:
        unreal.log_warning(f"PM atmosphere skip: {e}")


def main():
    ensure_dir("/Game/PerfectMotion")
    unreal.EditorLevelLibrary.new_level(MAP_PATH)
    world = unreal.EditorLevelLibrary.get_editor_world()
    set_game_mode(world)

    plane = "/Engine/BasicShapes/Plane"
    cube = "/Engine/BasicShapes/Cube"
    mat = "/Engine/BasicShapes/BasicShapeMaterial"

    # Sol atelier (pas un vide)
    spawn_mesh(world, plane, unreal.Vector(0, 0, 0), unreal.Rotator(0, 0, 0),
               unreal.Vector(80, 50, 1), "PM_Floor", mat)

    # Murs latéraux — couloir type plateau
    spawn_mesh(world, cube, unreal.Vector(0, -1200, 250), unreal.Rotator(0, 0, 0),
               unreal.Vector(80, 1, 5), "PM_Wall_L", mat)
    spawn_mesh(world, cube, unreal.Vector(0, 1200, 250), unreal.Rotator(0, 0, 0),
               unreal.Vector(80, 1, 5), "PM_Wall_R", mat)
    spawn_mesh(world, cube, unreal.Vector(-2000, 0, 250), unreal.Rotator(0, 0, 0),
               unreal.Vector(1, 50, 5), "PM_Wall_Back", mat)

    # Zone s'habiller (estrade + portants)
    spawn_mesh(world, cube, unreal.Vector(-900, -600, 20), unreal.Rotator(0, 0, 0),
               unreal.Vector(8, 6, 0.4), "PM_Dressing_Pad", mat)
    spawn_mesh(world, cube, unreal.Vector(-900, -750, 140), unreal.Rotator(0, 0, 0),
               unreal.Vector(6, 0.2, 2.5), "PM_Rack_A", mat)
    spawn_mesh(world, cube, unreal.Vector(-900, -450, 140), unreal.Rotator(0, 0, 0),
               unreal.Vector(6, 0.2, 2.5), "PM_Rack_B", mat)

    # Aire voiture
    spawn_mesh(world, cube, unreal.Vector(600, 0, 5), unreal.Rotator(0, 0, 0),
               unreal.Vector(14, 10, 0.15), "PM_DrivePad", mat)

    spawn_lights()

    ps = unreal.EditorLevelLibrary.spawn_actor_from_class(
        unreal.PlayerStart.static_class(),
        unreal.Vector(-400.0, 0.0, 120.0),
        unreal.Rotator(0.0, 0.0, 0.0),
    )
    ps.set_actor_label("PM_PlayerStart")

    marker = unreal.EditorLevelLibrary.spawn_actor_from_class(
        unreal.TargetPoint.static_class(),
        unreal.Vector(-900.0, -600.0, 80.0),
        unreal.Rotator(0.0, 0.0, 0.0),
    )
    marker.set_actor_label("PM_DressingSpot")

    car_mark = unreal.EditorLevelLibrary.spawn_actor_from_class(
        unreal.TargetPoint.static_class(),
        unreal.Vector(600.0, 0.0, 40.0),
        unreal.Rotator(0.0, 90.0, 0.0),
    )
    car_mark.set_actor_label("PM_VehicleSpawn")

    unreal.EditorLevelLibrary.save_current_level()
    unreal.log(f"PM level saved: {MAP_PATH}")
    unreal.log("PM controls: WASD walk, Shift run, F enter car, T dress, G cycle motion")


if __name__ == "__main__":
    main()
