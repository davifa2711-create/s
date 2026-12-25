# "Nesta cidade, é proibido sorrir." Quem sorri flutua. One shot per line of story.txt (line 7 is split in two).
CAST = {
    'me': dict(top='sweater', top_fab=fab_stripes((0.98, 0.78, 0.08), (0.9, 0.35, 0.05), 1.7, 81), rib=(0.8, 0.3, 0.05), sleeve='long', pants='jeans',
               pants_fab=fab_tile('denim', None, 2.6), shoes='white', hair='messy', hair_rgb=(0.3, 0.14, 0.05), face='flat', seed=81, skin='light'),
    'ivy': dict(top='tee', top_fab=fab_flat((0.98, 0.35, 0.62), 0.02, 82), sleeve='short', pants='track', stripe=(0.98, 0.98, 0.98),
                pants_fab=fab_flat((0.45, 0.2, 0.7), 0.03, 83), shoes='white', hair='pigtails', hair_rgb=(0.95, 0.28, 0.03), face='nervous', seed=82, skin='light'),
    'cop': dict(top='police', top_fab=fab_flat((0.3, 0.45, 0.8), 0.04, 16), sleeve='short', pants='slacks', pants_fab=fab_flat((0.06, 0.08, 0.16), 0.05, 17),
                shoes='black', hair='horseshoe', hair_rgb=(0.06, 0.045, 0.035), hat='police', face='angry', seed=16, skin='tan'),
    'dad': dict(top='shirt', top_fab=fab_tile('plaid_red', None, 2.2), sleeve='long', pants='jeans', pants_fab=fab_tile('denim', None, 2.6),
                shoes='brown', hair='horseshoe', hair_rgb=(0.3, 0.14, 0.05), glasses=True, glasses_rgb=(0.05, 0.05, 0.05), face='sad', seed=84, skin='light'),
    'mom': dict(top='sweater', top_fab=fab_knit((0.12, 0.5, 0.3), (0.95, 0.9, 0.78), (0.85, 0.2, 0.15)), rib=(0.1, 0.4, 0.24), sleeve='long', pants='slacks',
                pants_fab=fab_flat((0.6, 0.5, 0.38), 0.05, 85), shoes='brown', hair='long', hair_rgb=(0.95, 0.28, 0.03), face='smile', seed=85, skin='light'),
    'dario': dict(top='tee', top_fab=fab_flat((0.1, 0.62, 0.66), 0.015, 61), sleeve='short', pants='slacks', pants_fab=fab_flat((0.35, 0.3, 0.22), 0.04, 66),
                  shoes='white', face='happy', seed=65, skin='brown'),
    'wife': dict(top='sweater', top_fab=fab_flat((0.6, 0.1, 0.45), 0.05, 73), rib=(0.45, 0.06, 0.32), sleeve='long', pants='slacks',
                 pants_fab=fab_flat((0.08, 0.08, 0.1), 0.05, 74), shoes='black', hair='bob', hair_rgb=(0.06, 0.045, 0.035), face='smile', seed=73, skin='tan'),
}
SCALE = {'me': 0.78, 'ivy': 0.6}
MUSIC = 'playful'
# first word of every shot
IDX = [0, 5, 10, 14, 19, 20, 25, 27, 31, 37, 43, 47, 57, 64, 71, 72, 73, 80, 85, 90, 95, 98, 105, 109, 112, 118, 121, 129, 135, 137, 140,
       146, 150, 154, 156, 162, 168, 173, 179, 185, 187, 192, 202, 208, 214]
SHOTS = [0.0] + [w(i) - 0.04 for i in IDX[1:]]
END_T = round(w_end(222) + 1.1, 2)
SOUNDS = [(w(4), 'whistle', -10), (w(8), 'whoosh_hat', -8), (w(19), 'whoosh_hat', -4), (w(25), 'boing', -6), (w(40), 'thud', -2), (w(41), 'thud', -4),
          (w(49), 'ding', -10), (w(71), 'pop', -4), (w(72), 'pop', -4), (w(84), 'honk', -7), (w(92), 'pop', -8), (w(97), 'honk', -4), (w(99), 'kid_laugh', -4),
          (w(107), 'gasp', -8), (w(111), 'boing', -5), (w(120), 'sting', -9), (w(135) - 1.4, 'riser', -10), (w(136), 'ding', -3), (w(137), 'whoosh_hat', -4),
          (w(144), 'pop', -5), (w(148), 'ding', -4), (w(183), 'thud', -1), (w(186), 'whoosh_hat', -4), (w(190), 'ding', -6), (w(207), 'pop', -8), (w(218), 'cheer', -13)]

# ---------------- props ----------------
AWAY = (0, -400, 0); PROPS = []
def prop(nm):
    e = empty(nm, AWAY); PROPS.append(e); return e
_blk = flat('p_blk', (0.02, 0.02, 0.025), 0.4); _wht = flat('p_wht', (0.95, 0.95, 0.95), 0.5); _fur = flat('p_fur', (0.6, 0.34, 0.12), 0.85); _furd = flat('p_furd', (0.25, 0.13, 0.05), 0.85)

