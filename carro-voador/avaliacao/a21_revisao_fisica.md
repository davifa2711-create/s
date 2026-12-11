# Agente 21: revisão de física

Escopo: CONTRATO.md, projeto.json, src/referencia/calculos.js e os módulos src/fisica, src/rotores/rotor.js, src/aero,
src/atmosfera, src/bateria, src/estrada/rodas.js e src/sim/veiculo.js. Não alterei nenhum código do simulador.

Scripts de verificação (todos rodam em menos de 1 s; os números abaixo vêm deles):

| Script | O que faz |
|---|---|
| `node avaliacao/a21_referencia.mjs` | Chama os módulos do simulador nas condições da seção 2 e gera a tabela 1. |
| `node avaliacao/a21_energia.mjs` | Audita a energia mecânica e a elétrica na `Simulacao` integrada em 7 casos (tabela 2). |
| `node avaliacao/a21_sinais.mjs` | Faz 31 conferências de sinal e de coordenadas: 29 passam e as 2 falhas são de estabilidade, não de sinal. |
| `node avaliacao/a21_pairar_integrado.mjs` | Pairar com o piloto automático na simulação integrada, com download e limite da bateria. |

## 1. Referência (seção 2) contra o simulador

| Grandeza | Ref. | Simulador | Dif. | Explicação |
|---|---:|---:|---:|---|
| v_i em pairar [m/s] | 19,55 | 19,55 | 0 % | Glauert com V = 0 |
| FM em pairar | 0,70 | 0,700 | 0 % | O Cd0 de perfil é calibrado para isso (rotor.js:185-189). |
| P de eixo em pairar, total [kW] | 328,8 | 328,8 | 0 % | `Rotor.desempenho(W/4, 0, 0, ρ0)` ×4 |
| η do motor em pairar | 0,90 | 0,90 | 0 % | carga 0,75 |
| P elétrica em pairar [kW] | 365,4 | 365,4 | 0 % | Pelo `passo()` também dá 91,3 kW por rotor, com ΩR = 190 m/s e Q = 433 N·m. |
| T/W com 110 kW de eixo | 1,214 | 1,214 | 0 % | Ω ∝ √T, então a FM fica constante. |
| T_IGE/T_OGE a z = R | 1,067 | 1,067 | 0 % | Cheeseman–Bennett |
| CL de cruzeiro (asa isolada, L = W) | 0,519 | 0,519 | 0 % | `Aerodinamica.calcular` em fluxo uniforme a 55,6 m/s |
| CDi de cruzeiro (asa) | 0,0159 | 0,0159 | 0,2 % | A linha sustentadora reproduz e = 0,8. |
| CL da asa com o avião equilibrado | 0,519 | 0,509 | −2 % | α = 1,6°, profundor = +6,3°; a empenagem carrega o resto. |
| **CD0 equivalente do avião** | 0,030 | **0,074** | +146 % | Cd·A: corpo 0,63 + extras 0,12 + perfis da asa 0,108 + empenagem 0,029 m² |
| **Arrasto de cruzeiro [N]** | 1041 | **2047** | +97 % | Só o corpo (Cd 0,30 × 2,1 m², o mesmo do modo estrada) já dá CD 0,0525. |
| L/D do avião equilibrado | 11,3 | 5,75 | −49 % | idem |
| CLmax 3D com flaps | 1,60 | 1,60 | 0 % | calibração |
| V_estol da asa [m/s] | 31,6 | 31,6 | 0 % | |
| V_estol do avião todo, profundor 0 [m/s] | 31,6 | 30,9 | −2 % | A empenagem e o corpo somam sustentação. |
| η da hélice em cruzeiro (T = 260 N) | 0,85 | 0,826 | −3 % | ΩR = 66,8 m/s (piso de 0,35); κ também multiplica T·V. |
| η do motor em cruzeiro | 0,85 | 0,850 | 0 % | carga 0,159 |
| P elétrica de cruzeiro com D = 1041 N [kW] | 80,0 | 82,3 | +3 % | Isola o rotor e o motor: confere com a referência. |
| P elétrica de cruzeiro com o arrasto do simulador [kW] | 80,0 | **161** | +102 % | Vem do arrasto. |
| Energia de pairar, 180 s [kWh] | 18,3 | 18,3 | 0 % | sem download (ver erro 1) |
| Energia de cruzeiro, 30 km [kWh] | 12,0 | 24,2 | +102 % | |
| Energia da missão [kWh] | 30,3 | 42,5 | +40 % | Passa de 42,8 com 1,5 kW de auxiliares. A energia útil é só 36,4. |
| Capacidade química 0–100 % [kWh] | 45,5 | 45,5 | 0 % | |
| Energia útil de 90 a 10 % [kWh] | 36,3 | 36,4 | 0,2 % | |
| I a 8C [A] | 519 | 519 | 0 % | |
| P máx. da bateria [kW] em SoC 0,9 / 0,6 / 0,4 / 0,2 | 366,9 (pairar + aux) | 382 / 352 / 340 / 333 | | Limite de corrente 8C. Abaixo de SoC ≈ 0,75 a bateria não fornece o pairar nem sem download. |
| Arrasto na estrada a 100 km/h [N] | 298 | 313 | +5 % | A empenagem (sempre exposta) soma cerca de 15 N. |
| Rolagem Crr·ΣFz [N] | 141 | 142,5 | +1 % | Downforce da empenagem |
| P mecânica nas rodas a 100 km/h [kW] | 12,2 | 13,1 | +7 % | Arrasto da empenagem e escorregamento do pneu |
| Consumo na estrada, só rodas [Wh/km] | 143 | 154 | +7 % | Com auxiliares: 169 Wh/km |
| 0–100 km/h [s] | 5,8 ideal / 8 realista | 7,85 | | Limitado por torque em baixa velocidade (1100 N·m por roda); pico de 94 kW elétricos = 80/0,85. |

