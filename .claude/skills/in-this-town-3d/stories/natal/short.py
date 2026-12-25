# "Nesta cidade, é proibido olhar pro Papai Noel." Quem olha vira boneco de neve.
CAST = {
    'me': dict(top='sweater', top_fab=fab_knit((0.1, 0.5, 0.25), (0.95, 0.92, 0.85), (0.85, 0.15, 0.12)), rib=(0.08, 0.38, 0.18), sleeve='long', pants='jeans',
               pants_fab=fab_tile('denim', None, 2.6), shoes='white', hair='messy', hair_rgb=(0.3, 0.14, 0.05), face='flat', seed=81, skin='light'),
    'ivy': dict(top='sweater', top_fab=fab_flat((0.98, 0.35, 0.62), 0.03, 82), rib=(0.98, 0.9, 0.95), sleeve='long', pants='track', stripe=(0.98, 0.98, 0.98),
                pants_fab=fab_flat((0.45, 0.2, 0.7), 0.03, 83), shoes='white', hair='pigtails', hair_rgb=(0.95, 0.28, 0.03), face='nervous', seed=82, skin='light'),
    'santa': dict(top='sweater', top_fab=fab_flat((0.86, 0.06, 0.07), 0.05, 91), rib=(0.96, 0.96, 0.96), sleeve='long', pants='slacks', pants_fab=fab_flat((0.8, 0.05, 0.06), 0.05, 92),
                  shoes='black', face='sad', seed=91, skin='light'),
    'dario': dict(top='tee', top_fab=fab_flat((0.1, 0.62, 0.66), 0.015, 61), sleeve='short', pants='slacks', pants_fab=fab_flat((0.35, 0.3, 0.22), 0.04, 66),
                  shoes='white', face='happy', seed=65, skin='brown'),
    'vovo': dict(top='shirt', top_fab=fab_tile('plaid_red', None, 2.2), sleeve='long', pants='slacks', pants_fab=fab_flat((0.3, 0.32, 0.4), 0.05, 17),
                 shoes='brown', hair='horseshoe', hair_rgb=(0.75, 0.75, 0.75), glasses=True, glasses_rgb=(0.05, 0.05, 0.05), face='squint', seed=84, skin='light'),
    'mom': dict(top='sweater', top_fab=fab_stripes((0.98, 0.8, 0.2), (0.95, 0.95, 0.9), 1.6, 85), rib=(0.85, 0.65, 0.12), sleeve='long', pants='slacks',
                pants_fab=fab_flat((0.25, 0.2, 0.4), 0.05, 85), shoes='brown', hair='long', hair_rgb=(0.12, 0.05, 0.03), face='smile', seed=85, skin='tan'),
    'cop': dict(top='police', top_fab=fab_flat((0.3, 0.45, 0.8), 0.04, 16), sleeve='short', pants='slacks', pants_fab=fab_flat((0.06, 0.08, 0.16), 0.05, 17),
                shoes='black', hair='horseshoe', hair_rgb=(0.06, 0.045, 0.035), hat='police', face='flat', seed=16, skin='tan'),
}
SCALE = {'me': 0.78, 'ivy': 0.6, 'santa': 1.12}
MUSIC = 'playful'
# first word of every shot
IDX = [0, 4, 8, 15, 19, 25, 28, 34, 39, 45, 51, 54, 59, 65, 66, 73, 78, 83, 88, 90, 96, 100, 102, 105, 108, 112, 120, 124, 129, 136, 142, 147, 151, 156, 161, 165, 169,
       174, 178, 185, 190, 199, 202]
SHOTS = [0.0] + [w(i) - 0.04 for i in IDX[1:]]
END_T = round(w_end(203) + 1.2, 2)
SOUNDS = [(w(3), 'ding', -10), (w(6), 'sting', -10), (w(12), 'pop', -3), (w(12) + 0.05, 'whoosh_hat', -8), (w(25), 'pop', -3), (w(34), 'pop', -3), (w(38), 'boing', -7), (w(48), 'boing', -9),
          (w(53), 'ding', -9), (w(65), 'pop', -2), (w(65) + 0.05, 'thud', -7), (w(80), 'whisper', -9), (w(104), 'thud', -2), (w(107), 'thud', -2), (w(110), 'boing', -3), (w(121), 'gasp', -10),
          (w(147) - 0.9, 'riser', -11), (w(150), 'ding', -5), (w(155), 'whoosh_hat', -5), (w(160), 'gasp', -8), (w(164), 'ding', -4), (w(175), 'pop', -5), (w(182) + 0.1, 'thud', -5),
          (w(189), 'pop', -1), (w(189) + 0.05, 'whoosh_hat', -4), (w(203), 'cheer', -11)]

# ---------------- props ----------------
AWAY = (0, -400, 0); PROPS = []
def prop(nm):
    e = empty(nm, AWAY); PROPS.append(e); return e
def con(nm, r0, r1, h, loc, m, parent, rot=(0, 0, 0)):
    o = cone(nm, r0, r1, h, loc, m); o.parent = parent; o.rotation_euler = rot; return o
_blk = flat('p_blk', (0.02, 0.02, 0.025), 0.4); _wht = flat('p_wht', (0.95, 0.95, 0.95), 0.6); _red = flat('p_red', (0.8, 0.02, 0.03), 0.6); _gold = _mat('p_gold', (0.95, 0.65, 0.15), 0.3, 0.9)
_fur = flat('p_fur', (0.6, 0.34, 0.12), 0.85); _furd = flat('p_furd', (0.25, 0.13, 0.05), 0.85); _wood = flat('p_wood', (0.28, 0.14, 0.05), 0.8); _snow = concrete('p_snow', (0.9, 0.93, 0.98), 0.03, 2.0)
_fluff = flat('p_fluff', (0.97, 0.97, 0.97), 1.0); _car = flat('p_car', (1.0, 0.36, 0.03), 0.6); _teal = flat('p_teal', (0.05, 0.6, 0.62), 0.8); _green = flat('p_green', (0.04, 0.42, 0.14), 0.8)

SIGN = sign('placa', 'PROIBIDO\nOLHAR', (0, 0, 0), 5.4, 3.0, post=False, size=0.95, ink=(0.6, 0.01, 0.01)); PROPS.append(SIGN)
for _s in (-1, 1): box(f'placa_p{_s}', (0.3, 0.3, 9.0), (_s * 2.2, -0.1, -5.9), _wood, 0.03, SIGN)
ellipsoid('placa_n', (2.8, 0.45, 0.35), (0, 0, 1.55), _snow, SIGN)

DOG = prop('dog')
box('dbody', (1.0, 2.0, 1.0), (0, 0, 1.4), _fur, 0.12, DOG); box('dhead', (1.1, 1.05, 1.0), (0, 1.25, 2.15), _fur, 0.15, DOG)
box('dsnout', (0.6, 0.5, 0.45), (0, 1.9, 1.95), _wht, 0.1, DOG); box('dnose', (0.24, 0.12, 0.18), (0, 2.17, 2.1), _blk, 0.04, DOG)
for _s in (-1, 1):
    box(f'dear{_s}', (0.22, 0.42, 0.75), (_s * 0.6, 1.15, 2.2), _furd, 0.06, DOG); box(f'deye{_s}', (0.17, 0.05, 0.2), (_s * 0.26, 1.79, 2.38), _blk, 0.02, DOG)
    for _y in (-1, 1): box(f'dleg{_s}{_y}', (0.32, 0.32, 0.95), (_s * 0.32, _y * 0.7, 0.45), _fur, 0.05, DOG)
TAIL = empty('dtailP', (0, -1.0, 1.75), DOG); box('dtail', (0.18, 0.7, 0.18), (0, -0.3, 0.15), _furd, 0.05, TAIL)

