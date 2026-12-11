# CONTRATO entre os agentes — Simulação do carro voador elétrico

Este documento é a lei do projeto. Cada agente edita **somente a sua pasta**. Mudanças em
outra pasta, em `projeto.json`, em `src/util/` ou em `src/sim/` são pedidas ao agente principal.

## 1. Linguagem, execução e regras gerais

- JavaScript ES2022, módulos ES (`import`/`export`), **sem dependências** nos módulos de física
  (só `src/util/`). Tudo roda igual no Node 22 (testes) e no navegador (Vite + Three.js).
- Unidades SI em todo lugar: m, s, kg, N, N·m, W, J, rad, K (temperatura interna), Pa, A, V.
  Exceções só em rótulos de tela/relatório (km/h, °C, kWh, graus). Nomes de campos carregam a unidade
  quando ambígua (`P_W`, `T_C`, `energia_J`).
- Toda fórmula comentada com a unidade de cada variável.
- Aleatoriedade **somente** via `criarRNG(semente)` de `src/util/aleatorio.js`.
- Passo fixo `dt = 1/240 s` (`projeto.simulacao.dt_s`). Nenhum módulo pode depender de dt maior.
- Parâmetros do veículo vêm **só** de `projeto.json` (objeto `projeto` passado ao construtor).
  Nada de números do projeto “chumbados” no código; constantes de modelo (ex.: coeficientes de
  Pacejka padrão) podem ficar no código se não estiverem no JSON, com comentário.
- Testes de unidade de cada módulo ficam em `src/<pasta>/*.test.js` (runner `node:test`, `node:assert`).
  `npm run testes:unidade` roda todos (`node --test 'src/**/*.test.js'`; o Node 22 não aceita pasta como argumento).

## 2. Estrutura de pastas e donos

```
carro-voador/
  projeto.json            principal (valores da seção 1 + hipóteses)   — todos leem
  CONTRATO.md             principal
  RELATORIO.md            principal
  index.html, src/main.js principal (liga simulação + visual + teclado)
  src/util/               principal   vetor.js (vetores, quatérnios, matrizes), aleatorio.js, grafico_svg.js
  src/sim/                principal   veiculo.js (montagem: soma forças, integra, telemetria), cenarios.js
  src/referencia/         principal   calculos.js (reproduz a seção 2)
  src/fisica/             agente 1    corpo rígido, inércia, integração, terreno, contato do casco
  src/rotores/            agente 2    rotor + motor + inclinação + falha + esteira
  src/aero/               agente 3    asa por faixas, empenagem, corpo, efeito solo
  src/atmosfera/          agente 4    ISA, vento médio, Dryden, rajadas discretas
  src/bateria/            agente 5    energia, tensão, R interna, térmico, limite C, energia por fase
  src/estrada/            agente 6    rodas, suspensão, pneu Pacejka, motores de roda, freios
  src/controle/           agente 7    controle em cascata, alocação, transição, piloto automático, manual
  src/visual/             agente 8    cena, terreno/cidade, céu, sombras, modelo do carro animado
  src/cameras/            agente 9    câmera externa e de cabine, troca por tecla
  src/painel/             agente 10   HUD/painel e gráficos em tempo real (canvas 2D, sem libs)
  testes/                 agentes 11–20, um arquivo por agente: testes/a<NN>_<nome>.test.js
  resultados/             agentes 11–20 escrevem resultados/a<NN>_<nome>.json e gráficos .svg
  avaliacao/              agentes 21–23 (notas, scripts de verificação, propostas)
```

## 3. Sistemas de coordenadas

- **Mundo**: X horizontal (rumo inicial do carro), **Y para cima**, Z horizontal (destro). Igual ao Three.js.
  Chão plano padrão em Y = 0 (terreno pode ter rampas, ver `fisica/terreno.js`). Gravidade = (0, −g, 0).
- **Corpo**: x para frente (nariz), y para cima, z para a direita. Destro (x × y = z).
- **Origem geométrica O**: centro da caixa envolvente do carro em modo estrada. Todas as posições em
  `projeto.json` são relativas a O (corpo). O **estado** do corpo rígido usa o **CG** como origem:
  `r_rel_CG = pos_projeto − cg_O` onde `cg_O` é calculado pela física (agente 1) a partir dos itens de massa.