**Conclusão da seção 1.** As fórmulas e unidades de cada módulo conferem com a seção 2: rotor, motor, asa, bateria e
pneu reproduzem a referência a menos de 3 % quando postos nas mesmas hipóteses. As diferenças grandes são de
**hipótese**, não de código:

1. CD0 do avião completo: 0,074 no simulador contra 0,030 na referência.
2. Download da esteira sobre o corpo, que a seção 2 ignora.
3. Limite de 8C da bateria, que a seção 2 trata pela capacidade (8,03C a P/E_nominal). Na corrente real, com a
   queda IR e o OCV mais baixo, o limite é atingido.

## 2. Conservação de energia na simulação integrada

Método: a cada passo comparo ΔE_mec (½mv² + ½ωᵀIω + mgy) com o trabalho das forças externas sem a gravidade,
W = F·(v0+v1)/2·dt + M·(ω0+ω1)/2·dt. F e M são reconstruídos de `s._ultimoRes` (rotores, aero, rodas e casco).

| Caso | ΔE_mec [kJ] | W_ext [kJ] | Resíduo [kJ] | Viés previsto [kJ] | Passos com E subindo sem trabalho |
|---|---:|---:|---:|---:|---|
| Queda livre, 3 s | −75,92 | −75,28 | −0,640 | −0,640 | 0 (só arrasto) |
| T_cmd = W/4 constante, 5 s | −12,45 | −12,15 | −0,303 | −0,303 | E sobe só com W_rot > 0 |
| Subida 1,1·W/4, 5 s | +19,09 | +19,36 | −0,272 | −0,272 | idem |
| Planeio sem motor, V0 = 50 m/s, 10 s | −555,07 | −554,74 | −0,326 | −0,326 | 0 |
| Estrada rodando livre a 100 km/h, 20 s | −184,25 | −184,25 | 3,5e-7 | 3,5e-7 | 0 (E só cai: aero −121 kJ, rodas −63 kJ) |
| Bateria no limite, SoC 0,3, 5 s | −54,00 | −53,68 | −0,313 | −0,313 | — |
| Estrada com acelerador pleno, SoC 0,02 | +316,54 | +316,54 | −2,5e-6 | −2,5e-6 | — |