# snowmen: the root is at the feet, they look towards +Y
def snowman(nm, scarf_m=None, hat=None, carrot=True):
    e = prop('sm_' + nm); n = 'sm_' + nm
    ellipsoid(n + 'b', (1.45, 1.4, 1.25), (0, 0, 1.1), _snow, e); ellipsoid(n + 'c', (1.05, 1.0, 0.95), (0, 0, 2.8), _snow, e); H = empty(n + 'H', (0, 0, 4.2), e); ellipsoid(n + 'h', (0.8, 0.78, 0.74), (0, 0, 0), _snow, H)
    for s in (-1, 1):
        ellipsoid(n + f'e{s}', (0.11, 0.08, 0.13), (s * 0.27, 0.7, 0.2), _blk, H)
        cyl(n + f'a{s}', 0.08, 1.7, (s * 1.65, 0, 3.2), _wood, (0, s * 1.0, 0), 8, e); cyl(n + f'f{s}', 0.05, 0.5, (s * 2.25, 0, 3.75), _wood, (0, s * 0.2, 0), 8, e)
    for j in range(5): a = (j - 2) * 0.13; ellipsoid(n + f'm{j}', (0.055,) * 3, (a, 0.74, -0.32 + 0.05 * (2 - abs(j - 2)) ), _blk, H)
    for z in (2.4, 2.8, 3.2): ellipsoid(n + f'k{z}', (0.1, 0.08, 0.1), (0, 1.0 - abs(z - 2.8) * 0.15, z), _blk, e)
    c = con(n + 'car', 0.15, 0.02, 0.85, (0, 1.12, 0.0), _car, H, (-math.pi / 2, 0, 0)) if carrot else None
    if scarf_m:
        cyl(n + 's', 0.78, 0.34, (0, 0, 3.6), scarf_m, (0, 0, 0), 32, e); box(n + 's2', (0.4, 0.14, 1.2), (0.45, 0.92, 3.0), scarf_m, 0.05, e)
    if hat == 'top': cyl(n + 'h1', 0.85, 0.1, (0, 0, 0.6), _blk, parent=H); cyl(n + 'h2', 0.55, 0.9, (0, 0, 1.05), _blk, parent=H); cyl(n + 'h3', 0.57, 0.2, (0, 0, 0.75), _red, parent=H)
    if hat == 'beanie': ellipsoid(n + 'h1', (0.8, 0.78, 0.6), (0, 0, 0.38), _green, H); ellipsoid(n + 'h2', (0.2,) * 3, (0, 0, 1.05), _fluff, H)
    e['H'] = H.name; return e, H, c
SM = {k: snowman(k, **a) for k, a in {'mom': {}, 'dario': dict(scarf_m=_teal), 'vovo': dict(scarf_m=_red), 'x1': dict(hat='top'), 'x2': dict(hat='beanie', scarf_m=_gold)}.items()}
_hm = hair_material('sm_momhair', (0.12, 0.05, 0.03)); _H = SM['mom'][1]
ellipsoid('smmh1', (0.86, 0.8, 0.6), (0, -0.14, 0.32), _hm, _H); [ellipsoid(f'smmh{s}', (0.22, 0.4, 0.85), (s * 0.78, -0.15, -0.25), _hm, _H) for s in (-1, 1)]
for _s in (-1, 1):     # vovô keeps his glasses
    bpy.ops.mesh.primitive_torus_add(major_radius=0.25, minor_radius=0.04, location=(_s * 0.29, 0.8, 0.2), rotation=(math.pi / 2, 0, 0)); _o = bpy.context.object; _o.name = f'smvg{_s}'; _o.parent = SM['vovo'][1]; _o.data.materials.append(_blk)
box('smvgb', (0.12, 0.05, 0.06), (0, 0.82, 0.22), _blk, 0.01, SM['vovo'][1])
for _s in (-1, 1): ellipsoid(f'smvh{_s}', (0.2, 0.35, 0.3), (_s * 0.72, -0.1, 0.1), flat('smvhm', (0.6, 0.6, 0.6), 1), SM['vovo'][1])
PHONE = empty('phone', (-2.35, 0.1, 4.2), SM['dario'][0]); box('ph1', (0.75, 0.12, 1.3), (0, 0, 0), _blk, 0.05, PHONE); box('ph2', (0.62, 0.02, 1.12), (0, -0.07, 0), emis('phs', (0.4, 0.75, 1.0), 1.5), 0, PHONE)
PHONE2 = prop('phone2'); box('ph3', (0.55, 0.1, 0.95), (0, 0, 0), _blk, 0.04, PHONE2); ellipsoid('ph4', (0.08, 0.03, 0.08), (0.15, 0.06, 0.33), _wht, PHONE2)
SDOG = prop('sdog')
ellipsoid('sd1', (0.85, 1.25, 0.85), (0, 0, 1.0), _snow, SDOG); ellipsoid('sd2', (0.72, 0.72, 0.68), (0, 1.0, 2.1), _snow, SDOG); ellipsoid('sd3', (0.34, 0.36, 0.26), (0, 1.65, 1.95), _snow, SDOG); con('sd4', 0.13, 0.02, 0.6, (0, 2.2, 2.05), _car, SDOG, (-math.pi / 2, 0, 0))
SEARS = []
for _s in (-1, 1):
    ellipsoid(f'sde{_s}', (0.1, 0.07, 0.12), (_s * 0.27, 1.62, 2.35), _blk, SDOG); _p = empty(f'sdp{_s}', (_s * 0.62, 0.95, 2.6), SDOG); box(f'sdr{_s}', (0.24, 0.45, 0.95), (_s * 0.1, 0, -0.35), _furd, 0.08, _p); SEARS.append(_p)
    for _y in (-1, 1): ellipsoid(f'sdl{_s}{_y}', (0.32, 0.32, 0.5), (_s * 0.5, _y * 0.7, 0.4), _snow, SDOG)
PUFF = [prop(f'puff{j}') for j in range(14)]
for _j, _p in enumerate(PUFF): ellipsoid(f'pf{_j}', (0.32 + 0.12 * (_j % 3),) * 3, (0, 0, 0), _fluff, _p)

# fish bowl on a little table
FISH = prop('fish'); cyl('fi_t', 1.7, 0.25, (0, 0, 2.2), _wood, parent=FISH); cyl('fi_l', 0.22, 2.2, (0, 0, 1.1), _wood, parent=FISH)
_gl = flat('fi_g', (0.6, 0.85, 1.0), 0.05); _gl.node_tree.nodes['Principled BSDF'].inputs['Alpha'].default_value = 0.16
ellipsoid('fi_b', (1.4, 1.4, 1.25), (0, 0, 3.5), _gl, FISH); bpy.ops.mesh.primitive_torus_add(major_radius=0.85, minor_radius=0.07, location=(0, 0, 4.5)); _o = bpy.context.object; _o.name = 'fi_r'; _o.parent = FISH; _o.data.materials.append(_wht)
FI = empty('fi_f', (0, 0, 3.5), FISH); _fo = flat('fi_o', (1.0, 0.36, 0.02), 0.5)
ellipsoid('fi_1', (0.75, 0.36, 0.46), (0, 0, 0), _fo, FI); con('fi_2', 0.42, 0.05, 0.6, (0.88, 0, 0), _fo, FI, (0, -math.pi / 2, 0)); con('fi_3', 0.2, 0.02, 0.35, (0.05, 0, 0.5), _fo, FI)
cyl('fi_4', 0.44, 0.2, (-0.34, 0, 0.08), _red, (0, math.pi / 2, 0), 32, FI); box('fi_5', (0.12, 0.08, 0.5), (-0.3, 0.42, -0.12), _red, 0.02, FI); ellipsoid('fi_6', (0.07, 0.16, 0.07), (-0.74, 0, -0.06), _red, FI)

