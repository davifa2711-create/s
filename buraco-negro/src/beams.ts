import {random} from 'remotion';

export type Eye = [number, number, number, number, number]; // lx, ly, rx, ry, largura do olho (frações)

const bolt = (ctx: CanvasRenderingContext2D, x0: number, y0: number, ang: number, len: number,
  jitter: number, seed: string, segs: number) => {
  const pts: [number, number][] = [[x0, y0]];
  const dx = Math.cos(ang), dy = Math.sin(ang);
  for (let i = 1; i <= segs; i++) {
    const s = (i / segs) * len;
    const off = (random(`${seed}-${i}`) - 0.5) * 2 * jitter * Math.min(1, i / 3);
    pts.push([x0 + dx * s - dy * off, y0 + dy * s + dx * off]);
  }
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (const p of pts) ctx.lineTo(p[0], p[1]);
  ctx.stroke();
  return pts;
};

// Desenha olhos brilhando + raios amarelos. `glow` 0..1 (olhos acendendo), `fire` 0..1 (raios), t em s desde a palma.
export const drawBeams = (ctx: CanvasRenderingContext2D, W: number, H: number, eye: Eye,
  frame: number, t: number, glow: number, fire: number) => {
  const [lx, ly, rx, ry, ew] = eye;
  const eyes = [[lx * W, ly * H], [rx * W, ry * H]];
  const ePx = ew * W; // largura do olho em px
  const tilt = Math.atan2(ry * H - ly * H, rx * W - lx * W);
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  eyes.forEach(([x, y], k) => {
    const side = k === 0 ? -1 : 1;
    // brilho dos olhos
    const flick = 0.85 + 0.3 * random(`f${frame}-${k}`);
    const R = ePx * (0.7 + 0.9 * glow + 0.5 * fire) * flick;
    const g = ctx.createRadialGradient(x, y, 0, x, y, R);
    g.addColorStop(0, `rgba(255,255,235,${glow})`);
    g.addColorStop(0.15, `rgba(255,235,90,${0.75 * glow})`);
    g.addColorStop(0.5, `rgba(255,190,0,${0.2 * glow})`);
    g.addColorStop(1, 'rgba(255,150,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - R, y - R, 2 * R, 2 * R);
    if (fire <= 0) return;

    // direção: para fora e um pouco para baixo, varrendo devagar, acompanhando a inclinação da cabeça
    const base = side < 0 ? Math.PI + 0.55 : -0.55 + 2 * Math.PI;
    const ang = base + tilt + side * (0.12 * Math.sin(t * 2.3 + k)) - side * 0.05;
    const len = 2600 * Math.min(1, fire * 1.4);
    const w = ePx * 0.42 * (0.8 + 0.4 * random(`w${frame}-${k}`));
    const seed = `b${frame}-${k}`;

    // camadas: halo largo, feixe amarelo, núcleo branco
    ctx.shadowColor = 'rgba(255,200,0,1)';
    ctx.shadowBlur = 30;
    ctx.strokeStyle = `rgba(255,170,0,${0.22 * fire})`;
    ctx.lineWidth = w * 2.2;
    bolt(ctx, x, y, ang, len, ePx * 0.15, seed, 14);
    ctx.shadowBlur = 25;
    ctx.strokeStyle = `rgba(255,225,40,${0.9 * fire})`;
    ctx.lineWidth = w * 1.4;
    const pts = bolt(ctx, x, y, ang, len, ePx * 0.15, seed, 14);
    ctx.shadowBlur = 0;
    ctx.strokeStyle = `rgba(255,255,230,${fire})`;
    ctx.lineWidth = w * 0.45;
    bolt(ctx, x, y, ang, len, ePx * 0.15, seed, 14);

    // faíscas elétricas saindo do feixe
    ctx.shadowColor = 'rgba(255,220,60,1)';
    ctx.shadowBlur = 18;
    for (let b = 0; b < 5; b++) {
      const i = 1 + Math.floor(random(`br${seed}-${b}`) * (pts.length - 2));
      const [bx, by] = pts[i];
      const a = ang + (random(`ba${seed}-${b}`) - 0.5) * 2.2;
      ctx.strokeStyle = `rgba(255,240,120,${0.8 * fire})`;
      ctx.lineWidth = Math.max(2, w * 0.18);
      bolt(ctx, bx, by, a, ePx * (1.5 + 3 * random(`bl${seed}-${b}`)), ePx * 0.35, `bs${seed}-${b}`, 6);
    }
  });
  ctx.restore();
};
