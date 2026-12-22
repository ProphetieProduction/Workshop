# -*- coding: utf-8 -*-
"""Import La Vieille + corps/tenue Orlando + build Lvl_PerfectMotion."""
import unreal
import os
import sys

SCRIPTS = os.path.dirname(os.path.abspath(__file__))
if SCRIPTS not in sys.path:
    sys.path.insert(0, SCRIPTS)

import import_garage_vieille
import import_perfect_motion_assets
import build_perfect_motion_level

unreal.log("PM setup: garage meshes…")
import_garage_vieille.main()
unreal.log("PM setup: character/clothing…")
import_perfect_motion_assets.main()
unreal.log("PM setup: level…")
build_perfect_motion_level.main()
unreal.log("PM setup complete — Play Lvl_PerfectMotion")