- **Quatérnio** `q = [w,x,y,z]` gira corpo → mundo. `qRot(q, v)` corpo→mundo, `qRotInv(q, v)` mundo→corpo.
- **Euler** (`qToEuler`): `phi` rolagem (>0 asa direita para baixo), `theta` arfagem (>0 nariz para cima),
  `psi` guinada (>0 nariz para a esquerda, em torno de +Y). R = Ry(ψ)·Rz(θ)·Rx(φ).
- **Momentos no corpo**: Mx > 0 rola para a direita, My > 0 guina nariz para a esquerda, Mz > 0 nariz para cima.
- **Ângulo de ataque** definido com a velocidade **do carro relativa ao ar** no corpo `u = (u_x, u_y, u_z)`:
  `α = atan2(−u_y, u_x)` (α > 0 quando o ar vem de baixo), `β = asin(u_z/|u|)` (β > 0 com o carro
  derrapando para a direita, ar vindo da direita).
- **Velocidade do ar local** (o que o ar faz sobre a superfície, em corpo): `w = −u_local + v_esteira`,
  onde `u_local = R^T(v_cg − v_vento) + ω × r`.
- **Rotores**: 1 dianteiro esquerdo (+1,7; 0,45; −1,3), 2 dianteiro direito (+1,7; 0,45; +1,3),
  3 traseiro esquerdo (−1,7; 0,45; −1,3), 4 traseiro direito (−1,7; 0,45; +1,3).
  Sentido `+1` = horário visto de cima (1 e 4), `−1` = anti-horário (2 e 3).
  Inclinação δ do eixo: `eixo = (sin δ, cos δ, 0)` no corpo (δ = 0 empuxo para cima, δ = π/2 para frente).
  **Torque de reação no corpo** = `+sentido · Q · eixo` (rotor horário empurra o corpo no sentido anti-horário,
  i.e. guinada +y quando δ = 0). Q = P_eixo/Ω [N·m].
- **Superfícies** (sinais dos comandos): `profundor > 0` → bordo de fuga para baixo → momento Mz < 0 (nariz para baixo).
  `aileron > 0` → produz Mx > 0 (asa direita desce: aileron direito sobe, esquerdo desce).
  `leme > 0` → produz My > 0 (nariz para a esquerda). `flap ≥ 0` → bordo de fuga para baixo, aumenta CL.
- **Estrada**: `direcao > 0` esterça as rodas dianteiras para a esquerda (curva à esquerda, guinada +).

## 4. Interfaces dos módulos

Convenção de retorno de forças: **`{ F: [N,N,N] no CORPO, M: [N·m ×3] no CORPO em torno do CG }`**
mais campos de diagnóstico. A montagem (`src/sim/veiculo.js`) soma tudo, adiciona a gravidade e integra.

### 4.1 `src/fisica/` (agente 1)

```js
// inercia.js
export function calcularMassaInercia(projeto, opcoes = {})
//   opcoes.itensExtras: [{nome, massa_kg, pos_m, dim_m}]   (cargas extra/negativas, ex. 1 ocupante)
//   opcoes.remover: ['ocupante_dir', ...]                   (nomes de itens a retirar)
//   opcoes.deslocamentoCG_m: [dx,0,0]  desloca itens 'ocupantes' e 'margem' para mover o CG (teste 11)
//   opcoes.bracosDobrados: bool (motores e braços em posicoes_dobrado_m)
// -> { massa_kg, cg_O_m: [3], I_cg: 3x3 kg·m², I_inv: 3x3, itens: [...com pos relativa ao CG] }
//   Item com "pontos4": massa dividida nas 4 posições de projeto.estrada.rodas_posicoes_m.
//   Item com "casca": inércia de caixa oca de paredes finas.  Demais: caixa sólida + Steiner.

// corpo_rigido.js
export function criarEstado({ pos = [0,0,0], vel = [0,0,0], q = [1,0,0,0], omega = [0,0,0] } = {})
//   estado = { pos: mundo m (posição do CG), vel: mundo m/s, q: corpo→mundo, omega: corpo rad/s }
export function integrar(estado, F_corpo, M_corpo, massaInercia, g, dt)
//   Soma gravidade (0, −m·g, 0) no mundo. Euler semi-implícito: v ← v + a·dt; p ← p + v·dt;
//   ω ← ω + I⁻¹(M − ω×Iω)·dt; q ← exp(ω·dt). Retorna NOVO estado (não muta). Também retorna
//   via campo `acel_mundo` e `alfa_corpo` as acelerações usadas (para telemetria/fator de carga).
export function energiaMecanica(estado, massaInercia, g) // -> { cinetica_J, rotacional_J, potencial_J, total_J }

// terreno.js
export class Terreno {
  constructor({ rampas = [] } = {})   // rampa: { x0, x1, inclinacao (fração, 0.10 = 10%), } subida ao longo de +X
  altura(x, z)  // -> m (Y do chão)
  normal(x, z)  // -> vetor unitário no mundo
}

// contato.js  — contato do CASCO (pontos de projeto.geometria.casco_pontos_m) com o chão
export class ContatoCasco {
  constructor(projeto, cg_O_m)
  calcular(estado, terreno)  // -> { F, M, tocando: bool, pior_penetracao_m, v_impacto_m_s, dano: bool }
  //  mola-amortecedor rígido (k ~ 2e6 N/m, c crítico) + atrito de Coulomb μ=0,5 regularizado.
  //  dano = true se qualquer ponto do casco tocar o chão com velocidade normal > 3 m/s.
}
```

