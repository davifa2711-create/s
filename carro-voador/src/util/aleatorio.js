// Gerador pseudoaleatório com semente (mulberry32) — toda aleatoriedade da simulação passa por aqui,
// para que cada execução seja reproduzível a partir da semente registrada.
export function criarRNG(semente = 1) {
  let s = semente >>> 0;
  const uniforme = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  let extra = null;
  /** Normal padrão N(0,1) por Box-Muller. */
  const normal = () => {
    if (extra !== null) { const e = extra; extra = null; return e; }
    let u = 0;
    while (u < 1e-12) u = uniforme();
    const v = uniforme();
    const r = Math.sqrt(-2 * Math.log(u));
    extra = r * Math.sin(2 * Math.PI * v);
    return r * Math.cos(2 * Math.PI * v);
  };
  return { uniforme, normal, semente };
}