SIGN = sign('placa', 'PROIBIDO\nSORRIR', (0, 0, 0), 5.4, 3.0, post=False, size=0.95, ink=(0.6, 0.01, 0.01)); PROPS.append(SIGN)
for _s in (-1, 1): box(f'placa_p{_s}', (0.3, 0.3, 4.0), (_s * 2.2, -0.1, -3.4), flat(f'placa_pm{_s}', (0.45, 0.3, 0.15), 0.6), 0.03, SIGN)

DOG = prop('dog')
box('dbody', (1.0, 2.0, 1.0), (0, 0, 1.4), _fur, 0.12, DOG); box('dhead', (1.1, 1.05, 1.0), (0, 1.25, 2.15), _fur, 0.15, DOG)
box('dsnout', (0.6, 0.5, 0.45), (0, 1.9, 1.95), _wht, 0.1, DOG); box('dnose', (0.24, 0.12, 0.18), (0, 2.17, 2.1), _blk, 0.04, DOG)
box('dtongue', (0.26, 0.36, 0.08), (0, 2.05, 1.68), flat('p_tng', (0.95, 0.25, 0.35), 0.5), 0.03, DOG)
for _s in (-1, 1):
    box(f'dear{_s}', (0.22, 0.42, 0.75), (_s * 0.6, 1.15, 2.2), _furd, 0.06, DOG); box(f'deye{_s}', (0.17, 0.05, 0.2), (_s * 0.26, 1.79, 2.38), _blk, 0.02, DOG)
    for _y in (-1, 1): box(f'dleg{_s}{_y}', (0.32, 0.32, 0.95), (_s * 0.32, _y * 0.7, 0.45), _fur, 0.05, DOG)
TAIL = empty('dtailP', (0, -1.0, 1.75), DOG); box('dtail', (0.18, 0.7, 0.18), (0, -0.3, 0.15), _furd, 0.05, TAIL)

_iron = _mat('iron', (0.33, 0.35, 0.38), 0.38, 0.85); _bolt = _mat('bolt', (0.75, 0.6, 0.25), 0.35, 0.9)
def iron_boot(nm, parent):  # leg space: the hip pivot is at z = 0, the ground at z = -2
    box(nm + 'shaft', (1.22, 1.22, 1.0), (0, 0, -1.2), _iron, 0.1, parent); box(nm + 'toe', (1.34, 1.9, 0.62), (0, 0.32, -1.68), _iron, 0.16, parent)
    box(nm + 'sole', (1.46, 2.05, 0.18), (0, 0.32, -1.98), _blk, 0.04, parent); box(nm + 'rim', (1.34, 1.34, 0.16), (0, 0, -0.74), _iron, 0.05, parent)
    for q in (-0.42, 0.0, 0.42): ellipsoid(nm + f'b{q}', (0.1, 0.1, 0.1), (q, 0.64, -1.05), _bolt, parent)
BOOTS = [prop('bootL'), prop('bootR')]      # the pair standing empty on the sidewalk
for _i, _b in enumerate(BOOTS): iron_boot(f'gb{_i}_', _b)
WORN = []                                   # the pair on his legs, built on the first frame

SHOE_M = prop('shoeM'); sneaker('shoeM_s', SHOE_M, 'brown', -1)
SHOE_I = prop('shoeI'); sneaker('shoeI_s', SHOE_I, 'white', -1)

SPOON = prop('spoon'); _met = _mat('metal', (0.8, 0.82, 0.86), 0.15, 1.0)
ellipsoid('sp_b', (0.62, 0.16, 0.85), (0, 0, 1.6), _met, SPOON); box('sp_h', (0.22, 0.14, 2.6), (0, 0, -0.3), _met, 0.06, SPOON)

BROC = prop('broc'); _bg = concrete('brocg', (0.1, 0.36, 0.07), 0.06, 0.6)
box('br_s', (0.5, 0.5, 1.0), (0, 0, 0), flat('brocs', (0.45, 0.65, 0.25), 0.7), 0.12, BROC)
for _i, (_x, _y, _z, _r) in enumerate([(0, 0, 0.95, 0.62), (-0.6, 0, 0.65, 0.45), (0.6, 0, 0.65, 0.45), (0, 0.45, 0.65, 0.45), (-0.35, 0.2, 1.1, 0.4), (0.35, 0.2, 1.1, 0.4)]):
    ellipsoid(f'br_{_i}', (_r,) * 3, (_x, _y, _z), _bg, BROC)

BIRD = prop('bird'); _bb = flat('birdb', (0.1, 0.45, 0.95), 0.7); _or = flat('birdo', (1.0, 0.5, 0.05), 0.5)
ellipsoid('bi_b', (0.7, 0.9, 0.72), (0, 0, 0), _bb, BIRD); ellipsoid('bi_t', (0.45, 0.4, 0.45), (0, 0.55, -0.2), _wht, BIRD)
bmb = box('bi_k', (0.3, 0.45, 0.2), (0, 1.0, 0.05), _or, 0.06, BIRD); bmb2 = box('bi_k2', (0.26, 0.36, 0.12), (0, 0.95, -0.22), _or, 0.04, BIRD)
for _s in (-1, 1): ellipsoid(f'bi_e{_s}', (0.27, 0.14, 0.31), (_s * 0.29, 0.72, 0.34), _wht, BIRD); ellipsoid(f'bi_p{_s}', (0.09, 0.06, 0.1), (_s * 0.27, 0.86, 0.34), _blk, BIRD)
WINGS = []
for _s in (-1, 1):
    _p = empty(f'bi_w{_s}', (_s * 0.6, 0, 0.15), BIRD); box(f'bi_wb{_s}', (1.1, 0.7, 0.12), (_s * 0.55, 0, 0), _bb, 0.05, _p); WINGS.append(_p)