### 4.2 `src/rotores/` (agente 2)

```js
// rotor.js
export class Rotor {
  constructor(projeto, indice /*0..3*/, cg_O_m)
  // estado interno: P_eixo_W (com atraso de 1ª ordem, τ = 0,05 s), delta_rad (inclinação, limitada em taxa),
  //                 abertura_braco (0 dobrado .. 1 aberto), falho, angulo_pa_rad (só visual), Omega_rad_s
  passo(dt, entrada)
  // entrada = {
  //   T_cmd_N,                 empuxo desejado (N) ao longo do eixo (≥ 0)
  //   delta_cmd_rad,           inclinação desejada
  //   abertura_braco_cmd,      0 ou 1
  //   u_ar_corpo,              velocidade do CUBO relativa ao ar, no corpo (m/s)  (= R^T(v−vento) + ω×r)
  //   rho,                     kg/m³
  //   h_solo_m,                altura do cubo sobre o chão (efeito solo)
  //   P_max_disponivel_W       teto de potência ELÉTRICA para este rotor vindo do limite da bateria (Infinity se livre)
  // }
  // -> { F, M,                 força e momento no corpo em torno do CG (empuxo + força H no plano + reação + r×F)
  //      T_N, H_N, Q_Nm, P_eixo_W, P_eletrica_W, eta_motor, v_induzida_m_s, Omega_rad_s,
  //      saturado: bool (bateu 110 kW de eixo ou P_max_disponivel), eixo_corpo, posicao_corpo_cg }
  velocidadeEsteira(ponto_corpo_cg)   // -> [3] corpo, m/s: velocidade induzida pela esteira deste rotor em um ponto
                                      //    (zero fora do tubo de esteira; contração e crescimento até 2·v_i).
  falhar()                            // motor desligado: empuxo → 0 com τ, P → 0
  get posicao() // [3] corpo rel. CG, considera braço dobrado/aberto
}
// Modelo exigido: teoria do momento com fluxo axial e lateral (Glauert: v_i = T / (2ρA·sqrt(V_x² + (V_z + v_i)²))),
// resolvido por iteração; P_eixo = κ·T·(V_z + v_i) + P_perfil(Ω, μ), calibrado para FM = 0,70 em pairar com T = W/4
// no nível do mar; descida em estado de anéis de vórtice tratada com o modelo empírico de Johnson; perda de empuxo
// com fluxo lateral pela força H e queda de eficiência; eficiência propulsiva ≈ 0,85 no cruzeiro axial
// (V = 55,6 m/s, T ≈ 260 N). Motor: 110 kW de EIXO, η motor+inversor = 0,90 na carga alta, 0,85 em carga baixa.
// Efeito solo: Cheeseman–Bennett T_IGE/T_OGE = 1/(1 − (R/4z)²) com z ≥ 0,5R.
```

### 4.3 `src/aero/` (agente 3)

