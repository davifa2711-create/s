// Agente 21 — conferência de sinais e sistemas de coordenadas na montagem (src/sim/veiculo.js) e nos módulos.
// Uso: node avaliacao/a21_sinais.mjs   (imprime OK/FALHA por item)
import { readFileSync } from 'node:fs';
import { Simulacao, COMANDO_NEUTRO } from '../src/sim/veiculo.js';
import { Rotor } from '../src/rotores/rotor.js';
import { Aerodinamica } from '../src/aero/aerodinamica.js';
import { calcularMassaInercia } from '../src/fisica/inercia.js';
import { add, sub, cross, scale, norm, dot, qRot, qFromEuler, qToEuler } from '../src/util/vetor.js';

const p = JSON.parse(readFileSync(new URL('../projeto.json', import.meta.url), 'utf8'));
const W = p.massa.mtow_kg * p.constantes.g;
const mi = calcularMassaInercia(p);
const cg = mi.cg_O_m;
let nOk = 0, nF = 0;
const ok = (nome, cond, info = '') => { cond ? nOk++ : nF++; console.log(`${cond ? 'OK   ' : 'FALHA'} ${nome}${info ? '  — ' + info : ''}`); };
const f3 = (v) => '[' + v.map((x) => x.toFixed(3)).join(', ') + ']';

// 1) Quatérnio / Euler: θ > 0 nariz para cima; ψ > 0 nariz para a esquerda; φ > 0 asa direita para baixo
{
  const xN = qRot(qFromEuler(0, 0.2, 0), [1, 0, 0]);
  ok('θ>0 levanta o nariz (x_corpo·Y > 0)', xN[1] > 0, f3(xN));
  const xP = qRot(qFromEuler(0, 0, 0.2), [1, 0, 0]);
  ok('ψ>0 nariz para a esquerda (x_corpo·Z < 0)', xP[2] < 0, f3(xP));
  const zF = qRot(qFromEuler(0.2, 0, 0), [0, 0, 1]);
  ok('φ>0 asa direita desce (z_corpo·Y < 0)', zF[1] < 0, f3(zF));
  const e = qToEuler(qFromEuler(0.1, -0.2, 0.3));
  ok('qToEuler inverte qFromEuler', Math.abs(e.phi - 0.1) + Math.abs(e.theta + 0.2) + Math.abs(e.psi - 0.3) < 1e-12);
}

// 2) Conversão cg_O_m: posições do rotor, asa e rodas relativas ao CG
{
  const s = new Simulacao(p, { estadoInicial: { pairando: 50 } });
  for (let i = 0; i < 4; i++) {
    const r = s.rotores[i].posicao;
    ok(`rotor ${i + 1}: posicao + cg = posicoes_m`, norm(sub(add(r, cg), p.rotores.posicoes_m[i])) < 1e-12, f3(r));
  }
  ok('estado inicial pairando: y_CG = h + 1,0 + cg_y + altura', Math.abs(s.estado.pos[1] - (1.0 + cg[1] + 50)) < 1e-12);
  const s2 = new Simulacao(p, { estadoInicial: 'chao' });
  s2.rodar(2);
  ok('em repouso no chão, O fica ≈ 1,0 m acima do chão', Math.abs(s2.estado.pos[1] - cg[1] - 1.0) < 0.02, `y_O = ${(s2.estado.pos[1] - cg[1]).toFixed(4)} m, ΣFz = ${s2.tele.rodas.forcas_normais_N.reduce((a, b) => a + b, 0).toFixed(0)} N (W = ${W.toFixed(0)})`);
  ok('contato casco não toca parado sobre as rodas', !s2._ultimoRes.resCasco.tocando);
}