# sleigh, sack, reindeer (it wears a blindfold too)
SLED = prop('sled')
box('sl1', (5.2, 2.6, 0.4), (0, 0, 1.0), _red, 0.1, SLED); box('sl2', (0.4, 2.6, 2.6), (2.5, 0, 2.1), _red, 0.15, SLED); box('sl3', (0.35, 2.6, 1.4), (-2.5, 0, 1.6), _red, 0.15, SLED)
for _s in (-1, 1):
    box(f'sl4{_s}', (5.2, 0.22, 1.2), (0, _s * 1.25, 1.6), _red, 0.08, SLED); box(f'sl5{_s}', (5.4, 0.28, 0.16), (0, _s * 1.25, 2.25), _gold, 0.05, SLED); box(f'sl6{_s}', (6.4, 0.18, 0.16), (-0.2, _s * 1.1, 0.12), _gold, 0.05, SLED)
    for _x in (-1.6, 1.6): box(f'sl7{_s}{_x}', (0.16, 0.16, 0.8), (_x, _s * 1.1, 0.5), _gold, 0.03, SLED)
    cyl(f'sl8{_s}', 0.09, 1.1, (-3.5, _s * 1.1, 0.5), _gold, (0, -0.75, 0), 12, SLED)
_sack = concrete('sack', (0.35, 0.2, 0.08), 0.08, 1.0)
SACK = prop('sack'); ellipsoid('sk1', (1.35, 1.2, 1.4), (0, 0, 1.25), _sack, SACK); ellipsoid('sk2', (0.5, 0.45, 0.4), (0, 0, 2.6), _sack, SACK); cyl('sk3', 0.42, 0.14, (0, 0, 2.38), _gold, parent=SACK)
def gift(nm, s, m, r, loc, parent): box(nm + 'a', (s, s, s), loc, m, 0.05, parent); box(nm + 'b', (s * 1.03, s * 0.2, s * 1.03), loc, r, 0.02, parent); box(nm + 'c', (s * 0.2, s * 1.03, s * 1.03), loc, r, 0.02, parent); [ellipsoid(nm + f'd{q}', (s * 0.2, s * 0.1, s * 0.13), (loc[0] + q * s * 0.17, loc[1], loc[2] + s * 0.6), r, parent) for q in (-1, 1)]
gift('g1', 1.3, _green, _gold, (0.4, 0, 3.0), SLED); gift('g2', 1.0, _teal, _wht, (-1.1, 0.2, 1.8), SLED); gift('g3', 1.1, _wht, _red, (1.5, -0.2, 2.6), SLED); gift('g4', 0.9, _gold, _red, (-0.3, 0.5, 2.0), SLED)
GIFTS = prop('gifts'); gift('g5', 1.5, _green, _gold, (0, 0, 0.75), GIFTS); gift('g6', 1.1, _teal, _wht, (1.5, 0.5, 0.55), GIFTS); gift('g7', 0.9, _gold, _red, (-1.2, 0.7, 0.45), GIFTS)
DEER = prop('deer')     # looks towards +Y
box('de1', (1.3, 2.6, 1.3), (0, 0, 2.5), _fur, 0.2, DEER); box('de2', (0.75, 0.75, 1.7), (0, 1.3, 3.5), _fur, 0.15, DEER); box('de3', (1.05, 1.3, 1.0), (0, 1.7, 4.6), _fur, 0.18, DEER); ellipsoid('de4', (0.26,) * 3, (0, 2.45, 4.55), emis('dnosem', (1.0, 0.05, 0.03), 1.2), DEER)
box('de5', (1.16, 0.9, 0.36), (0, 1.95, 4.88), _green, 0.05, DEER); cyl('de6', 0.5, 0.22, (0, 1.3, 3.0), _red, parent=DEER)
for _s in (-1, 1):
    box(f'de7{_s}', (0.5, 0.2, 0.3), (_s * 0.72, 1.3, 4.95), _fur, 0.06, DEER); cyl(f'de8{_s}', 0.09, 1.5, (_s * 0.55, 1.4, 5.7), _wood, (0, _s * 0.4, 0), 8, DEER); cyl(f'de9{_s}', 0.07, 0.8, (_s * 0.95, 1.4, 5.75), _wood, (0, _s * 1.2, 0), 8, DEER)
    for _y in (-0.95, 0.95): box(f'dea{_s}{_y}', (0.36, 0.36, 2.0), (_s * 0.42, _y, 1.0), _furd, 0.05, DEER)

CARROT = prop('carrot'); con('ca1', 0.17, 0.02, 0.95, (0, 0, 0), _car, CARROT, (-math.pi / 2, 0, 0))
DROP = prop('drop'); _wa = flat('water', (0.35, 0.7, 1.0), 0.05); ellipsoid('dr1', (0.09, 0.09, 0.12), (0, 0, 0), _wa, DROP); con('dr2', 0.075, 0.0, 0.16, (0, 0, 0.14), _wa, DROP)
SCARF = prop('scarfs')
FALL = prop('venda'); box('ve1', (1.1, 0.06, 0.3), (0, 0, 0), _red, 0.02, FALL); box('ve2', (0.22, 0.05, 0.55), (0.55, 0, -0.2), _red, 0.02, FALL)
LAMP = prop('lamp'); cyl('la1', 0.22, 9.0, (0, 0, 4.5), _blk, parent=LAMP); cyl('la2', 0.4, 0.5, (0, 0, 0.25), _blk, parent=LAMP); ellipsoid('la3', (0.65, 0.65, 0.75), (0, 0, 9.4), emis('lampm', (1.0, 0.75, 0.4), 6), LAMP); con('la4', 0.95, 0.1, 0.5, (0, 0, 10.2), _blk, LAMP); ellipsoid('la5', (0.85, 0.85, 0.2), (0, 0, 10.4), _snow, LAMP)
_ld = bpy.data.lights.new('lampL', 'POINT'); _ld.energy = 3500; _ld.color = (1.0, 0.72, 0.42); _ld.shadow_soft_size = 0.8; _lo = bpy.data.objects.new('lampL', _ld); _lo.location = (0, 1.6, 9.2); link(_lo, LAMP)
_kd = bpy.data.lights.new('keyL', 'AREA'); _kd.size = 9; _kd.color = (1.0, 0.82, 0.62); KEY = bpy.data.objects.new('keyL', _kd); link(KEY)      # warm light that follows the camera at night

# the Christmas tree and the string lights on the house (always there)
_bulb = [emis(f'bulb{j}', c, 5) for j, c in enumerate([(1, 0.08, 0.05), (0.1, 0.9, 0.2), (0.15, 0.35, 1), (1, 0.7, 0.1)])]; _tg = concrete('treeg', (0.03, 0.2, 0.08), 0.03, 0.8)
def xmas_tree(nm, x, y, s):
    T = empty(nm, (x, y, 0)); T.scale = (s,) * 3; cyl(nm + 't', 0.5, 2, (0, 0, 1), _wood, parent=T)
    for j, (z, r0, h) in enumerate([(3.4, 3.6, 3.6), (5.6, 2.9, 3.2), (7.6, 2.1, 2.8), (9.3, 1.3, 2.3)]):
        con(nm + f'c{j}', r0, r0 * 0.25, h, (0, 0, z), _tg, T); con(nm + f's{j}', r0 * 0.5, r0 * 0.22, h * 0.32, (0, 0, z + h * 0.37), _snow, T)
        for q in range(9 - j): a = q * 2 * math.pi / (9 - j) + j; ellipsoid(nm + f'b{j}{q}', (0.21,) * 3, (math.cos(a) * r0 * 0.93, math.sin(a) * r0 * 0.93, z - h * 0.42), _bulb[(q + j) % 4], T)
    ellipsoid(nm + 'st', (0.5, 0.2, 0.5), (0, 0, 10.8), _bulb[3], T)
xmas_tree('tree1', -10, -13, 1.05); xmas_tree('tree2', 13, -19, 0.95)
for _j in range(25): ellipsoid(f'hl{_j}', (0.28,) * 3, (-18 + _j * 1.5, -28.9, 19.3 - 0.45 * abs(math.sin(_j * math.pi / 4))), _bulb[_j % 4])
for _j in range(9):
    for _s in (-1, 1): ellipsoid(f'hd{_j}{_s}', (0.2,) * 3, (_s * 2.9, -30.3, 1.0 + _j), _bulb[_j % 4])
