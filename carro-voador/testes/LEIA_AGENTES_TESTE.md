# Regras comuns para os agentes de teste (11–20)

- Leia CONTRATO.md (seção 5), src/sim/cenarios.js, src/sim/veiculo.js (interface), src/controle/piloto.js (fases e .metricas/.eventos).
- Crie só `testes/aNN_<nome>.test.js` (+ `testes/aNN_<nome>.mjs` opcional, o script que faz as execuções e grava resultados)
  e `resultados/aNN_*` (via salvarResultados / salvarGrafico de cenarios.js). Não edite o simulador. Não faça commit.
- Simulação: `criarSimulacao({ projeto, fases, vento, semente, carga, altitude_base_m, estadoInicial })`, `sim.rodar(t_max, aoPasso)`,
  `sim.registro` (10 Hz), `sim.piloto.metricas`, `sim.piloto.eventos`, `sim.bateria.energiaPorFase`, `sim.falharMotor(i)`,
  `sim.vento.adicionarRajada({ inicio_s, duracao_s, amplitude_m_s: [0,0,10] })`, `sim.dano`, `sim.v_impacto_max_m_s`.
  Missão típica: `[{tipo:'desdobrar'},{tipo:'decolar',altitude_m:10,vz_m_s:2},{tipo:'pairar',duracao_s:60},{tipo:'pousar',vz_m_s:1}]`.
- Vento: repita cada teste com os 3 casos de `VENTOS` (calmo; 5 m/s lateral + W20 7,7; 10 m/s lateral + W20 15,4) e registre a semente.
- Versões do projeto (rode as três sempre que fizer sentido):
  1. `original` — projeto.json como está (o original NÃO consegue decolar: a 8C a bateria dá ~382 kW e pairar pede ~435 kW).
  2. `diag_bateria_folgada` — cópia do original com `bateria.C_max = 12`, só para separar limite de bateria de outros problemas (rotule claramente como diagnóstico; versao = 'diag_bateria_folgada').
  3. `corrigido` — `carregarProjeto('projeto_corrigido.json')` SE o arquivo existir quando você rodar (o agente 23 está escrevendo).
  O script deve aceitar a env `PROJETO=...` para rodar só uma versão; `salvarResultados` grava em resultados/<versao>/ quando versao ≠ 'original'.
- JSON no formato da seção 5 (pedido, condições, medido, esperado, aprovado, critério, gráficos, observações, semente) para CADA versão.
- Asserts do `.test.js` só falham por bug/instabilidade da simulação (NaN, explosão, controle divergindo sem limite físico). Reprovação de
  projeto vai no JSON. O `.test.js` deve ser rápido (≤ 60 s): use um subconjunto (ex.: vento calmo, versão original) e deixe o `.mjs`
  completo para gerar os resultados. Use `node testes/aNN_x.mjs` para gerar tudo.
- Gráficos com `salvarGrafico(nome, { titulo, x:{rotulo}, y:{rotulo}, series:[serie(sim,'campo','nome')], referencias:[{y, rotulo}] }, projeto)`.
- Resposta final ≤ 300 palavras: tabela medido × esperado × aprovado por versão e vento, semente, e problemas de simulação encontrados.
