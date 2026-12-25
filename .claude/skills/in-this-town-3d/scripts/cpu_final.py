#!/usr/bin/env python3
"""frames_cpu/ (from cpu_render.py) + voice/mix.wav + one-word captions -> <name>.mp4, without Blender.
   python3 scripts/cpu_final.py <story_dir> [step]      step: the one given to cpu_render.py (3 = 20 fps)"""
import json, os, re, subprocess, sys
story = os.path.abspath(sys.argv[1]); step = int(sys.argv[2]) if len(sys.argv) > 2 else 3
name = os.path.basename(story); W = json.load(open(os.path.join(story, 'voice', 'words.json')))
font = os.environ.get('CAPTION_FONT', 'Inter ExtraBold')
ts = lambda t: f'{int(t // 3600)}:{int(t % 3600 // 60):02d}:{t % 60:05.2f}'
cues = []
for a, b, x in W:
    x = re.sub(r'[",.;:!“”]', '', x).strip()
    if not x: continue
    if cues and not cues[-1][3] and (a - cues[-1][0] < 0.17 or len(cues[-1][2]) <= 2) and len(cues[-1][2]) + len(x) <= 13:
        cues[-1][2] += ' ' + x; cues[-1][1] = b      # words too short to read join the next one
    else: cues.append([a, b, x, False])
    cues[-1][3] = bool(re.search(r'[.?!,]["”]?$', _ := W[[w[0] for w in W].index(a)][2]))
ass = ['[Script Info]', 'ScriptType: v4.00+', 'PlayResX: 1080', 'PlayResY: 1920', '', '[V4+ Styles]',
       'Format: Name,Fontname,Fontsize,PrimaryColour,OutlineColour,BackColour,Bold,BorderStyle,Outline,Shadow,Alignment,MarginL,MarginR,MarginV,Encoding',
       f'Style: c,{font},112,&H00FFFFFF,&H00000000,&H80000000,0,1,9,3,5,40,40,0,1', '', '[Events]', 'Format: Layer,Start,End,Style,Text']
for i, (a, b, x, _) in enumerate(cues):
    end = min(cues[i + 1][0], b + 0.3) if i + 1 < len(cues) else b + 0.6
    ass.append(f'Dialogue: 0,{ts(a)},{ts(max(end, a + 0.05))},c,{{\\pos(540,1344)\\fscx88\\fscy88\\t(0,70,\\fscx100\\fscy100)}}{x}')
os.makedirs(os.path.join(story, 'check'), exist_ok=True)
open(os.path.join(story, 'check', 'captions.ass'), 'w').write('\n'.join(ass) + '\n')
out = os.path.join(story, name + '.mp4')
subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-framerate', str(60 / step), '-i', 'frames_cpu/f_%05d.jpg', '-i', 'voice/mix.wav',
                '-vf', 'scale=1080:1920:flags=lanczos,unsharp=5:5:0.5,eq=saturation=1.2,fps=60,ass=check/captions.ass',
                '-af', 'loudnorm=I=-14:TP=-1.5:LRA=11', '-ar', '48000', '-c:v', 'libx264', '-crf', '20', '-preset', 'medium', '-pix_fmt', 'yuv420p',
                '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', out], check=True, cwd=story)
print(out, len(cues), 'captions')