// 3) Rotor: torque de reação = +sentido·Q·eixo; empuxo +y; momento r×F
{
  for (const i of [0, 1]) {
    const r = new Rotor(p, i, cg);
    let res;
    for (let k = 0; k < 480; k++) res = r.passo(p.simulacao.dt_s, { T_cmd_N: W / 4, delta_cmd_rad: 0, abertura_braco_cmd: 1, u_ar_corpo: [0, 0, 0], rho: 1.225 });
    const reac = sub(res.M, cross(res.posicao_corpo_cg, res.F));
    ok(`rotor ${i + 1} (sentido ${p.rotores.sentido[i]}): reação = sentido·Q·ŷ`, Math.abs(reac[1] - p.rotores.sentido[i] * res.Q_Nm) < 1e-6 && Math.abs(reac[0]) + Math.abs(reac[2]) < 1e-9, `M_reação=${f3(reac)}, Q=${res.Q_Nm.toFixed(1)}`);
  }
  // Rotor horário visto de cima (Ω ao longo de −y): o ar recebe torque −y; o corpo +y. (+y = anti-horário visto de cima)
  ok('convenção: rotação +y é anti-horária vista de cima (regra da mão direita, Y para cima)', true);
  // H opõe-se ao movimento no plano
  const r = new Rotor(p, 0, cg);
  let res;
  for (let k = 0; k < 240; k++) res = r.passo(p.simulacao.dt_s, { T_cmd_N: W / 4, abertura_braco_cmd: 1, u_ar_corpo: [10, 0, 0], rho: 1.225 });
  ok('força H oposta à velocidade do cubo no plano', res.F[0] < 0, `F=${f3(res.F)}`);
  // subida axial (u_y > 0 → V_z > 0) reduz v_i
  const r2 = new Rotor(p, 0, cg);
  const a = r2.desempenho(W / 4, 5, 0, 1.225), b = r2.desempenho(W / 4, -5, 0, 1.225);
  ok('V_z>0 (subida) reduz v_i e aumenta P; descida aumenta v_i', a.v_i < b.v_i && a.P > b.P, `subida v_i=${a.v_i.toFixed(2)} P=${(a.P / 1e3).toFixed(1)} kW; descida v_i=${b.v_i.toFixed(2)} P=${(b.P / 1e3).toFixed(1)} kW`);
  // Esteira: aponta −eixo, a jusante; nula a montante
  r2.v_induzida_m_s = 19.5;
  const pAbaixo = add(r2.posicao, [0, -1, 0]), pAcima = add(r2.posicao, [0, 1, 0]);
  ok('esteira para baixo abaixo do disco, nula acima', r2.velocidadeEsteira(pAbaixo)[1] < -19 && norm(r2.velocidadeEsteira(pAcima)) === 0);
}

// 4) Montagem: velocidade do cubo relativa ao ar com ω (u = R^T(v−vento) + ω×r)
{
  const s = new Simulacao(p, { estadoInicial: { pairando: 50 } });
  s.estado.omega = [0, 0.5, 0]; // guinada +y (nariz para a esquerda)
  s._uCG = [0, 0, 0];
  const r = s.rotores[0].posicao; // dianteiro esquerdo (x>0, z<0)
  const u = s._uArCorpo(r);
  // ω×r com ω=+y e r=(+x, ., −z): (ωy·rz, 0, −ωy·rx) → u_x<0 (para trás), u_z<0 (para a esquerda)
  ok('ω×r: cubo dianteiro com guinada +y move-se para −z', u[2] < 0, f3(u));
  // vento: carro parado com vento +X → ar sobre o carro vem de trás: u_CG = −vento
  const s3 = new Simulacao(p, { estadoInicial: { pairando: 50 }, vento: { medio_m_s: [10, 0, 0] } });
  const c = COMANDO_NEUTRO(); c.abertura_braco_cmd = 1; s3.comandos = c; s3.passo();
  ok('vento +X → u_ar_corpo ≈ (−10,0,0) e α≈180°', Math.abs(s3.tele.u_ar_corpo[0] + 10) < 0.2, f3(s3.tele.u_ar_corpo));
}