BIKE = prop('bike'); _red = flat('bikered', (0.9, 0.06, 0.05), 0.3)      # rides towards its local +Y
def _wheel(nm, y):
    bpy.ops.mesh.primitive_torus_add(major_radius=0.85, minor_radius=0.11, location=(0, y, 0.95), rotation=(0, math.pi / 2, 0)); o = bpy.context.object
    o.name = nm; o.parent = BIKE; o.data.materials.append(_blk); box(nm + 'sp', (0.05, 1.6, 0.07), (0, y, 0.95), _wht, 0, BIKE); box(nm + 'sp2', (0.05, 0.07, 1.6), (0, y, 0.95), _wht, 0, BIKE)
_wheel('whF', 1.4); _wheel('whB', -1.4)
box('bk1', (0.16, 2.3, 0.16), (0, 0, 1.75), _red, 0.04, BIKE); box('bk2', (0.14, 0.14, 1.9), (0, 1.25, 1.8), _red, 0.04, BIKE); box('bk3', (0.14, 0.14, 1.3), (0, -0.9, 1.45), _red, 0.04, BIKE)
box('bk4', (1.7, 0.14, 0.14), (0, 1.2, 2.8), _blk, 0.04, BIKE); box('bk5', (0.5, 0.8, 0.18), (0, -0.8, 2.15), _blk, 0.06, BIKE)

_cl = flat('cloud', (0.98, 0.98, 1.0), 1.0)
for _i, (_x, _y, _z, _s) in enumerate([(-26, -75, 62, 1.3), (22, -85, 72, 1.6), (-8, -95, 88, 1.8), (40, -70, 54, 1.0), (-45, -90, 80, 1.5), (8, -80, 50, 0.9)]):
    for _j, (_dx, _dz, _r) in enumerate([(0, 0, 5), (-5, -1, 3.6), (5, -1, 3.8), (2, 2, 3.8), (-9, -2, 2.4), (9, -2, 2.5)]):
        ellipsoid(f'cl{_i}_{_j}', (_r * _s, _r * 0.7 * _s, _r * 0.75 * _s), (_x + _dx * _s, _y, _z + _dz * _s), _cl)
MOON = prop('moon'); _mm = flat('moonm', (1, 0.97, 0.85), 1.0); _mb = _mm.node_tree.nodes['Principled BSDF']
_mb.inputs['Emission Color'].default_value = (1, 0.95, 0.78, 1); _mb.inputs['Emission Strength'].default_value = 2.2; ellipsoid('moon_s', (9, 2, 9), (0, 0, 0), _mm, MOON)
_DAY = (sun.energy, tuple(sun.color), wt.nodes['Background'].inputs['Strength'].default_value)


def span(t, a, b): return min(1.0, max(0.0, (t - a) / max(1e-3, b - a)))
def night(on):
    sun.energy = 2.4 if on else _DAY[0]; sun.color = (0.55, 0.68, 1.0) if on else _DAY[1]
    wt.nodes['Background'].inputs['Strength'].default_value = 0.22 if on else _DAY[2]
def put(o, loc, rot=(0, 0, 0), s=1.0): o.location = loc; o.rotation_euler = rot; o.scale = (s,) * 3
def worn(on):
    if not WORN:
        for i, lg in enumerate(C['cop'].legs):
            e = empty(f'worn{i}', (0, 0, 0), lg); iron_boot(f'wb{i}_', e); WORN.append(e)
    for e in WORN: e.scale = (1, 1, 1) if on else (0.0001,) * 3