- **A integração não cria energia.** O resíduo é exatamente o viés analítico do Euler semi-implícito na energia
  potencial: m·g·a_y·dt²/2 por passo, no máximo 1 J por passo. Ele é dissipativo em queda (cerca de −0,2 kW) e
  desprezível. O termo giroscópico no ponto médio (corpo_rigido.js:41-49) dá resíduo rotacional nulo.
- **Rotores.** O trabalho sobre o corpo fica muito abaixo da energia de eixo (26 kJ contra 1691 kJ na subida).
  P_eixo = κT(V_z + v_i) + P0 ≥ T·V_z em todo regime, e o rotor nunca devolve energia (P ≥ 0, rotor.js:261).
- **Rodas e aero sem motor:** sempre dissipativos.
- **Balanço elétrico.** Química − terminal − perdas fica abaixo de 3e-9 J em todos os casos (exato por construção,
  bateria.js:208-224). O terminal é igual a Σ(P_rotores + P_rodas + P_aux)·dt, com diferença de 0 J. A demanda
  nunca passou do fornecido (excesso máximo de 1e-10 W), mesmo com a bateria no limite.

## 3. Sinais e coordenadas na montagem

Tudo conferido OK (`a21_sinais.mjs`):

- Euler/quatérnio: θ, ψ e φ têm os sinais do contrato.
- `cg_O_m` dá rotor + cg = `posicoes_m`. O estado inicial em pairar e no chão está correto: O fica a 1,0000 m do chão
  e ΣFz = W.
- Velocidade do cubo: u = R^T(v − vento) + ω×r, e o sinal de ω×r confere.
- O ar local na asa é w = −u + esteira (veiculo.js:181-185).
- Vento +X dá u = (−10, 0, 0).
- A esteira aponta para −eixo, só a jusante.
- Torque de reação: +sentido·Q·eixo. Mais empuxo em 1 e 4 dá guinada + (ω_y > 0).
- A força H se opõe ao movimento no plano.
- Os momentos r×F usam as posições relativas ao CG em todos os módulos.
- Comandos: profundor, aileron, leme e flap têm os sinais do contrato.
- Estrada: direção > 0 dá ψ > 0.

**Atraso de um passo entre bateria e rotores.** Não causa violação de energia. `P_disponivel_max_W` é calculado
depois do passo da bateria com o mesmo estado e o mesmo dt que o `limites()` do passo seguinte usa, então o teto é
exato. O rotor corta o empuxo na hora (rotor.js:337-342) e a bateria nunca recebe uma demanda acima do que pode
fornecer. Efeito colateral: `resBat.limitada` nunca fica true (ver erro 5).

## 4. Erros e achados, em ordem de gravidade

1. **ALTA (geometria do projeto + aero): o carro não paira a MTOW na simulação integrada.**
   - Os cubos estão em y = 0,45 m, abaixo do teto (y = 1,0) e da asa (y = 0,98). Os discos, centrados em z = ±1,3
     com R = 1, cobrem z de 0,3 a 2,3 e entram uns 0,65 m na carroceria (|z| < 0,95). Fisicamente cortariam a cabine.
   - A esteira atinge os pontos de planta do corpo (aerodinamica.js:234 e 427-433, Cd_vertical 1,1, pontos em y = 0).
     O download é de −1,3 a −1,46 kN, ou 11–12 % de W.
   - Com o piloto automático e SoC 0,9 (`a21_pairar_integrado.mjs`), os 4 rotores saturam em 382 kW (limite 8C) e o
     carro desce de 30 m até o chão em cerca de 7 s.
   - Correção, pelo agente 23: subir os rotores acima do teto (y ≳ 1,2) ou afastá-los (|z| ≥ 1,95 m), e contar o
     download na referência. Os pontos de planta deveriam ficar no teto (y = +1,0), não em y = 0: se os rotores
     subirem acima do teto, os pontos em y = 0 continuariam "dentro" da esteira de forma artificial.