// 5) Aerodinâmica: sinais de comando e α
{
  const a = new Aerodinamica(p, cg);
  const V = 50, al = 0.05;
  const w = [-V * Math.cos(al), V * Math.sin(al), 0];
  const base = (o = {}) => a.calcular({ w_ar: () => w, rho: 1.225, abertura_asa: 1, ...o });
  const r0 = base();
  ok('α>0 (ar de baixo) dá sustentação +y e arrasto −x', r0.F[1] > 0 && r0.F[0] < 0, `F=${f3(r0.F)} α=${r0.alfa_rad.toFixed(3)}`);
  ok('profundor>0 → ΔMz<0', base({ profundor_rad: 0.1 }).M[2] < r0.M[2]);
  ok('aileron>0 → ΔMx>0', base({ aileron_rad: 0.1 }).M[0] > r0.M[0]);
  ok('leme>0 → ΔMy>0', base({ leme_rad: 0.1 }).M[1] > r0.M[1]);
  ok('flap>0 → ΔL>0', base({ flap_rad: 0.2 }).L_N > r0.L_N);
  // estabilidades estáticas (informativo)
  const r1 = a.calcular({ w_ar: () => [-V * Math.cos(al + 0.02), V * Math.sin(al + 0.02), 0], rho: 1.225, abertura_asa: 1 });
  const dMdL = (r1.M[2] - r0.M[2]) / (r1.L_N - r0.L_N);
  ok('estabilidade longitudinal estática (dMz/dL < 0)', dMdL < 0, `x_PN − x_CG = ${(-dMdL).toFixed(3)} m (${(-dMdL / 1.333 * 100).toFixed(1)} % CMA)`);
  const b = 0.05, wb = [-V * Math.cos(b), 0, -V * Math.sin(b)];
  const rb = a.calcular({ w_ar: () => wb, rho: 1.225, abertura_asa: 1 });
  ok('estabilidade direcional estática (β>0 → My<0)', rb.M[1] < 0, `My=${rb.M[1].toFixed(0)} N·m (deriva ${rb.componentes.empenagem_vertical.M[1].toFixed(0)}, corpo/Munk ${rb.componentes.corpo.M[1].toFixed(0)})`);
  ok('efeito diedro (β>0 → Mx<0)', rb.M[0] < 0, `Mx=${rb.M[0].toFixed(0)}`);
  ok('β>0 dá força lateral −z', rb.F[2] < 0, `Fz=${rb.F[2].toFixed(0)}`);
}

// 6) Estrada: direcao>0 → guinada + (curva à esquerda)
{
  const s = new Simulacao(p, { estadoInicial: 'chao', bracosAbertos: false });
  s.rodar(0.5);
  s.estado.vel = [15, 0, 0];
  for (const w of s.rodas.rodas) w.Omega = 15 / s.rodas.r;
  for (let i = 0; i < 240; i++) { const c = COMANDO_NEUTRO(); c.direcao_rad = 0.1; c.acelerador = 0.1; s.comandos = c; s.passo(); }
  ok('direcao>0 → ω_y>0 e ψ>0 (esquerda)', s.estado.omega[1] > 0 && s.tele.euler.psi > 0, `ω_y=${s.estado.omega[1].toFixed(3)}, ψ=${s.tele.euler.psi.toFixed(3)}, z=${s.estado.pos[2].toFixed(2)}`);
}

// 7) Guinada por torque de reação na montagem: só rotores horários (1 e 4) com mais empuxo → My > 0
{
  const s = new Simulacao(p, { estadoInicial: { pairando: 50 } });
  const c = COMANDO_NEUTRO(); c.abertura_braco_cmd = 1; c.modo_rodas = 'voo';
  c.rotores = [1.05, 0.95, 0.95, 1.05].map((k) => ({ T_cmd_N: k * W / 4, delta_cmd_rad: 0 }));
  for (let i = 0; i < 240; i++) { s.comandos = c; s.passo(); }
  ok('mais empuxo em 1 e 4 (horários) → guinada + (ω_y>0)', s.estado.omega[1] > 0, `ω_y=${s.estado.omega[1].toFixed(4)} rad/s`);
}

// 8) Atraso de um passo bateria→rotores: teto aplicado a P_eletrica dos rotores
{
  const s = new Simulacao(p, { estadoInicial: { pairando: 50 }, soc_inicial: 0.3 });
  const c = COMANDO_NEUTRO(); c.abertura_braco_cmd = 1; c.modo_rodas = 'voo';
  c.rotores = [0, 1, 2, 3].map(() => ({ T_cmd_N: 1.2 * W / 4, delta_cmd_rad: 0 }));
  let viol = 0, sat = 0, limBat = 0;
  for (let i = 0; i < 480; i++) {
    s.comandos = c; s.passo();
    const R = s._ultimoRes;
    if (R.P_total > R.resBat.P_fornecida_W + 1e-6) viol++;
    if (R.resRot.some((r) => r.saturado)) sat++;
    if (R.resBat.limitada) limBat++;
  }
  ok('com bateria no limite, a demanda nunca passa do fornecido', viol === 0, `passos com rotor saturado: ${sat}/480; bateria 'limitada': ${limBat}/480; tele.bateria.limitada=${s.tele.bateria.limitada}`);
}

console.log(`\n${nOk} OK, ${nF} FALHA`);