bpy.ops.mesh.primitive_torus_add(major_radius=1.1, minor_radius=0.32, location=(0, -30.2, 6.2), rotation=(math.pi / 2, 0, 0)); bpy.context.object.data.materials.append(_green)

# falling snow: one mesh, two stacked copies, moved down in a loop
_rs = np.random.default_rng(25); _bm = bmesh.new()
for _ in range(420):
    _p = (_rs.uniform(-24, 24), _rs.uniform(-30, 4.5), _rs.uniform(0, 30)); _r = _rs.uniform(0.05, 0.1)
    for _dz in (0, 30): bmesh.ops.create_icosphere(_bm, subdivisions=1, radius=_r, matrix=Matrix.Translation((_p[0], _p[1], _p[2] + _dz)))
_me = bpy.data.meshes.new('flakes'); _bm.to_mesh(_me); _bm.free(); _me.materials.append(emis('flakem', (0.95, 0.97, 1.0), 0.55)); FLAKES = bpy.data.objects.new('flakes', _me); link(FLAKES)

# a small living room far from the street
RX = 600.0; _wp = paint('r_wall', (0.75, 0.42, 0.3)); _fl = wood('r_floor', (0.5, 0.3, 0.15))
box('r_f', (40, 24, 0.6), (RX, 0, 0.0), _fl, 0); box('r_b', (40, 0.6, 16), (RX, -7, 8), _wp, 0); box('r_sk', (40, 0.3, 0.8), (RX, -6.6, 0.7), _wht, 0.04)
box('r_w1', (5.4, 0.3, 6.4), (RX - 4.2, -6.6, 6.6), _wht, 0.05); box('r_w2', (4.6, 0.32, 5.6), (RX - 4.2, -6.55, 6.6), emis('r_wm', (0.05, 0.12, 0.35), 0.8), 0); box('r_w3', (0.25, 0.4, 5.6), (RX - 4.2, -6.5, 6.6), _wht, 0.02); box('r_w4', (4.6, 0.4, 0.25), (RX - 4.2, -6.5, 6.6), _wht, 0.02)
_br = flat('r_br', (0.32, 0.1, 0.07), 0.9); box('r_1', (6.4, 1.6, 6.0), (RX + 5.0, -6.2, 3.0), _br, 0.08); box('r_2', (3.6, 0.3, 3.4), (RX + 5.0, -5.45, 1.9), _blk, 0.05); box('r_3', (7.2, 2.2, 0.5), (RX + 5.0, -6.0, 6.2), _wood, 0.06)
for _j, (_x, _r, _c) in enumerate([(-0.6, 0.5, (1, 0.35, 0.04)), (0.1, 0.75, (1, 0.5, 0.06)), (0.7, 0.45, (1, 0.3, 0.03))]): con(f'r_fl{_j}', _r, 0.02, _r * 3, (RX + 5.0 + _x, -5.25, 0.5 + _r * 1.5), emis(f'r_fm{_j}', _c, 4), None)
for _j, _c in enumerate((_red, _green, _red)): box(f'r_so{_j}', (0.55, 0.3, 1.2), (RX + 3.4 + _j * 1.6, -4.8, 5.2), _c, 0.1); box(f'r_sp{_j}', (0.95, 0.3, 0.5), (RX + 3.6 + _j * 1.6, -4.8, 4.7), _c, 0.12); box(f'r_sq{_j}', (0.65, 0.36, 0.3), (RX + 3.4 + _j * 1.6, -4.8, 5.8), _fluff, 0.06)
for _j in range(14): ellipsoid(f'r_l{_j}', (0.17,) * 3, (RX - 9 + _j * 1.4, -6.4, 11.0 - 0.6 * abs(math.sin(_j * 0.8))), _bulb[_j % 4])
_rd = bpy.data.lights.new('roomL', 'POINT'); _rd.energy = 3200; _rd.color = (1.0, 0.78, 0.52); _rd.shadow_soft_size = 1.5; _ro = bpy.data.objects.new('roomL', _rd); _ro.location = (RX + 4, 7, 9.5); link(_ro)

for _m in bpy.data.materials:      # bulbs and flakes glow but are not sampled as lamps (halves the Cycles time)
    try: _m.cycles.emission_sampling = 'NONE'
    except Exception: pass
_DAY = (sun.energy, tuple(sun.color), wt.nodes['Background'].inputs['Strength'].default_value)
BF = {}; READY = []
def dress():
    """Once, when the characters exist: Santa's suit and everybody's blindfold."""
    READY.append(1); c = C['santa']; T = c.torso_p; suit = flat('su', (0.72, 0.012, 0.018), 0.85)
    ellipsoid('sa_be', (1.12, 0.85, 0.95), (0, 0.32, 0.72), suit, T); ellipsoid('sa_fr', (0.17, 0.88, 0.97), (0, 0.33, 0.73), _fluff, T); box('sa_bl', (2.1, 1.08, 0.34), (0, 0, 0.45), _blk, 0.06, T); cyl('sa_b2', 1.12, 0.34, (0, 0.32, 0.45), _blk, parent=T).scale = (1.0, 0.79, 1); box('sa_bu', (0.6, 0.12, 0.5), (0, 1.2, 0.45), _gold, 0.05, T)
    box('sa_hem', (2.16, 1.16, 0.26), (0, 0, 0.1), _fluff, 0.1, T); cyl('sa_co', 0.72, 0.26, (0, 0.03, 2.0), _fluff, parent=T)
    for a in c.arms: box('sa_cu', (1.16, 1.16, 0.34), (0, 0, -0.95), _fluff, 0.12, a); box('sa_gl', (1.05, 1.05, 0.5), (0, 0, -1.3), _wht, 0.08, a)
    for l in c.legs: box('sa_bo', (1.08, 1.12, 0.85), (0, 0.03, -1.5), _blk, 0.08, l); box('sa_bf', (1.18, 1.2, 0.26), (0, 0.02, -1.05), _fluff, 0.1, l)
    H = empty('sa_H', (0, 0, HH / 2 + 0.02), c.neck); cyl('sa_h1', 0.79, 0.3, (0, 0, 0.45), _fluff, parent=H); con('sa_h2', 0.74, 0.3, 0.75, (0, 0, 0.92), suit, H); con('sa_h3', 0.33, 0.1, 0.75, (0.28, 0, 1.42), suit, H, (0, 0.95, 0)); ellipsoid('sa_h4', (0.22,) * 3, (0.68, 0, 1.55), _fluff, H)
    for x, y, z, a, b, d in [(0, 0.52, -0.72, 0.5, 0.28, 0.42), (-0.36, 0.48, -0.56, 0.3, 0.26, 0.34), (0.36, 0.48, -0.56, 0.3, 0.26, 0.34), (-0.6, 0.22, -0.3, 0.18, 0.28, 0.42), (0.6, 0.22, -0.3, 0.18, 0.28, 0.42), (0, 0.55, -1.0, 0.3, 0.2, 0.3)]: ellipsoid('sa_bd', (a, b, d), (x, y, z), _fluff, H)
    ellipsoid('sa_no', (0.11, 0.1, 0.1), (0, 0.7, -0.02), flat('sa_nm', (0.95, 0.35, 0.25), 0.6), H)
    for k, m in (('me', _red), ('ivy', _green), ('mom', _green), ('cop', _red), ('vovo', _red), ('dario', _red)):
        p = empty('bf_' + k, (0, 0, 0), C[k].neck); cyl('bfr_' + k, 0.79, 0.36, (0, 0, 0), m, parent=p); box('bfk_' + k, (0.34, 0.2, 0.26), (0, -0.85, 0), m, 0.06, p)
        for s in (-1, 1): box(f'bft{s}_' + k, (0.2, 0.06, 0.8), (s * 0.16, -0.92, -0.4), m, 0.02, p, ).rotation_euler = (0, s * 0.25, 0)
        BF[k] = p
