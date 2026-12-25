# Renders a story with Cycles on machines without a GPU (EEVEE there takes minutes per frame, Cycles seconds).
#   blender -b --factory-startup -P scripts/cpu_render.py -- <story_dir> stills [3,7,12]     -> check/cNN.jpg (one per shot, 360 px wide)
#   blender -b --factory-startup -P scripts/cpu_render.py -- <story_dir> anim [step] [pct]   -> frames_cpu/f_%05d.jpg (every step-th 60 fps frame, resumes)
import os, sys, time
_K = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'lib', 'kit.py')
_args = sys.argv[sys.argv.index('--') + 1:]; _mode, _rest = _args[1], _args[2:]
sys.argv = sys.argv[:sys.argv.index('--') + 1] + [_args[0], 'none']      # kit.py only builds the scene
__file__ = _K; exec(compile(open(_K).read(), _K, 'exec'), globals())
r.engine = 'CYCLES'; _c = sc.cycles; _c.device = 'CPU'; _c.use_denoising = True; _c.use_adaptive_sampling = False
_c.max_bounces = 3; _c.diffuse_bounces = 1; _c.glossy_bounces = 1; _c.transparent_max_bounces = 4
_c.samples = int(os.environ.get('SAMPLES', '6')); r.use_persistent_data = True
_c.denoising_prefilter = os.environ.get('PREFILTER', 'FAST'); _c.denoising_quality = os.environ.get('DENOISE', 'BALANCED'); _c.debug_bvh_type = 'DYNAMIC_BVH'
_sh, _shn = (int(x) for x in os.environ.get('SHARD', '0/1').split('/'))      # SHARD=0/2 and SHARD=1/2: two processes share the frames
r.image_settings.file_format = 'JPEG'; r.image_settings.quality = 95
if _mode == 'stills':
    r.resolution_percentage = 33; _which = [int(x) for x in _rest[0].split(',')] if _rest else range(len(SHOTS) - 1)
    for n in _which:
        f = int((SHOTS[n] + (SHOTS[n + 1] - SHOTS[n]) * float(os.environ.get('AT', '0.7'))) * FPS) + 1
        sc.frame_set(f); r.filepath = os.path.join(CHECK, f'c{n:02d}.jpg'); t0 = time.time(); bpy.ops.render.render(write_still=True); print('STILL', n, round(time.time() - t0, 1), flush=True)
else:
    step = int(_rest[0]) if _rest else 3; r.resolution_percentage = int(_rest[1]) if len(_rest) > 1 else 50
    out = os.path.join(STORY, 'frames_cpu'); os.makedirs(out, exist_ok=True); t0 = time.time(); done = 0
    for n, f in enumerate(range(1, NF + 1, step)):
        p = os.path.join(out, f'f_{n:05d}.jpg')
        if n % _shn != _sh or os.path.exists(p): continue
        sc.frame_set(f); r.filepath = p + '.part.jpg'; bpy.ops.render.render(write_still=True); os.replace(p + '.part.jpg', p); done += 1
        if done % 20 == 0: print('ANIM', n, 'of', len(range(1, NF + 1, step)), round((time.time() - t0) / done, 2), 's/frame', flush=True)
    print('ANIM DONE', done, flush=True)