def barefoot(name, side, on):
    for o in bpy.data.objects:
        if o.name.startswith(f'{name}_shoe{side}_'): o.hide_render = on
    if name not in SOCKS:  # a striped sock under the missing shoe
        lg = C[name].legs[(side + 1) // 2]; c1, c2 = {'mom': ((0.9, 0.1, 0.1), (0.95, 0.95, 0.95)), 'ivy': ((0.1, 0.75, 0.75), (0.95, 0.95, 0.95))}[name]
        SOCKS[name] = [box(f'{name}_sock{j}', (1.03, 1.03, 0.17), (0, 0, -1.92 + 0.17 * j), flat(f'{name}_sockm{j}', c1 if j % 2 == 0 else c2, 0.8), 0.03, lg) for j in range(4)]
    for o in SOCKS[name]: o.hide_render = not on
SOCKS = {}
UP = ((0.25, 1.15), (0.25, 1.15))                                        # floating arms
def fly(c, t, x, y, z, yaw=SOUTH, face='happy', arms=UP, head=(0, 0), tilt=0.0):
    """Floating: arms out, legs dangling, a slow bob."""
    place(c, x, y, yaw, z=z + 0.12 * math.sin(t * 3)); a = 0.12 * math.sin(t * 5)
    c.pose(arms=((arms[0][0] + a, arms[0][1]), (arms[1][0] - a, arms[1][1])), legs=(0.25 + a, -0.2 - a), head=head, lean=0.04); c.root.rotation_euler.y = tilt; c.set_face(face)
def boots_walk(t, x0, y0, x1, y1, a, b, face='angry'): walk(C['cop'], t, x0, y0, x1, y1, a, b, face, speed_phase=0.8)


def shot(t):
    i = max(k for k, s0 in enumerate(SHOTS[:-1]) if s0 <= t + 1e-6); t0, t1 = SHOTS[i], SHOTS[i + 1]; k = span(t, t0, t1)
    me, ivy, cop, dad, mom, dario, wife = (C[n] for n in ('me', 'ivy', 'cop', 'dad', 'mom', 'dario', 'wife'))
    for p in PROPS: p.location = AWAY
    night(i in (41, 42)); worn(i < 38); barefoot('mom', -1, i in (12, 41, 42, 43)); barefoot('ivy', -1, 23 <= i)
    P = lambda a, b: push(t, t0, t1, a, b)
    HOLD_ME = ((0.15, 1.0), (0.05, 0.12)); HOLD_IVY = ((0.05, 0.12), (0.15, 1.25))   # me at +x, ivy at -x: the inner arms

    if i == 0:      # Nesta cidade, é proibido sorrir.
        hide_all_but(['cop']); put(SIGN, (2.5, -2.0, 4.6)); place(cop, -2.2, 0.2, -0.15); gesture(cop, t, w(3) - 0.2, 'point', 'angry'); cop.set_face('angry')
        aim(P((0.6, 27, 4.8), (0.5, 19.5, 4.5)), (0.5, 0, 4.0), lens=27, fstop=5)
    elif i == 1:    # Porque quem sorri sai flutuando.
        hide_all_but(['wife']); u = ramp(t, w(7), 1.0)
        if u <= 0: place(wife, 0, 0, SOUTH); stand(wife, t, 'smile')
        else: fly(wife, t, 0, 0, 0.3 + 5.5 * u * u, face='shock' if t > w(9) else 'smile', arms=((0.25, 1.15 * u), (0.25, 1.15 * u)))
        z = wife.root.location.z; aim(P((-2.5, 11, 3.2), (-1.5, 9.5, 2.6)), (0, 0, 3.6 + (z - 0.3) * 0.75), lens=27, fstop=3)
    elif i == 2:    # E ninguém nunca voltou.
        hide_all_but(['wife']); fly(wife, t, 0, -10, 30 + 16 * k, face='scream'); aim(P((3, 10, 2.5), (3, 10, 2.5)), (0, -10, 27 + 14 * k), lens=30, fstop=8, roll=0.06 * k)
    elif i == 3:    # Seu Dário ganhou um cachorrinho.
        hide_all_but(['dario']); place(dario, 1.2, -0.4, -0.25); u = ramp(t, w(17)); stand(dario, t, 'starry' if t > w(17) else 'flat', arms=((3.0 * u, 0.1 - 0.65 * u), (3.0 * u, 0.1 - 0.65 * u)))
        put(DOG, (-1.6, 0.4, 0.3), (0, 0, 0.25)); TAIL.rotation_euler = (0.4, 0, 0.7 * math.sin(t * 16)); aim(P((-0.6, 17, 4.4), (-0.3, 14.5, 4.0)), (0.1, 0, 3.6), lens=27, fstop=4)
    elif i == 4:    # Sumiu.
        hide_all_but(['dario']); fly(dario, t, 1.2, -0.4, 0.3 + 26 * k ** 1.6, face='happy'); put(DOG, (-1.6, 0.4, 0.3), (0, 0, 0.25)); aim(P((-0.6, 13, 3.4), (-0.6, 12.5, 3.4)), (0, 0, 4.6), lens=23, fstop=4)
    elif i == 5:    # O cachorrinho também ficou feliz.
        hide_all_but([]); put(DOG, (0, 0, 0.3 + 0.25 * abs(math.sin(t * 9))), (0, 0, 0.35)); TAIL.rotation_euler = (0.4, 0, 0.9 * math.sin(t * 20)); aim(P((-2.6, 7.2, 2.4), (-2.0, 5.6, 2.1)), (-0.2, 0.6, 1.9), lens=30, fstop=2)
    elif i == 6:    # Sumiu também.
        hide_all_but([]); put(DOG, (0, 0, 0.3 + 9 * k ** 1.4), (0.35 * k, 0, 0.35 + 2.2 * k)); TAIL.rotation_euler = (0.4, 0, 0.9 * math.sin(t * 20)); aim(P((-1.5, 11, 2.2), (-1.5, 10.5, 2.0)), (0, 0, 2.6 + 6.0 * k ** 1.4), lens=25, fstop=4)
    elif i == 7:    # Por isso, toda manhã,
        hide_all_but(['cop']); boots_walk(t, 9, 0.6, -1, 0.6, t0 - 0.3, t1 + 0.6); x = cop.root.location.x; aim((x - 8.5 + k, 6.2, 1.5), (x, 0.4, 3.7), lens=27, fstop=2.5)
    elif i == 8:    # o guarda Severo confere nossos rostos.
        hide_all_but(['cop', 'me', 'ivy']); place(me, 0.0, -0.2, 0); stand(me, t, 'flat'); place(ivy, -2.7, 0, 0); stand(ivy, t, 'nervous')
        place(cop, lerp(5.6, 2.9, sm(k)), 2.6, NORTH + 0.6); stand(cop, t, 'squint', head=(0.25, 0.3 * math.sin(t * 3))); aim(P((-3.0, 22, 5.8), (-2.0, 19.5, 5.2)), (0.4, 0.8, 3.3), lens=25, fstop=5)
    elif i == 9:    # Ele usa botas de ferro enormes.
        hide_all_but(['cop']); boots_walk(t, 3.4, 0, -2.6, 0, t0 - 0.2, t1 + 0.4); x = cop.root.location.x; aim((x - 4.6, 4.0, 1.0), (x - 0.2, 0, 1.2), lens=27, fstop=2.4)
    elif i == 10:   # Ninguém sabe por quê.
        hide_all_but(['me']); place(me, 0, 0, 0); gesture(me, t, t0 + 0.1, 'shrug', 'squint'); close_up(me, t, t0, t1, dist=(8.2, 7.2), lens=28)
    elif i == 11:   # Minha mãe sorriu quando eu aprendi a andar de bicicleta.
        hide_all_but(['me', 'mom']); touch('me', 'mom'); x = lerp(4.0, -2.2, k); put(BIKE, (x, 1.6, 0.3), (0, 0, WEST))
        place(me, x + 0.6, 1.6, WEST, z=0.95); a = math.sin(t * 13) * 0.35; me.pose(arms=((1.15, 0.0), (1.15, 0.0)), legs=(0.75 + a, 0.75 - a), lean=0.12); me.set_face('happy' if t < w(53) else 'shock')
        u = ramp(t, w(49), 1.5); fly(mom, t, 2.2, -2.6, 0.3 + 3.2 * u * u, face='happy', arms=((0.3, 0.2 + u), (0.3, 0.2 + u))) if u > 0 else (place(mom, 2.2, -2.6, 0), stand(mom, t, 'happy'))
        aim(P((-3.5, 16.5, 4.6), (-3.0, 15, 4.6)), (0.4, 0, 3.8), lens=24, fstop=4)
    elif i == 12:   # Só me sobrou o sapato esquerdo dela.
        hide_all_but(['me']); place(me, 0, 0, 0); stand(me, t, 'sad', arms=((1.1, -0.1), (1.1, -0.1)), head=(0.3, 0)); put(SHOE_M, (0, 1.75, 4.55), (0, 0, 1.0), 1.0)
        aim(P((-2.6, 8.4, 4.4), (-2.1, 7.0, 4.2)), (0, 0.5, 3.3), lens=29, fstop=4)
    elif i == 13:   # Minha irmãzinha Ivy acha graça de tudo.
        hide_all_but(['ivy']); place(ivy, 0, 0, 0); stand(ivy, t, 'grin' if t > w(68) else 'nervous', arms=((0.9, 0.2), (0.9, 0.2)), head=(0, 0.15 * math.sin(t * 9))); bounce(ivy, t, 0.12, 9); close_up(ivy, t, t0, t1, dist=(9.0, 7.6), lens=28)
    elif i == 14:   # Colher.
        hide_all_but(['ivy']); place(ivy, -0.9, 0, -0.5); stand(ivy, t, 'starry', head=(-0.05, -0.1)); put(SPOON, (1.0, 1.0, 2.9 + 0.1 * math.sin(t * 8)), (0, 0.25 * math.sin(t * 9), 0), 0.8); aim(P((0.1, 10.2, 3.2), (0.1, 9.2, 3.1)), (0.0, 0, 2.8), lens=28, fstop=3)
    elif i == 15:   # Joelho.
        hide_all_but(['ivy']); place(ivy, 0, 0, 0.15); stand(ivy, t, 'nervous', head=(0.5, 0)); ivy.legs[1].rotation_euler.x = 1.2; aim(P((-0.8, 6.8, 2.6), (-0.6, 6.0, 2.4)), (0, 0.3, 2.2), lens=28, fstop=3)
    elif i == 16:   # Hoje, o guarda chegou bem perto dela.
        hide_all_but(['cop', 'ivy', 'me']); touch('cop', 'ivy'); place(ivy, -1.8, 0, WEST * -1 + 0.6); stand(ivy, t, 'nervous', head=(-0.25, 0)); place(me, -4.2, -1.2, -0.7); stand(me, t, 'nervous')
        x = lerp(5.0, 1.7, sm(k * 1.3)); place(cop, x, 0, WEST - 0.45); stand(cop, t, 'squint', head=(0.4 * k, 0), lean=-0.32 * sm(k * 1.3 - 0.3)); aim(P((-0.8, 14.5, 3.4), (-0.6, 12.8, 3.1)), (-0.3, 0, 3.1), lens=26, fstop=4)
    elif i in (17, 20):  # E a bota dele rangeu. / Rangeu de novo.
        hide_all_but(['cop']); place(cop, 0, 0, 0.5); stand(cop, t, 'flat'); q = w(84) if i == 17 else w(95); u = pulse(t, q - 0.05, q + 0.35, 0.12)
        cop.legs[0].rotation_euler = (0.32 * u, 0.06 * math.sin(t * 60) * u, 0); d = 1.5 if i == 17 else 1.25; aim(P((-3.4 * d, 5.0 * d, 1.5), (-2.8 * d, 4.2 * d, 1.2)), (-0.2, 0.2, 1.1), lens=28, fstop=2.5)
    elif i == 18:   # Não pareceu barulho de bota.
        hide_all_but(['ivy', 'me']); place(me, 1.5, -0.6, -0.2); stand(me, t, 'shock', head=(0.1, 0.3)); place(ivy, -1.2, 0.3, 0.1); stand(ivy, t, 'shock' if t < w(88) else 'grin', head=(0, 0.1 * math.sin(t * 22) * ramp(t, w(88)))); aim(P((0, 11.6, 3.3), (0, 10.0, 3.1)), (0.1, 0, 3.0), lens=27, fstop=3)
    elif i == 19:   # "Pensa em brócolis", eu cochichei.
        hide_all_but(['ivy', 'me']); touch('ivy', 'me'); place(me, 1.35, -0.3, 0.75); stand(me, t, 'nervous', lean=-0.12, arms=((0.05, 0.1), (0.05, 0.1))); place(ivy, -1.3, 0.2, -0.05); stand(ivy, t, 'nervous', head=(-0.15, 0))
        s = ramp(t, w(92), 0.22); put(BROC, (-1.3, 0.2, 4.7), (0, 0, t * 2), 0.001 + 0.85 * s); aim(P((0, 12.2, 3.9), (0, 11.0, 3.8)), (0, 0, 3.6), lens=27, fstop=4)
    elif i == 21:   # Ivy riu tanto que saiu do chão.
        hide_all_but(['ivy', 'me']); place(me, 2.2, -1.2, 0.4); stand(me, t, 'shock', head=(-0.25 * k, 0)); u = ramp(t, w(101), 1.1); fly(ivy, t, -0.9, 0, 0.3 + 3.4 * u, face='laugh', arms=((0.6, 0.5 + 0.6 * u), (0.6, 0.5 + 0.6 * u)), head=(-0.15, 0.12 * math.sin(t * 18)))
        aim(P((-0.6, 11, 2.4), (-0.6, 10.2, 2.4)), (0.1, 0, 3.0 + 1.3 * u), lens=25, fstop=4)
    elif i == 22:   # Agarrei o sapato dela.
        hide_all_but(['ivy', 'me']); touch('ivy', 'me'); fly(ivy, t, 0.35, 0.2, 5.3 + 0.35 * k, face='shock', head=(0.5, 0)); place(me, 0, -0.2, 0, z=0.3 + 0.35 * k); stand(me, t, 'determined', arms=((2.95, 0.05), (2.95, 0.05)), head=(-0.35, 0)); me.root.location.z = 0.3 + 0.35 * k
        aim(P((-4.0, 12.5, 4.0), (-3.4, 11.4, 4.2)), (0.1, 0, 5.0), lens=25, fstop=4)
    elif i == 23:   # O sapato saiu.
        hide_all_but(['ivy', 'me']); place(me, 0, 0, 0); stand(me, t, 'shock', arms=((1.2, -0.1), (1.2, -0.1)), head=(-0.2 * k, 0)); put(SHOE_I, (0, 1.8, 4.5), (0, 0, 1.0), 0.95); fly(ivy, t, -0.4, -2.5, 6.2 + 9 * k, face='scream', head=(0.4, 0)); aim(P((-1.4, 11, 4.2), (-1.0, 9.6, 4.0)), (0, 0, 3.9), lens=25, fstop=5)
    elif i == 24:   # "Deixa ela ir", disse o guarda.
        hide_all_but(['cop']); place(cop, 0, 0, 0.1); gesture(cop, t, t0 + 0.1, 'stop', 'flat'); cop.set_face('flat'); close_up(cop, t, t0, t1, dist=(9.4, 8.4), side=-0.8, lens=28)
    elif i == 25:   # "Ninguém nunca volta."
        hide_all_but(['cop']); place(cop, 0, 0, -0.1); stand(cop, t, 'sad' if t > w(120) else 'flat', head=(-0.12 * k, 0)); close_up(cop, t, t0, t1, dist=(6.4, 5.4), side=0.6, up=-0.9, lens=30)
    elif i == 26:   # Mas minha irmã estava lá em cima, sozinha.
        hide_all_but(['ivy']); fly(ivy, t, 0, -8, 33 + 3.0 * k, face='cry', head=(0.35, 0.2 * math.sin(t * 2)), arms=((0.9, 0.5), (0.9, 0.5))); z = ivy.root.location.z; aim(P((-3.5, 5, z - 1.0), (-3.0, 8, z - 1.6)), (0, -8, z + 3.0), lens=26, fstop=6)
    elif i == 27:   # Então olhei bem na cara dele.
        hide_all_but(['me', 'cop']); place(me, 0, 0, 0.0); stand(me, t, 'determined', head=(-0.12, 0)); place(cop, -1.9, 4.6, NORTH); stand(cop, t, 'angry'); aim(P((1.6, 8.2, 4.3), (1.1, 6.6, 4.1)), (0, 0, 3.6), lens=28, fstop=2)
    elif i == 28:   # E sorri.
        hide_all_but(['me']); place(me, 0, 0, 0); stand(me, t, 'smile' if t > w(136) - 0.05 else 'determined'); close_up(me, t, t0, t1, dist=(5.6, 4.8), side=0.3, lens=32)
    elif i == 29:   # Passei dos telhados.
        hide_all_but(['me']); fly(me, t, 1.5, -24, 14 + 20 * k, face='happy', arms=((3.0, -0.55), (3.0, -0.55)), head=(-0.05, 0)); z = me.root.location.z; aim((-1.5, -10, z + 3.0), (1.3, -24, z + 2.6), lens=22, fstop=6)
    elif i == 30:   # Passei de um passarinho muito surpreso.
        hide_all_but(['me']); put(BIRD, (-1.5, 1.2, 43.2 + 0.15 * math.sin(t * 6)), (0, 0, -0.15 + 0.5 * ramp(t, w(143))), 0.85); f = 0.7 * math.sin(t * 26); WINGS[0].rotation_euler.y = f; WINGS[1].rotation_euler.y = -f
        fly(me, t, 1.4, -0.6, 37.5 + 7.5 * k, face='happy', arms=((0.1, 0.35), (0.3, 1.1)), head=(0.1, 0.35)); aim(P((0.2, 14.0, 44.2), (0.0, 12.6, 43.9)), (0.2, 0, 43.4), lens=25, fstop=5)
    elif i == 31:   # Peguei a mão dela.
        hide_all_but(['me', 'ivy']); touch('me', 'ivy'); g = 1 - sm(k * 1.5); fly(me, t, 1.75 + 1.3 * g, 0, 46 - 1.2 * g, face='determined' if k < 0.6 else 'happy', arms=HOLD_ME); fly(ivy, t, -1.45 - 0.5 * g, 0, 46.3, face='cry' if k < 0.6 else 'happy', arms=HOLD_IVY)
        aim(P((0, 12, 50.5), (0, 10.4, 49.5)), (0.1, 0, 48.4), lens=26, fstop=5)
    elif i == 32:   # E, devagarinho, nós descemos.
        hide_all_but(['me', 'ivy']); touch('me', 'ivy'); z = lerp(19, 8.5, k); fly(me, t, 1.75, -18, z, arms=HOLD_ME, tilt=0.06 * math.sin(t * 2)); fly(ivy, t, -1.45, -18, z + 0.3, arms=HOLD_IVY, tilt=0.06 * math.sin(t * 2)); aim((-3.0, 0, z + 0.5), (0.2, -18, z + 2.0), lens=22, fstop=6)
    elif i == 33:   # Ainda sorrindo.
        hide_all_but(['me', 'ivy']); touch('me', 'ivy'); z = lerp(1.6, 0.3, sm(k * 1.4)); fly(me, t, 1.55, 0, z, face='happy', arms=HOLD_ME, head=(0, 0.25)); fly(ivy, t, -1.35, 0, z + 0.2 * (1 - k), face='laugh', arms=HOLD_IVY, head=(0, -0.2)); aim(P((0, 11.6, z + 3.0), (0, 10.4, z + 2.9)), (0.1, 0, z + 2.7), lens=27, fstop=3)
    elif i == 34:   # Só vai embora quem flutua sozinho.
        hide_all_but(['me', 'ivy']); touch('me', 'ivy'); place(me, 1.5, 0, 0.1); stand(me, t, 'shock' if t < w(160) else 'starry', arms=HOLD_ME, head=(0, 0.2)); place(ivy, -1.35, 0.1, 0); stand(ivy, t, 'smile', arms=HOLD_IVY); aim(P((2.8, 8.2, 3.9), (2.2, 6.4, 3.7)), (1.0, 0, 3.3), lens=28, fstop=2.5)
    elif i == 35:   # Ninguém voltava porque ninguém ia buscar.
        hide_all_but(['me', 'ivy', 'cop', 'dad']); touch('me', 'ivy'); place(me, 0.9, 0.3, 0.2); stand(me, t, 'determined', arms=HOLD_ME); me.arms[1].rotation_euler.x = 2.7 * ramp(t, w(165)); place(ivy, -1.9, 0.4, 0); stand(ivy, t, 'smile', arms=HOLD_IVY); hu = -0.4 * ramp(t, w(165))
        place(dad, 4.2, -1.4, -0.1); stand(dad, t, 'shock', head=(hu, 0)); place(cop, -5.0, -1.4, 0.15); stand(cop, t, 'shock', head=(hu, 0)); aim(P((0.2, 25, 5.4), (0, 22.5, 5.0)), (-0.3, 0, 3.8), lens=23, fstop=6)
    elif i == 36:   # O queixo do guarda tremeu.
        hide_all_but(['cop']); place(cop, 0, 0, 0.05); stand(cop, t, 'sad', head=(0.08 + 0.02 * math.sin(t * 45), 0.03 * math.sin(t * 38))); close_up(cop, t, t0, t1, dist=(6.0, 4.9), side=0.4, lens=32)
    elif i == 37:   # "Minha esposa está lá em cima."
        hide_all_but(['cop']); place(cop, 0, 0, 0.25); stand(cop, t, 'cry', head=(-0.3 * ramp(t, w(176)), 0), arms=((0.05, 0.1), (2.7 * ramp(t, w(176)), -0.3))); aim(P((-2.2, 10.5, 3.4), (-1.8, 9.2, 3.0)), (0, 0, 4.3), lens=27, fstop=3)
    elif i == 38:   # Ele tirou as botas de ferro.
        hide_all_but(['cop']); u = ramp(t, w(182), 0.4); place(cop, 0.6, -2.6, 0.15); stand(cop, t, 'determined'); cop.root.location.z = 0.3 + 0.7 * u
        bpy.context.view_layer.update(); order = sorted((0, 1), key=lambda k: cop.legs[k].matrix_world.translation.x)
        for b, k, x, r, a in ((BOOTS[0], order[0], -0.1, 0.55, w(180)), (BOOTS[1], order[1], 1.8, 0.1, w(182))):  # each boot leaves its own foot
            q = ramp(t, a, 0.3); on = t <= a; WORN[k].scale = (1, 1, 1) if on else (0.0001,) * 3; h = cop.legs[k].matrix_world.translation
            put(b, AWAY if on else (h.x + (x - h.x) * q, h.y + (1.2 - h.y) * q, h.z + (2.3 - h.z) * q + 1.3 * math.sin(math.pi * q)), (0, 0, 0.15 + (r - 0.15) * q))
        aim(P((-1.6, 13.0, 2.4), (-1.2, 11.6, 2.1)), (0.7, 0, 2.9), lens=25, fstop=6)
    elif i == 39:   # E sorriu.
        hide_all_but(['cop']); u = ramp(t, w(186), 0.6); fly(cop, t, 0, -1.6, 0.6 + 7 * u * u, face='happy', arms=((3.0, -0.55), (3.0, -0.55))); put(BOOTS[0], (-0.8, 1.0, 2.3), (0, 0, 0.3)); put(BOOTS[1], (0.9, 1.0, 2.3), (0, 0, -0.2)); aim(P((-0.6, 11.5, 2.4), (-0.6, 11, 2.4)), (0, 0, 4.0 + 3.5 * u * u), lens=24, fstop=4)
    elif i == 40:   # Aí meu pai sorriu também.
        hide_all_but(['dad']); u = ramp(t, w(190), 0.9); fly(dad, t, 0, 0, 0.3 + 1.6 * u, face='smile' if t > w(189) else 'sad', arms=((0.2, 0.1 + 0.9 * u), (0.2, 0.1 + 0.9 * u))); hz = dad.root.location.z; aim(P((-1.0, 8.4, hz + 4.4), (-0.7, 6.8, hz + 4.3)), (0, 0, hz + 4.2), lens=30, fstop=2.5)
    elif i == 41:   # Naquela noite, ele desceu de mãos dadas com a mamãe.
        hide_all_but(['dad', 'mom']); touch('dad', 'mom'); z = lerp(17, 8.0, sm(k)); hold = ((0.15, 0.8), (0.05, 0.12)); hold2 = ((0.05, 0.12), (0.15, 0.8)); fly(dad, t, 2.2, -16, z, face='happy', arms=hold); fly(mom, t, -2.2, -16, z, face='happy', arms=hold2)
        put(MOON, (4.0, -78, 68)); aim((-1.5, 6, 6), (0, -16, z + 4.0), lens=22, fstop=8)
    elif i == 42:   # Ela estava com um sapato só.
        hide_all_but(['mom', 'dad']); touch('mom', 'dad'); place(mom, -1.0, 0, 0.05); stand(mom, t, 'happy', arms=((0.05, 0.12), (0.1, 0.5))); mom.legs[0].rotation_euler.x = 0.45 * abs(math.sin(t * 7)); place(dad, 2.9, -0.3, 0); stand(dad, t, 'happy', arms=((0.1, 0.5), (0.05, 0.12)))
        aim(P((-2.2, 11.0, 3.0), (-1.8, 8.6, 2.0)), (-0.6, 0, 2.2 - 0.6 * k), lens=26, fstop=5)
    elif i == 43:   # Nesta cidade, ainda é proibido sorrir.
        hide_all_but(['cop', 'wife', 'mom', 'dad']); touch('cop', 'wife'); touch('mom', 'dad'); put(SIGN, (0, -4.6, 7.6)); h1 = ((0.15, 0.8), (0.05, 0.12)); h2 = ((0.05, 0.12), (0.15, 0.8))
        fly(cop, t, 5.6, 0, 0.7, face='smile', arms=h1); fly(wife, t, 1.7, 0, 0.7, face='smile', arms=h2); fly(dad, t, -1.7, 0.2, 0.8, face='smile', arms=h1); fly(mom, t, -5.6, 0.2, 0.8, face='smile', arms=h2); aim(P((0, 29, 6), (0, 26, 5.6)), (0, 0, 5.0), lens=22, fstop=6)
    else:           # A não ser que alguém segure a sua mão.
        hide_all_but(['me', 'ivy']); touch('me', 'ivy'); z = 0.3 + 1.4 * sm(k); fly(me, t, 1.7, 0, z, face='happy' if t < w(222) else 'wink', arms=HOLD_ME); fly(ivy, t, -1.45, 0, z + 0.2, face='laugh' if t > w(221) else 'smile', arms=HOLD_IVY); aim(P((0.2, 13.5, 3.6), (0.1, 9.8, 4.0)), (0.1, 0, 2.9 + 1.0 * sm(k)), lens=26, fstop=3.5)