```js
// aerodinamica.js
export class Aerodinamica {
  constructor(projeto, cg_O_m)
  calcular(entrada)
  // entrada = {
  //   w_ar(ponto_corpo_cg) -> [3]   velocidade do AR sobre o ponto, no corpo (m/s) — já inclui vento, ω×r e esteira
  //   rho, h_solo_m (altura da asa sobre o chão),
  //   abertura_asa (0..1; 0 = recolhida: só corpo), flap_rad, aileron_rad, profundor_rad, leme_rad
  // }
  // -> { F, M, L_N, D_N, alfa_rad (do corpo), beta_rad, alfa_max_faixa_rad, CL_asa, CD_total,
  //      margem_estol (= 1 − CL_asa/CLmax_atual, ou fração de faixas não estoladas), estolada: bool,
  //      faixas: [{ y_corpo, alfa, cl, cd }] }
}
// Asa por faixas (N = projeto.asa.numero_faixas), cada faixa com ângulo efetivo α − α_induzido (linha sustentadora
// simplificada) para que a polar 3D reproduza CD = CD0 + CL²/(π·e·AR) na faixa linear; estol e pós-estol (Viterna/
// placa plana), flaps (ΔCL0 e ΔCLmax), ailerons, efeito solo (McCormick em CDi e aumento de CL).
// Empenagem (projeto.empenagem) com downwash da asa. Corpo: CdA frontal (Cd_frontal·area_frontal + CdA_extra_voo),
// arrasto lateral e vertical, momento de Munk instável; amortecimento aerodinâmico de rotação.
// Também exporte: export function polarReferencia(projeto, CL) -> CD  (CD0_referencia + CL²/(π e AR)).
```

### 4.4 `src/atmosfera/` (agente 4)

```js
// isa.js
export function isa(h_m, deltaT_K = 0) // -> { T_K, p_Pa, rho, a_m_s, mu_Pa_s }  troposfera ISA (0–11 km)
// vento.js
export class Vento {
  constructor({ medio_m_s = [0,0,0], W20_m_s = 0, semente = 1, cisalhamento = true } = {})
  passo(dt, h_agl_m, V_ar_m_s) // avança filtros de Dryden (MIL-F-8785C baixa altitude, formas de transferência
                               // discretizadas) e retorna vento no MUNDO [3] m/s = médio(com perfil log) + Dryden + rajadas
  adicionarRajada({ inicio_s, duracao_s, amplitude_m_s: [3], forma = '1-cos' })   // rajada discreta no mundo
  get t()
}
```

### 4.5 `src/bateria/` (agente 5)

```js
// bateria.js
export class Bateria {
  constructor(projeto, { soc_inicial, T_inicial_C, T_ambiente_C } = {})
  passo(dt, P_demanda_W)     // P > 0 descarga, < 0 recarga (regeneração)
  // -> { P_fornecida_W, P_disponivel_max_W, I_A, V_terminal_V, V_ocv_V, limitada: bool (C ou tensão),
  //      fator: P_fornecida/P_demanda, soc, T_C, perdas_W, esgotada: bool }
  //  Limite: I ≤ C_max·Ah; V_terminal ≥ V_corte·série. P_disponivel_max_W = maior potência que respeita ambos.
  //  OCV(SoC) de NMC, R(T,SoC) maior no frio e perto do fim, térmico de 1 nó: m·cp·dT/dt = I²R − hA(T−T_amb).
  fase = 'nome'              // atribuído pela montagem; energia é somada por fase
  get energiaPorFase()       // { nome: { energia_J, Ah, tempo_s, P_media_W, P_pico_W } }
  get energiaUsada_J
  get energiaRestanteUtil_J  // até soc_minimo
}
```

### 4.6 `src/estrada/` (agente 6)

```js
// rodas.js
export class Rodas {
  constructor(projeto, cg_O_m)
  passo(dt, entrada)
  // entrada = { estado (corpo rígido), terreno, acelerador (0..1), freio (0..1), direcao_rad,
  //             P_max_disponivel_W (para os motores de roda), modo: 'estrada' | 'voo' }
  // -> { F, M, P_eletrica_W (+ consumo, − regeneração), forcas_normais_N[4], escorregamento[4], angulo_deriva[4],
  //      rodas: [{ Omega_rad_s, angulo_rad, compressao_m, no_chao: bool, esterco_rad }], tocando: bool, v_impacto_m_s }
}
// Suspensão mola+amortecedor por roda (curso limitado com batente), pneu com rigidez radial, Pacejka simplificado
// (combinado por elipse de atrito) com comprimento de relaxação para estabilidade em baixa velocidade, resistência
// de rolagem Crr·N, tração nos 2 motores traseiros (torque e potência limitados), freio por roda, regeneração.
// Em modo 'voo' as rodas funcionam como trem de pouso (sem tração, freio disponível).
// O arrasto aerodinâmico NÃO é calculado aqui (vem de aero/ com abertura_asa = 0).
```