2. **ALTA (hipótese do projeto): o CD0 real do avião é 0,074, não 0,030.**
   - O arrasto de cruzeiro dobra (2047 N), a P elétrica de cruzeiro vai a 161 kW e a energia da missão a 42,5 kWh,
     acima dos 36,4 kWh úteis.
   - O simulador está coerente: é o mesmo Cd·A de 0,63 m² do modo estrada, que reproduz os 298 N do enunciado.
   - Correção: o agente 23 decide entre um Cd_frontal de voo menor (carenagem) e aceitar o resultado. Nenhuma mudança
     de código.
3. **MÉDIA (aero/projeto): instabilidade estática em arfagem e guinada.**
   - Margem estática de −0,7 % da CMA (α = 3°, 50 m/s) a −4,4 % (cruzeiro).
   - Em β = 0,05: My = +581 N·m. A deriva dá −332 e o Munk do corpo dá +913 (aerodinamica.js:436-437, K·Vol = 5,97 m³).
   - Os sinais estão certos, mas o Munk domina.
   - Correção: aumentar a deriva e a empenagem horizontal ou adiantar o CG (projeto). Opcionalmente rever
     `eta_munk` = 0,7 para um corpo rombudo (aerodinamica.js:28).
4. **MÉDIA (montagem):**
   - veiculo.js:42 calcula massa e inércia sempre com os braços abertos. Dobrados, o CG sobe 1,2 cm e Iyy cai 15 %
     (2532 → 2147 kg·m²); Ixx e Izz caem 10 %. Correção: recalcular `mi` ou interpolar pela abertura média, ou pelo
     menos usar `bracosDobrados: !bracosAbertos`.
   - veiculo.js:59: `new ContatoCasco(projeto, cg)` não recebe `this.mi`, então com `carga` diferente a rigidez e o
     amortecimento do casco saem de outra massa. Correção: `new ContatoCasco(projeto, cg, this.mi)`.
   - rodas.js:83 usa `mtow_kg` na carga estática e no comprimento livre, então a altura de rodagem sai errada com
     carga diferente. Correção: aceitar a massa real (por exemplo, um 3º argumento).
5. **BAIXA-MÉDIA (telemetria):** veiculo.js:285. Quando o limite da bateria atua, ele atua no rotor, mas
   `tele.bateria.limitada` fica false (no teste com SoC 0,3: 479 de 480 passos saturados e limitada = 0).
   Correção: `limitada: !!rb?.limitada || res.resRot.some(r => r.saturado && r.P_limite_eixo_W < p.rotores.Pmax_eixo_W)`.
6. **BAIXA (rotor):**
   - rotor.js:256: κ multiplica também T·V_z (é o que o contrato prescreve). Fisicamente seria P = T(V_z + κv_i) + P0.
     Na subida, isso superestima em 15 % de T·V_z. No cruzeiro, compensa a P de perfil, que ignora a componente
     axial na velocidade da pá (rotor.js:258).
   - Rotor falho: segue consumindo P_el por cerca de τ com η = 0,5 (rotor.js:319-352). Desprezível.
   - A interação de esteira rotor-rotor não é modelada: no cruzeiro, os rotores traseiros estão na esteira dos
     dianteiros.
7. **BAIXA:**
   - aerodinamica.js:420: `CdA_extra_voo` (braços e cubos) é escalado pela abertura da **asa**, não dos braços.
   - veiculo.js:128: `isa()` é chamada sem `projeto.constantes` (g = 9,80665 contra 9,81). O efeito é desprezível.
   - veiculo.js:158: as rodas recebem P_disp − P_aux sem descontar os rotores do mesmo passo. Sem efeito, porque não
     há tração no modo voo.
8. **INFO:** o Euler semi-implícito tem viés de m·g·a_y·dt²/2 por passo (medido igual ao previsto, no máximo 1 J por
   passo). Não precisa de correção.
