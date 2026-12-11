// Utilidades de álgebra 3D compartilhadas por todos os módulos (dono: agente principal).
// Vetores são arrays [x, y, z]. Quatérnios são [w, x, y, z] (escalar primeiro), unitários,
// e representam a rotação CORPO -> MUNDO. Matrizes 3x3 são arrays de 3 linhas [[...],[...],[...]].
//
// Sistemas de coordenadas (ver CONTRATO.md):
//   Mundo: X horizontal (rumo inicial), Y para cima, Z horizontal (destro: X × Y = Z). Unidade: m.
//   Corpo: x para frente (nariz), y para cima (teto), z para a direita. Origem do estado = CG.
//   Euler (ψ guinada em torno de Y do mundo, θ arfagem em torno de z, φ rolagem em torno de x):
//   R = Ry(ψ)·Rz(θ)·Rx(φ). θ > 0 nariz para cima; φ > 0 asa direita para baixo; ψ > 0 nariz para a esquerda.

export const v3 = (x = 0, y = 0, z = 0) => [x, y, z];
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
export const addScaled = (a, b, s) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const norm = (a) => Math.hypot(a[0], a[1], a[2]);
export const normalize = (a) => {
  const n = norm(a);
  return n > 1e-12 ? scale(a, 1 / n) : [0, 0, 0];
};
export const neg = (a) => [-a[0], -a[1], -a[2]];
export const clone = (a) => [a[0], a[1], a[2]];
export const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
export const lerp = (a, b, t) => a + (b - a) * t;
export const deg = (rad) => (rad * 180) / Math.PI;
export const rad = (graus) => (graus * Math.PI) / 180;

// ---------- Quatérnios ----------
export const qIdent = () => [1, 0, 0, 0];
export const qMul = (a, b) => [
  a[0] * b[0] - a[1] * b[1] - a[2] * b[2] - a[3] * b[3],
  a[0] * b[1] + a[1] * b[0] + a[2] * b[3] - a[3] * b[2],
  a[0] * b[2] - a[1] * b[3] + a[2] * b[0] + a[3] * b[1],
  a[0] * b[3] + a[1] * b[2] - a[2] * b[1] + a[3] * b[0],
];
export const qConj = (q) => [q[0], -q[1], -q[2], -q[3]];
export const qNormalize = (q) => {
  const n = Math.hypot(q[0], q[1], q[2], q[3]);
  return [q[0] / n, q[1] / n, q[2] / n, q[3] / n];
};
export const qFromAxisAngle = (eixo, ang) => {
  const e = normalize(eixo);
  const s = Math.sin(ang / 2);
  return [Math.cos(ang / 2), e[0] * s, e[1] * s, e[2] * s];
};
/** Gira vetor do CORPO para o MUNDO. */
export const qRot = (q, v) => {
  const [w, x, y, z] = q;
  // v' = v + 2w(u×v) + 2u×(u×v), u = (x,y,z)
  const tx = 2 * (y * v[2] - z * v[1]);
  const ty = 2 * (z * v[0] - x * v[2]);
  const tz = 2 * (x * v[1] - y * v[0]);
  return [
    v[0] + w * tx + (y * tz - z * ty),
    v[1] + w * ty + (z * tx - x * tz),
    v[2] + w * tz + (x * ty - y * tx),
  ];
};
/** Gira vetor do MUNDO para o CORPO. */
export const qRotInv = (q, v) => qRot(qConj(q), v);

/** Matriz de rotação corpo->mundo (colunas = eixos do corpo no mundo). */
export const qToMat = (q) => {
  const [w, x, y, z] = q;
  return [
    [1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y)],
    [2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x)],
    [2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)],
  ];
};

/** Quatérnio a partir de Euler (rad): rolagem φ, arfagem θ, guinada ψ. R = Ry(ψ)Rz(θ)Rx(φ). */
export const qFromEuler = (phi, theta, psi) =>
  qMul(qMul(qFromAxisAngle([0, 1, 0], psi), qFromAxisAngle([0, 0, 1], theta)), qFromAxisAngle([1, 0, 0], phi));

/** Euler (rad) a partir do quatérnio: { phi: rolagem, theta: arfagem, psi: guinada }. */
export const qToEuler = (q) => {
  const R = qToMat(q);
  const theta = Math.asin(clamp(R[1][0], -1, 1));
  const psi = Math.atan2(-R[2][0], R[0][0]);
  const phi = Math.atan2(-R[1][2], R[1][1]);
  return { phi, theta, psi };
};

/** Integra q com velocidade angular no CORPO ω (rad/s) por dt (s), via mapa exponencial (exato para ω constante). */
export const qIntegrate = (q, omegaCorpo, dt) => {
  const w = norm(omegaCorpo);
  if (w * dt < 1e-12) return q;
  const dq = qFromAxisAngle(omegaCorpo, w * dt);
  return qNormalize(qMul(q, dq));
};

// ---------- Matrizes 3x3 ----------
export const m3 = (a) => a.map((l) => l.slice());
export const m3Zero = () => [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
export const m3MulV = (M, v) => [
  M[0][0] * v[0] + M[0][1] * v[1] + M[0][2] * v[2],
  M[1][0] * v[0] + M[1][1] * v[1] + M[1][2] * v[2],
  M[2][0] * v[0] + M[2][1] * v[1] + M[2][2] * v[2],
];
export const m3Add = (A, B) => A.map((l, i) => l.map((x, j) => x + B[i][j]));
export const m3Scale = (A, s) => A.map((l) => l.map((x) => x * s));
export const m3Inv = (M) => {
  const [a, b, c] = M[0];
  const [d, e, f] = M[1];
  const [g, h, i] = M[2];
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-15) throw new Error('m3Inv: matriz singular');
  const k = 1 / det;
  return [
    [A * k, -(b * i - c * h) * k, (b * f - c * e) * k],
    [B * k, (a * i - c * g) * k, -(a * f - c * d) * k],
    [C * k, -(a * h - b * g) * k, (a * e - b * d) * k],
  ];
};

/** Momento de r × F somado em um acumulador {F, M}. */
export const acumular = (acc, F, r) => {
  acc.F[0] += F[0]; acc.F[1] += F[1]; acc.F[2] += F[2];
  const m = cross(r, F);
  acc.M[0] += m[0]; acc.M[1] += m[1]; acc.M[2] += m[2];
  return acc;
};
export const forcaZero = () => ({ F: [0, 0, 0], M: [0, 0, 0] });