### 4.7 `src/controle/` (agente 7)

```js
// controlador.js
export class ControladorVoo {
  constructor(projeto, massaInercia)
  passo(dt, tele, referencia) // -> comandos (abaixo)
  // referencia = { modo: 'pairar'|'subida'|'transicao'|'cruzeiro'|'pouso'|'solo',
  //                pos_m?: [3], vel_m_s?: [3], V_m_s?, altitude_m?, rumo_rad?, vz_m_s?, ... }
}
// piloto.js
export class PilotoAutomatico {
  constructor(projeto, massaInercia, fases /* lista abaixo */)
  passo(dt, tele) // -> comandos ; também expõe .faseAtual (string) e .concluido (bool) e .eventos []
}
// fases: { tipo: 'desdobrar' } | { tipo: 'decolar', altitude_m, vz_m_s } | { tipo: 'pairar', duracao_s }
//        | { tipo: 'subir', altitude_m, vz_m_s } | { tipo: 'transicao_cruzeiro', V_m_s, altitude_m }
//        | { tipo: 'cruzeiro', V_m_s, altitude_m, distancia_m, rumo_rad } | { tipo: 'transicao_pairar' }
//        | { tipo: 'pousar', vz_m_s } | { tipo: 'dobrar' } | { tipo: 'esperar', duracao_s }
//        | { tipo: 'estrada', V_m_s, distancia_m }
// manual.js
export class ControleManual { constructor(projeto, massaInercia); passo(dt, tele, entradas) -> comandos }
//   entradas = { arfagem, rolagem, guinada, coletivo (−1..1), acelerador, freio, direcao (−1..1),
//                alternarModo: 'voo'|'estrada', pedirTransicao: 'cruzeiro'|'pairar'|null }
```

**Comandos** (saída do controle, entrada da montagem):

```js
{
  rotores: [{ T_cmd_N, delta_cmd_rad }, ×4],
  abertura_braco_cmd: 0|1, abertura_asa_cmd: 0|1,
  flap_rad, aileron_rad, profundor_rad, leme_rad,
  acelerador, freio, direcao_rad,
  modo_rodas: 'estrada'|'voo'
}
```

O controlador deve: detectar rotor com falha via `tele.rotores[i].falho` e realocar; respeitar
`tele.rotores[i].saturado` (anti-windup); usar inclinação diferencial dos rotores para guinada em pairar.

### 4.8 Telemetria (`tele`) — produzida pela montagem a cada passo, lida por controle, painel e testes

```js
tele = {
  t_s, dt_s,
  pos_m: [3] (CG, mundo), vel_m_s: [3] (mundo), q: [4], omega_rad_s: [3] (corpo),
  euler: { phi, theta, psi }, acel_m_s2: [3] (mundo, sem gravidade), fator_carga_n,
  altitude_m (pos.y + altitude_base), h_agl_m (CG acima do terreno), h_rodas_m (menor folga das rodas),
  V_ar_m_s, V_solo_m_s, vz_m_s, u_ar_corpo: [3], alfa_rad, beta_rad, rho, T_ar_K, vento_m_s: [3],
  massa_kg, cg_O_m: [3],
  rotores: [{ T_N, P_eixo_W, P_eletrica_W, delta_rad, Omega_rad_s, v_induzida_m_s, saturado, falho, abertura_braco }],
  aero: { L_N, D_N, CL_asa, alfa_max_faixa_rad, margem_estol, estolada },
  abertura_asa, flap_rad,
  rodas: { no_chao: bool, tocando: bool, forcas_normais_N: [4], v_impacto_m_s },
  bateria: { soc, V_V, I_A, C_taxa, T_C, P_W, limitada, energia_usada_kWh, energia_restante_util_kWh },
  P_total_eletrica_W, P_rotores_eletrica_W, P_rodas_eletrica_W,
  fase, modo: 'voo'|'estrada', dano: bool,
  energia_mecanica_J,  // para auditoria de conservação
}
```

