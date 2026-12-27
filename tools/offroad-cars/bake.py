"""Bake ambient occlusion against our original full-resolution meshes in Blender."""
import importlib.util
import os,sys
from pathlib import Path
HERE=Path(__file__).resolve().parent
sys.dont_write_bytecode=True
spec=importlib.util.spec_from_file_location('bake_corners',HERE.parent/'vehicle'/'occlusion.py')
baker=importlib.util.module_from_spec(spec)
spec.loader.exec_module(baker)
baker.WORK=HERE/'.work'
for kind in sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else ['dune','pickup']:
    baker.bake(kind,72)

sys.stdout.flush()
os._exit(0)
