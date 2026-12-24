"""
Render NexMap's device sprites with Blender (Cycles).

  blender -b --factory-startup -P scripts/device-renders/render.py -- [types…] [--preview] [--out DIR]

No types = all of them. Writes <type>.<view>.webp to src/assets/devices/, and merges each
sprite's geometry into sprites.json (bounds + ground point, as fractions of the image).
--preview renders fast and small to --out, and never touches the manifest.
"""
import importlib
import json
import pathlib
import sys

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import studio  # noqa: E402

argv = sys.argv[sys.argv.index('--') + 1 :] if '--' in sys.argv else []
preview = '--preview' in argv
out = HERE.parents[1] / 'src/assets/devices'
if '--out' in argv:
    i = argv.index('--out')
    out = pathlib.Path(argv[i + 1]).resolve()
    del argv[i : i + 2]
wanted = [a for a in argv if not a.startswith('--')]

models = {}
for f in sorted(HERE.glob('models_*.py')):
    models.update(importlib.import_module(f.stem).MODELS)
unknown = set(wanted) - set(models)
if unknown:
    sys.exit(f'No model for: {", ".join(sorted(unknown))}. Have: {", ".join(sorted(models))}')

out.mkdir(parents=True, exist_ok=True)
manifest = out / 'sprites.json'
meta = json.loads(manifest.read_text()) if manifest.exists() and not preview else {}
for name in wanted or sorted(models):
    studio.reset()
    models[name]()
    meta[name] = studio.render(
        lambda v: str(out / f'{name}.{v}.webp'),
        px=640,
        samples=256 if not preview else 48,
    )
    print('RENDERED', name, flush=True)
if not preview:
    manifest.write_text(json.dumps(dict(sorted(meta.items())), indent=1) + '\n')