def blind(n, state=1.0, z=None):
    """0: off, 1: over the eyes, 0..1 slides down from the forehead."""
    BF[n].scale = (1, 1, 1) if state > 0 else (0.0001,) * 3; BF[n].location = (0, 0, HH / 2 + 0.02 + 0.09 + 0.42 * (1 - state))
def span(t, a, b): return min(1.0, max(0.0, (t - a) / max(1e-3, b - a)))
def night(on):
    sun.energy = 1.7 if on else 3.4; sun.color = (0.5, 0.64, 1.0) if on else _DAY[1]; wt.nodes['Background'].inputs['Strength'].default_value = 0.17 if on else 0.75; _kd.energy = 900 if on else 0; _ld.energy = 3500 if on else 0
def put(o, loc, rot=(0, 0, 0), s=1.0): o.location = loc; o.rotation_euler = rot; o.scale = (s,) * 3
def puff(t, a, x, y, z=2.4, s=1.0):
    q = (t - a) / 0.55
    if 0 <= q < 1:
        for j, p in enumerate(PUFF): an = j * 2.399; d = 3.2 * ease_out(q) * s; put(p, (x + math.cos(an) * d, y + 0.8 + 0.6 * math.sin(an * 3), z + math.sin(an) * d * 0.9 - 1.5 * q * q), (0, 0, 0), max(0.01, 1.3 * (1 - q)) * s)
def pop_in(t, a): q = (t - a) / 0.3; return 0.001 if q <= 0 else (1.0 if q >= 1 else 0.6 + 0.4 * q + 0.35 * math.sin(math.pi * q))
def key(on=1.0):   # the night key sits left of and above the camera
    p = Vector(cam.location); KEY.location = p + Vector((5, 1, 4.5)); d = cam.matrix_basis.to_quaternion() @ Vector((0, 0, -1)); KEY.rotation_euler = (p + d * 12 - KEY.location).to_track_quat('-Z', 'Y').to_euler()
FEEL = lambda t: ((1.35 + 0.25 * math.sin(t * 7), 0.15), (1.35 - 0.25 * math.sin(t * 7), 0.15))   # blind arms feeling ahead


def shot(t):
    if not READY: dress()
    i = max(k for k, s0 in enumerate(SHOTS[:-1]) if s0 <= t + 1e-6); t0, t1 = SHOTS[i], SHOTS[i + 1]; k = span(t, t0, t1)
    me, ivy, santa, dario, vovo, mom, cop = (C[n] for n in ('me', 'ivy', 'santa', 'dario', 'vovo', 'mom', 'cop'))
    for p in PROPS: p.location = AWAY
    for n in BF: blind(n, 0)
    for _, H, c in SM.values(): H.rotation_euler = (0, 0, 0); c.scale = (1, 1, 1)
    day = i == 14 or i >= 37; night(not day); FLAKES.location = (0, 0, -((t * 4.5) % 30)); FLAKES.location.x = 0.4 * math.sin(t); P = lambda a, b: push(t, t0, t1, a, b)
    HUG = ((1.45, -0.25), (1.45, -0.25)); show(i, t, t0, t1, k, P, HUG, me, ivy, santa, dario, vovo, mom, cop); key()