### 4.9 `src/sim/veiculo.js` (principal)

```js
export class Simulacao {
  constructor(projeto, { semente, vento: {medio_m_s, W20_m_s}, altitude_base_m, terreno, carga: {opções de
               calcularMassaInercia}, estadoInicial, piloto (PilotoAutomatico|null), soc_inicial })
  passo()                      // avança 1/240 s
  rodar(t_s, aoPasso?)         // avança até t (ou até piloto.concluido) chamando aoPasso(tele)
  falharMotor(i)               // injeta falha no rotor i (0..3)
  get tele                     // última telemetria
  entradasManuais = {...}      // usadas quando piloto == null
  registro                     // séries decimadas (10 Hz) para gráficos: { t: [], <campo>: [] }
}
```

### 4.10 Visual, câmeras e painel (agentes 8, 9, 10) — só navegador

```js
// src/visual/cena.js
export function criarCena(THREE, container) -> { renderer, scene, atualizar(tele, estadoVisual, dt), luzSol }
// src/visual/carro.js
export function criarCarro(THREE, projeto) -> { grupo, atualizar(estadoVisual) }
//  estadoVisual = { pos_m, q, rotores: [{ delta_rad, abertura_braco, Omega_rad_s, falho }], abertura_asa,
//                   flap_rad, aileron_rad, profundor_rad, leme_rad, rodas: [{ angulo_rad, esterco_rad, compressao_m }] }
//  O grupo do carro deve ter origem no CG (recebe cg_O_m) e usar o mesmo eixo do corpo (x frente, y cima, z direita).
// src/cameras/cameras.js
export function criarCameras(THREE, renderer) -> { camera (ativa), atualizar(tele, dt), alternar(), modo }
//  'externa' (persegue com mola, orbita com mouse), 'cabine' (no assento esquerdo, olha para frente), tecla C alterna.
// src/painel/painel.js
export function criarPainel(container) -> { atualizar(tele) }   // HTML/CSS + canvas 2D, gráficos de 30 s
```

Teclas (main.js): W/S arfagem, A/D rolagem, Q/E guinada, R/F coletivo (subir/descer), T transição
cruzeiro/pairar, G alterna voo/estrada, setas acelerar/frear/esterçar na estrada, C câmera, P pausa,
1–9 missões automáticas, X falha do motor 1, V rajada lateral.

## 5. Formato dos resultados de teste

Cada agente de teste grava `resultados/a<NN>_<nome>.json`:

```json
{ "agente": 11, "semente": 20261211, "versao_projeto": "original", "data": "...",
  "testes": [ { "id": "1", "nome": "...", "pedido": "...", "condicoes": {"vento_m_s": 0, ...},
                "medido": { ... }, "esperado": { ... }, "aprovado": true, "criterio": "...",
                "graficos": ["resultados/a11_t1_potencia.svg"], "observacoes": "..." } ] }
```

e um `.test.js` em `testes/` que roda a mesma execução e faz `assert` dos critérios (testes de projeto que
**reprovam** por limitação do projeto não devem quebrar o `npm test`: registram `aprovado: false` no JSON
e usam `t.diagnostic`; só bugs/instabilidades da simulação devem falhar o assert).
Os scripts aceitam `PROJETO=caminho/para/projeto.json` (variável de ambiente) para rodar com o projeto corrigido,
gravando `resultados/<versao_projeto>/...`.

Gráficos: `import { graficoSVG } from '../src/util/grafico_svg.js'`.

## 6. Fluxo entre agentes

1. Construção (1–10) em paralelo → principal integra `src/sim/veiculo.js` e `src/main.js`.
2. Controle (7) afina sobre a simulação integrada.
3. Testes (11–20) em paralelo, cada um com vento 0, 5 e 10 m/s (+ turbulência) e semente registrada.
4. Avaliação (21–23). O 23 propõe `projeto_corrigido.json` (cópia com mudanças) e os testes rodam de novo.
5. Principal escreve `RELATORIO.md` só com números de execuções reais.