def show(i, t, t0, t1, k, P, HUG, me, ivy, santa, dario, vovo, mom, cop):
    if i == 0:      # Nesta cidade, é proibido
        hide_all_but(['cop', 'santa']); put(SIGN, (3.0, -0.5, 4.6)); place(cop, -3.2, 0.6, -0.1); gesture(cop, t, w(2), 'stop', 'flat'); blind('cop'); walk(santa, t, 5.0, -4.5, -1.2, -4.5, t0 - 0.2, t1 + 0.1, 'flat')
        aim(P((1.0, 27, 5.4), (0.8, 20.5, 5.0)), (0.6, 0, 4.3), lens=27, fstop=6)
    elif i == 1:    # olhar pro Papai Noel.
        hide_all_but(['santa']); put(SLED, (3.4, -5.5, 0.3)); place(santa, 0, 0, 0.1); stand(santa, t, 'squint', head=(0.3 * (1 - ramp(t, w(6), 0.3)), 0)); hp = head_pos(santa); aim(P((-2.0, 9.5, 1.6), (-1.4, 7.4, 1.5)), (0, 0, 4.3), lens=26, fstop=4)
    elif i == 2:    # Porque quem olha vira boneco de neve.
        hide_all_but(['mom'] if t < w(12) else []); a = w(12)
        if t < a: place(mom, 0, 0, 0.1); stand(mom, t, 'smile' if t < w(10) else 'starry', head=(0, 0.2)); mom.arms[1].rotation_euler = (2.4 * ramp(t, w(9)), -0.35, 0)
        else: put(SM['mom'][0], (0, 0, 0.3), (0, 0, 0.1), pop_in(t, a - 0.1)); puff(t, a, 0, 0, 2.8)
        aim(P((-2.0, 11.6, 3.6), (-1.4, 9.8, 3.4)), (0, 0, 3.2), lens=27, fstop=4)
    elif i == 3:    # E ninguém nunca descongelou.
        hide_all_but([]); x = lerp(3.5, -1.0, k)
        for j, (n, sx, sy) in enumerate([('x1', 4.6, -1.5), ('mom', 1.3, 0.2), ('x2', -2.4, -1.2), ('vovo', 8.0, 0)][:3]): put(SM[n][0], (sx, sy, 0.3), (0, 0, 0.15 * (j - 1)))
        put(LAMP, (6.6, -4, 0)); aim((x, 13.5, 3.8), (x * 0.45 + 0.5, 0, 3.2), lens=25, fstop=5)
    elif i == 4:    # Seu Dário quis tirar uma selfie.
        hide_all_but(['dario', 'santa']); place(dario, 1.0, 1.0, 0.25); stand(dario, t, 'wink' if t > w(24) else 'grin', arms=((1.9, 0.35), (0.05, 0.4)), head=(-0.05, 0.12)); place(santa, -2.2, -5.0, 0.2); stand(santa, t, 'shock' if t > w(24) else 'flat', arms=((0.05, 0.1), (1.7 * ramp(t, w(24)), 0.1)))
        bpy.context.view_layer.update(); hnd = dario.arms[0].matrix_world @ Vector((0, 0.1, -1.75)); put(PHONE2, hnd, (0.2, 0, 0.1)); aim(P((-2.2, 12.6, 4.8), (-1.6, 10.6, 4.5)), (-0.2, 0, 3.9), lens=25, fstop=6)
    elif i == 5:    # Boneco de neve.
        hide_all_but([]); put(SM['dario'][0], (0, 0, 0.3), (0, 0, 0.25), pop_in(t, t0 - 0.06)); puff(t, t0 + 0.02, 0, 0, 2.8); aim(P((-1.2, 11.5, 3.9), (-0.8, 9.6, 3.7)), (-0.3, 0, 3.3), lens=26, fstop=4)
    elif i == 6:    # O cachorrinho dele só foi cheirar.
        hide_all_but(['santa']); place(santa, -1.7, 0, 0.6); stand(santa, t, 'flat'); x = lerp(4.4, 2.15, sm(k * 1.5)); put(DOG, (x, 0.8, 0.3 + 0.1 * abs(math.sin(t * 14)) * (k < 0.65)), (0.1 * math.sin(t * 25) * (k > 0.6), 0, WEST - 0.35)); TAIL.rotation_euler = (0.4, 0, 0.8 * math.sin(t * 18))
        aim(P((1.0, 10.8, 2.6), (0.6, 9.2, 2.4)), (0.3, 0, 2.5), lens=26, fstop=4)
    elif i == 7:    # Boneco de neve com orelha.
        hide_all_but([]); put(SDOG, (0, 0, 0.3), (0, 0, 0.35), pop_in(t, t0 - 0.06) * 1.05); puff(t, t0 + 0.02, 0, 0.5, 1.8, 0.8); e = 0.9 * pulse(t, w(38) - 0.02, w(38) + 0.4, 0.15); SEARS[0].rotation_euler.y = e; SEARS[1].rotation_euler.y = -e
        aim(P((-2.4, 8.2, 2.8), (-1.8, 6.6, 2.5)), (-0.1, 0.6, 1.9), lens=29, fstop=3)
    elif i == 8:    # Por isso, na noite de Natal,
        hide_all_but([]); put(LAMP, (7.0, -5.5, 0)); put(DEER, (3.2, -2.0, 0.3), (0, 0, -0.5)); aim(P((6, 25, 7.5), (3, 21, 6.5)), (-1.5, -8, 7.0), lens=24, fstop=8)
    elif i == 9:    # todo mundo usa venda nos olhos.
        hide_all_but(['mom', 'cop', 'ivy']); [blind(n) for n in ('mom', 'cop', 'ivy')]; touch('mom', 'cop'); b = w(48)
        for c, x0, x1, hd in ((mom, 5.0, 1.15, WEST), (cop, -5.2, -1.15, EAST)):
            q = span(t, t0 - 0.3, b); walk(c, t, x0, 0, x1, 0, t0 - 0.3, b, 'flat')
            if t < b: c.arms[0].rotation_euler.x, c.arms[1].rotation_euler.x = 1.3, 1.45
            else: u = ramp(t, b, 0.2); place(c, x1 + (0.7 * u if x1 > 0 else -0.7 * u), 0, hd * (1 - 0.6 * u)); stand(c, t, 'shock', arms=((0.8, 0.7), (0.8, 0.7)), lean=-0.2 * pulse(t, b, b + 0.35, 0.15))
        walk(ivy, t, -3.5, 3.4, 2.6, 3.0, t0 - 0.1, t1 + 0.6, 'smile'); ivy.arms[0].rotation_euler.x = ivy.arms[1].rotation_euler.x = 1.4; aim(P((0.3, 16.5, 4.6), (0.1, 14.5, 4.2)), (0, 0, 3.4), lens=26, fstop=6)
    elif i == 10:   # Até o peixe.
        hide_all_but([]); put(FISH, (0, 0, 0.3)); FI.location = (0.25 * math.sin(t * 3), 0, 3.5 + 0.1 * math.sin(t * 5)); FI.rotation_euler = (0, 0, 0.35 * math.sin(t * 9) + 0.2); aim(P((-0.8, 6.8, 4.4), (-0.5, 5.4, 4.2)), (0, 0, 3.65), lens=30, fstop=4)
    elif i == 11:   # Meu avô espiou uma vez,
        hide_all_but(['vovo', 'santa']); place(vovo, 1.0, 0.6, -0.35); u = ramp(t, w(56), 0.3); blind('vovo', 1 - 0.9 * u); stand(vovo, t, 'squint', arms=((2.35 * u, -0.25), (0.05, 0.1)), head=(0, -0.15)); walk(santa, t, 2, -8, -6, -8, t0 - 0.2, t1 + 0.4, 'flat')
        aim(P((-0.6, 11.5, 4.7), (-0.2, 9.0, 4.6)), (0.2, 0, 4.1), lens=26, fstop=6)
    elif i == 12:   # só pra ver se era verdade.
        hide_all_but(['vovo']); place(vovo, 0, 0, 0); blind('vovo', 0.1); stand(vovo, t, 'squint' if t < w(64) else 'shock', head=(0, 0.35 * math.sin(t * 5) * (t < w(64)))); close_up(vovo, t, t0, t1, dist=(6.6, 4.9), side=0.4, lens=30, fstop=2.5)
    elif i == 13:   # Era.
        hide_all_but([]); put(SM['vovo'][0], (0, 0, 0.3), (0, 0, 0.05), pop_in(t, t0 - 0.05)); puff(t, t0 + 0.02, 0, 0, 3.0); aim(P((0.6, 9.4, 4.4), (0.5, 8.6, 4.2)), (0, 0, 3.4), lens=28, fstop=3)
    elif i == 14:   # Todo ano, eu arrumo o cachecol dele.
        hide_all_but(['me']); put(SM['vovo'][0], (-1.1, 0, 0.3), (0, 0, -0.2)); place(me, 2.0, 0.9, WEST - 0.5); a = 0.12 * math.sin(t * 9); stand(me, t, 'sad' if t < w(71) else 'smile', arms=((1.75 + a, -0.1), (1.75 - a, -0.1)), head=(-0.12, 0.1)); aim(P((1.6, 12.5, 4.0), (1.0, 10.8, 3.8)), (0.1, 0, 3.1), lens=26, fstop=5)
    elif i == 15:   # Naquela noite, minha irmãzinha Ivy
        hide_all_but(['me', 'ivy']); place(me, RX + 1.9, -0.6, -0.1); stand(me, t, 'flat'); walk(ivy, t, RX - 4.5, 0.6, RX - 1.3, 0.4, t0 - 0.1, w(77), 'nervous')
        if t >= w(77): place(ivy, RX - 1.3, 0.4, 0.15); stand(ivy, t, 'nervous')
        aim(P((RX, 14.5, 4.6), (RX, 12.5, 4.2)), (RX, 0, 3.7), lens=25, fstop=6)
    elif i == 16:   # ouviu um barulho lá fora.
        hide_all_but(['ivy']); place(ivy, RX, 0, 0.35); u = ramp(t, w(80)); stand(ivy, t, 'nervous' if t < w(80) else 'shock', arms=((0.05, 0.1), (2.5 * u, 0.5)), head=(0, -0.35 * u)); close_up(ivy, t, t0, t1, dist=(9.4, 7.6), lens=28, fstop=3)
    elif i == 17:   # Não era ho, ho, ho.
        hide_all_but(['me', 'ivy']); place(me, RX + 1.4, 0, -0.15); stand(me, t, 'flat' if t < w(85) else 'squint', head=(0, -0.25)); place(ivy, RX - 1.4, 0.3, 0.15); sh = 0.35 * math.sin(t * 13) * (t > w(83)); stand(ivy, t, 'nervous', head=(0, sh)); aim(P((RX - 0.2, 12.4, 3.9), (RX - 0.2, 10.8, 3.7)), (RX - 0.15, 0, 3.1), lens=25, fstop=5)
    elif i == 18:   # Era choro.
        hide_all_but(['santa']); put(LAMP, (4.4, -3.2, 0)); put(SLED, (-4.6, -5.0, 0.3), (0, 0, 0.2)); place(santa, 0.6, 0, 0.35, z=-0.5); stand(santa, t, 'cry', arms=((0.75, 0.05), (0.75, 0.05)), head=(0.35 + 0.05 * math.sin(t * 16), 0), lean=0.12); santa.legs[0].rotation_euler.x = santa.legs[1].rotation_euler.x = 1.12; santa.root.location.z = -0.5
        put(GIFTS, (0.7, -0.35, 0.28), (0, 0, 0.35), 1.02); aim(P((-2.2, 15, 4.6), (-1.6, 12.5, 3.8)), (0.2, 0, 2.6), lens=26, fstop=6)
    elif i == 19:   # "Alguém precisa ir lá", ela cochichou.
        hide_all_but(['me', 'ivy']); touch('me', 'ivy'); place(me, RX + 1.25, 0, -0.35); stand(me, t, 'nervous', head=(0.1, -0.2)); place(ivy, RX - 1.1, 0.4, 0.75 - 1.5); stand(ivy, t, 'determined', arms=((0.05, 0.1), (0.05, 0.1)), head=(-0.2, 0.3)); aim(P((RX - 0.5, 11.2, 3.6), (RX - 0.3, 9.6, 3.4)), (RX - 0.1, 0, 3.0), lens=26, fstop=5)
    elif i == 20:   # Então botei a venda
        hide_all_but(['me']); place(me, RX, 0, 0); u = ramp(t, w(99), 0.25); blind('me', 0.05 + 0.95 * u); stand(me, t, 'determined', arms=((2.6 - 0.3 * u, 0.3), (2.6 - 0.3 * u, 0.3))); close_up(me, t, t0, t1, dist=(7.0, 5.6), side=0.3, lens=28, fstop=3)
    elif i == 21:   # e fui.
        hide_all_but(['me']); blind('me'); walk(me, t, 3.5, 0, -1.5, 0.4, t0 - 0.1, t1 + 0.4, 'determined'); f = FEEL(t); me.arms[0].rotation_euler.x, me.arms[1].rotation_euler.x = f[0][0], f[1][0]; x = me.root.location.x; aim((x - 3.4, 9.5, 2.8), (x, 0.2, 2.9), lens=26, fstop=4)
    elif i == 22:   # Bati no poste.
        hide_all_but(['me']); blind('me'); put(LAMP, (-1.5, 0.1, 0)); b = w(104); walk(me, t, 4.5, 0.2, -0.55, 0.2, t0 - 0.3, b, 'determined'); f = FEEL(t); me.arms[0].rotation_euler.y = -0.5; me.arms[1].rotation_euler.y = -0.5
        if t >= b: u = pulse(t, b, b + 0.35, 0.12); place(me, -0.45 + 0.55 * ramp(t, b, 0.25), 0.2, WEST - 0.3); stand(me, t, 'shock', arms=((0.6, 0.9), (0.6, 0.9)), lean=-0.25 * u); LAMP.rotation_euler = (0, -0.05 * math.sin((t - b) * 40) * (1 - min(1, (t - b) / 0.5)), 0)
        aim(P((0.2, 11.8, 3.4), (0, 10.4, 3.2)), (-0.2, 0, 3.0), lens=26, fstop=5)
    elif i == 23:   # Bati no trenó.
        hide_all_but(['me']); blind('me'); b = w(107); u = 0.12 * math.sin((t - b) * 30) * (1 - min(1, max(0, (t - b) / 0.4))) * (t > b); put(SLED, (-3.6, 0, 0.3 + abs(u))); put(DEER, (-7.4, -0.6, 0.3), (0, 0, WEST - 0.35)); walk(me, t, 4.5, 0.2, 0.0, 0.2, t0 - 0.3, b, 'determined'); me.arms[0].rotation_euler.y = -0.6; me.arms[1].rotation_euler.y = -0.6
        if t >= b: place(me, 0.05 + 0.5 * ramp(t, b, 0.25), 0.2, WEST - 0.3); stand(me, t, 'shock', arms=((0.6, 0.9), (0.6, 0.9)), lean=0.3 * pulse(t, b, b + 0.35, 0.12))
        aim(P((-1.8, 14.5, 4.4), (-1.9, 13.0, 4.2)), (-2.0, 0, 3.0), lens=25, fstop=6)
    elif i == 24:   # Bati numa barriga enorme.
        hide_all_but(['me', 'santa']); touch('me', 'santa'); blind('me'); b = w(110) + 0.1; place(santa, -1.5, 0, EAST + 0.75); stand(santa, t, 'cry' if t < b else 'shock', head=(0.2, 0)); walk(me, t, 4.5, 0.1, 0.55, 0.1, t0 - 0.2, b, 'determined')
        if t >= b: q = min(1, (t - b) / 0.35); place(me, 0.55 + 0.75 * ease_out(q), 0.1, WEST - 0.3); stand(me, t, 'shock', arms=((0.9, 0.8), (0.9, 0.8)), lean=-0.3 * pulse(t, b, b + 0.3, 0.12)); me.root.location.z = 0.3 + 0.6 * math.sin(math.pi * q)
        else: me.arms[0].rotation_euler.y = -0.5; me.arms[1].rotation_euler.y = -0.5
        aim(P((0.4, 12.5, 4.0), (0.2, 11.0, 3.9)), (-0.2, 0, 3.5), lens=26, fstop=5)
    elif i == 25:   # "Não olha pra mim", disse o Papai Noel.
        hide_all_but(['santa']); place(santa, 0, 0, 0.15); u = ramp(t, w(112), 0.3); stand(santa, t, 'cry', arms=((1.5 * u, 0.5), (1.5 * u, 0.5)), head=(0.08, 0.4 * u)); close_up(santa, t, t0, t1, dist=(8.6, 7.2), side=-0.5, up=-0.4, lens=28, fstop=4)
    elif i == 26:   # "Eu congelo todo mundo."
        hide_all_but(['santa']); put(SM['x1'][0], (4.4, -3.4, 0.3), (0, 0, -0.2)); put(SM['mom'][0], (-4.2, -3.6, 0.3), (0, 0, 0.2)); put(SM['x2'][0], (1.4, -7, 0.3)); place(santa, 0, 0, 0); stand(santa, t, 'cry', arms=((0.4, 0.75), (0.4, 0.75)), head=(0.3, 0)); aim(P((0, 15.5, 5.2), (0, 13.6, 4.8)), (0, 0, 3.7), lens=25, fstop=8)
    elif i == 27:   # A mão dele estava gelada.
        hide_all_but(['me', 'santa']); touch('me', 'santa'); blind('me'); place(santa, -1.75, 0, EAST + 0.65); stand(santa, t, 'sad', arms=((0.05, 0.1), (1.05, -0.1)), head=(0.2, 0)); place(me, 1.35, 0.3, WEST - 0.65); sh = 0.05 * math.sin(t * 38) * (t > w(128)); stand(me, t, 'nervous', arms=((1.3, -0.1), (0.1, 0.1)), head=(-0.1, sh)); aim(P((0.2, 11.2, 4.0), (0, 9.4, 3.8)), (-0.2, 0, 3.4), lens=27, fstop=5)
    elif i == 28:   # "Faz trezentos anos que eu entrego presente.
        hide_all_but(['santa']); put(SACK, (2.5, 0.3, 0.3), (0, 0, 0), 0.95); put(GIFTS, (-3.0, 0.2, 0.3)); put(SLED, (0.5, -5.0, 0.3)); place(santa, -0.1, 0, 0.05); stand(santa, t, 'sad', arms=((0.1, 0.2), (0.9 * ramp(t, w(134)), 0.5)), head=(0.1, 0.25 * ramp(t, w(134)))); aim(P((-1.2, 14, 4.6), (-0.8, 12, 4.3)), (0, 0, 3.5), lens=25, fstop=6)
    elif i == 29:   # E ninguém nunca me deu um."
        hide_all_but(['santa']); place(santa, 0, 0, -0.1); stand(santa, t, 'cry', head=(0.22 + 0.03 * math.sin(t * 14), 0)); close_up(santa, t, t0, t1, dist=(6.4, 4.9), side=0.4, lens=30, fstop=2.5)
    elif i == 30:   # Eu não tinha presente nenhum.
        hide_all_but(['me']); blind('me'); place(me, 0, 0, 0); gesture(me, t, w(144), 'shrug', 'sad'); me.set_face('sad'); close_up(me, t, t0, t1, dist=(8.6, 7.4), side=0.5, lens=28, fstop=3)
    elif i in (31, 32):   # Então dei um abraço. / E a minha venda caiu.
        hide_all_but(['me', 'santa']); touch('me', 'santa'); u = ramp(t, w(149) - 0.1, 0.35) if i == 31 else 1.0; b = w(155) - 0.05; fell = i == 32 and t >= b
        blind('me', 0 if fell else 1); place(santa, -1.35, 0, EAST + 0.75); stand(santa, t, 'shock' if t < w(155) else 'nervous', arms=((0.35, 0.55), (0.35, 0.55)), head=(0.35, 0)); place(me, lerp(3.2, 0.62, u), 0.35, WEST - 0.45); stand(me, t, 'smile', arms=((1.5 * u, 0.25), (1.5 * u, 0.25)), head=(0, -0.2))
        if fell: q = t - b; put(FALL, (0.75 + 0.5 * math.sin(q * 7), 1.0, max(0.45, 3.9 - 5.5 * q)), (0.5 * q, 0.6 * math.sin(q * 9), 0.4))
        aim(P((0.6, 11.4, 4.0), (0.3, 9.6, 3.9)) if i == 31 else P((-0.6, 9.4, 3.3), (-0.2, 8.4, 3.2)), (-0.2, 0, 3.4), lens=27, fstop=5)
    elif i == 33:   # Olhei bem na cara dele.
        hide_all_but(['me', 'santa']); place(me, 0, 0, 0.0); stand(me, t, 'shock' if t < w(158) else 'determined', head=(-0.18, 0)); place(santa, -2.2, 4.4, NORTH); stand(santa, t, 'shock'); aim(P((1.6, 8.0, 4.0), (1.0, 6.2, 3.8)), (0, 0, 3.6), lens=28, fstop=2.5)
    elif i == 34:   # E não virei neve.
        hide_all_but(['me']); place(me, 0, 0, 0.1); u = ramp(t, w(162), 0.3); stand(me, t, 'nervous' if t < w(164) else 'happy', arms=((1.2 * u, 0.15), (1.2 * u, 0.15)), head=(0.35 * u * (t < w(164)), 0)); aim(P((-0.8, 9.4, 3.8), (-0.5, 7.8, 3.6)), (0, 0, 3.1), lens=28, fstop=3)
    elif i == 35:   # Ele nunca foi mau.
        hide_all_but(['santa']); place(santa, 0, 0, 0); stand(santa, t, 'cry' if t < w(168) else 'happy', head=(0.12, 0)); close_up(santa, t, t0, t1, dist=(6.2, 5.0), side=-0.4, lens=30, fstop=2.5)
    elif i == 36:   # Ele só estava com frio.
        hide_all_but(['me', 'santa']); touch('me', 'santa'); place(santa, -0.9, 0, EAST + 0.75); stand(santa, t, 'happy', arms=((1.3, -0.15), (1.0, 0.25)), head=(0.25, 0)); place(me, 0.95, 0.55, WEST - 0.5); stand(me, t, 'happy', arms=((1.45, 0.2), (1.45, 0.2)), head=(0, 0.2)); glow(santa, 0.45 * ramp(t, w(171), 0.5)); aim(P((0.6, 10.2, 4.2), (0.3, 8.6, 4.0)), (-0.1, 0, 3.6), lens=28, fstop=4)
    elif i == 37:   # Aí pingou uma gota.
        hide_all_but([]); put(SM['vovo'][0], (0, 0, 0.3), (0, 0, 0.45)); a = w(175); SM['vovo'][1].rotation_euler.x = 0.0; tip = Vector((-math.sin(0.45) * 1.55, math.cos(0.45) * 1.55, 4.42)); q = max(0, t - a); s = ramp(t, t0, a - t0 + 0.01); z = tip.z - 13 * q * q
        if z > 0.4: put(DROP, (tip.x, tip.y, z), (0, 0, 0), 0.3 + 1.0 * s)
        aim(P((-2.6, 5.2, 4.4), (-2.3, 4.4, 4.2)), (-0.3, 0.6, 4.2), lens=30, fstop=4)
    elif i == 38:   # Um nariz de cenoura caiu no chão.
        hide_all_but([]); a = w(182) - 0.05; H = SM['vovo'][1]; put(SM['vovo'][0], (0, 0, 0.3), (0, 0, 0.1 + 0.04 * math.sin(t * 40) * (t > a - 0.3))); SM['vovo'][2].scale = (1, 1, 1) if t < a else (0.0001,) * 3
        if t >= a: q = t - a; z = 4.5 - 13 * q * q; land = q > 0.555; put(CARROT, (-0.12, 1.15 + min(q, 0.555) * 1.8, max(0.5, z) if not land else 0.5 + 0.35 * abs(math.sin((q - 0.555) * 9)) * max(0, 1 - (q - 0.555) * 3)), (-3.0 * min(q, 0.555), 0, 0.7 * min(q, 0.7)))
        d = span(t, a, a + 0.6); aim(P((-1.0, 9.4, 3.6), (-0.8, 8.6, 2.8)), (0, 0.4, 3.6 - 1.4 * sm(d)), lens=27, fstop=5)
    elif i == 39:   # E o meu avô espirrou.
        b = w(189); hide_all_but(['vovo'] if t >= b else [])
        if t < b: s = 1 + 0.06 * ramp(t, b - 0.3, 0.3); put(SM['vovo'][0], (0, 0, 0.3), (0.12 * ramp(t, b - 0.4, 0.3), 0, 0.05 * math.sin(t * 45)), s); SM['vovo'][2].scale = (0.0001,) * 3
        else: q = pulse(t, b - 0.05, b + 0.18, 0.12); place(vovo, 0, 0, 0.05); stand(vovo, t, 'scream' if t < b + 0.28 else 'happy', arms=((0.4 + 0.5 * q, 0.7), (0.4 + 0.5 * q, 0.7)), head=(0.45 * q, 0), lean=0.25 * q); puff(t, b, 0, 0, 3.0, 1.3)
        aim(P((0.6, 11.0, 4.0), (0.4, 9.6, 3.9)), (0, 0, 3.6), lens=27, fstop=4)
    elif i == 40:   # Nesta cidade, ainda é proibido olhar pro Papai Noel.
        hide_all_but(['santa', 'mom', 'dario', 'cop', 'vovo']); put(SIGN, (0, -4.8, 10.2)); place(santa, 0, 0, 0.0); stand(santa, t, 'happy', arms=((0.1, 0.12), (2.6 + 0.3 * math.sin(t * 9), 0.4)))
        for c, x, y in ((mom, 3.0, 0.2), (dario, 6.0, -0.4), (vovo, -3.0, 0.2), (cop, -6.0, -0.4)): place(c, x, y, 0.05 * x); stand(c, t, 'happy' if c is not cop else 'smile')
        put(DOG, (4.6, 2.4, 0.3), (0, 0, 0.2)); TAIL.rotation_euler = (0.4, 0, 0.8 * math.sin(t * 18)); aim(P((0, 28, 6.6), (0, 24.5, 6.0)), (0, 0, 5.6), lens=23, fstop=8)
    elif i == 41:   # Sem dar um
        hide_all_but(['me', 'ivy', 'santa']); place(santa, 0, -0.6, 0); stand(santa, t, 'happy', arms=((1.0, 0.7), (1.0, 0.7)), head=(0.15, 0)); run(me, t, 5.5, 1.2, 1.9, 0.4, t0 - 0.1, t1 + 0.1, 'happy'); run(ivy, t, -5.2, 1.4, -1.9, 0.5, t0 - 0.1, t1 + 0.1, 'happy'); aim(P((0, 14, 4.4), (0, 12.6, 4.2)), (0, 0, 3.6), lens=26, fstop=6)
    else:           # abraço primeiro.
        hide_all_but(['me', 'ivy', 'santa']); touch('me', 'santa'); touch('ivy', 'santa'); touch('me', 'ivy'); b = 0.12 * abs(math.sin((t - t0) * 6)); place(santa, 0, -0.7, 0); stand(santa, t, 'happy', arms=((0.75, 0.35), (0.75, 0.35)), head=(0.1, 0.1 * math.sin(t * 3)))
        place(me, 1.6, 0.4, WEST - 1.0); stand(me, t, 'happy' if t < w_end(203) else 'wink', arms=((1.3, 0.2), (1.3, 0.2)), head=(0, 0.35)); me.root.location.z = 0.3 + b; place(ivy, -1.55, 0.55, EAST + 1.0); stand(ivy, t, 'laugh', arms=((1.3, 0.2), (1.3, 0.2)), head=(0, -0.35)); ivy.root.location.z = 0.3 + b
        glow(santa, 0.0); aim(P((0.2, 13, 4.2), (0.1, 9.0, 4.0)), (0, 0, 3.5), lens=27, fstop=5)
