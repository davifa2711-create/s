import { Audio } from "@remotion/media";
import type React from "react";
import {
  AbsoluteFill,
  Interactive,
  interpolate,
  random,
  staticFile,
  useCurrentFrame,
} from "remotion";
import olhos from "./olhos.json";

// Posição dos olhos (em pixels do vídeo 1280x720), medida quadro a quadro
// no vídeo do boneco, para os raios acompanharem o balanço da cabeça.
type Ponto = [number, number];
const RASTREIO = olhos as [Ponto, Ponto][];

const CARGA = 14; // quadros com os olhos acendendo
const DISPARO = 66; // quadros com o raio ligado
const APAGAR = 16; // quadros do raio sumindo

const LaserOlhosInner: React.FC<{
  readonly cor: string;
  readonly quadroInicial: number;
  readonly alvoInicioX: number;
  readonly alvoInicioY: number;
  readonly alvoFimX: number;
  readonly alvoFimY: number;
}> = ({ cor, quadroInicial, alvoInicioX, alvoInicioY, alvoFimX, alvoFimY }) => {
  const frame = useCurrentFrame();
  const idx = Math.min(RASTREIO.length - 1, quadroInicial + frame);
  const [olhoE, olhoD] = RASTREIO[idx];

  const fimDisparo = CARGA + DISPARO;
  // Brilho dos olhos: acende, fica forte, apaga
  const brilho = interpolate(
    frame,
    [0, CARGA, fimDisparo, fimDisparo + APAGAR],
    [0, 1, 1, 0],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
  );
  // Raio: só depois da carga
  const raio = interpolate(
    frame,
    [CARGA - 2, CARGA + 2, fimDisparo, fimDisparo + APAGAR],
    [0, 1, 1, 0],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
  );
  const tremor = 0.75 + random(`tremor-${frame}`) * 0.5;

  // Ponto de impacto no chão, varrendo da esquerda para a direita
  const progresso = (f: number) =>
    interpolate(f, [CARGA, fimDisparo], [0, 1], {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
    });
  const alvoEm = (f: number): Ponto => {
    const p = progresso(f);
    return [
      alvoInicioX + (alvoFimX - alvoInicioX) * p,
      alvoInicioY + (alvoFimY - alvoInicioY) * p + Math.sin(f * 0.35) * 2,
    ];
  };
  const alvo = alvoEm(frame);

  // Marca de queimado no chão (rastro do raio)
  const rastro: Ponto[] = [];
  for (let f = CARGA; f <= Math.min(frame, fimDisparo); f += 2)
    rastro.push(alvoEm(f));
  const queimado = interpolate(
    frame,
    [CARGA, fimDisparo + APAGAR, fimDisparo + APAGAR + 30],
    [0, 0.55, 0],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
  );

  // Faíscas saindo do ponto de impacto
  const faiscas = Array.from({ length: 18 }, (_, i) => {
    const ciclo = 12;
    const idade = (frame + i * 7) % ciclo;
    const nasceu = frame - idade;
    const [ox, oy] = alvoEm(nasceu);
    const ang = -Math.PI * (0.1 + random(`ang-${i}-${nasceu}`) * 0.8);
    const vel = 6 + random(`vel-${i}-${nasceu}`) * 9;
    const x = ox + Math.cos(ang) * vel * idade;
    const y = oy + Math.sin(ang) * vel * idade + 0.6 * idade * idade;
    const vida = 1 - idade / ciclo;
    return { x, y, vida, i };
  });

  const larguraRaio = 9 * tremor;

  return (
    <>
      <Audio name="Som do laser" src={staticFile("laser.mp3")} volume={0.8} />

      {/* Clarão azul na tela inteira durante o disparo */}
      <AbsoluteFill
        style={{
          backgroundColor: cor,
          opacity: 0.12 * raio * tremor,
          mixBlendMode: "screen",
        }}
      />

      <svg width={1280} height={720} style={{ position: "absolute", inset: 0 }}>
        <defs>
          <filter id="brilho" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="9" />
          </filter>
          <filter id="brilhoFraco" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="3" />
          </filter>
          <radialGradient id="impacto">
            <stop offset="0%" stopColor="white" stopOpacity={1} />
            <stop offset="35%" stopColor={cor} stopOpacity={0.9} />
            <stop offset="100%" stopColor={cor} stopOpacity={0} />
          </radialGradient>
        </defs>

        {/* Queimado no chão */}
        {rastro.length > 1 ? (
          <polyline
            points={rastro.map(([x, y]) => `${x},${y + 6}`).join(" ")}
            fill="none"
            stroke="#1a1a22"
            strokeWidth={14}
            strokeLinecap="round"
            opacity={queimado}
            filter="url(#brilhoFraco)"
          />
        ) : null}

        {/* Os dois raios: halo azul borrado + núcleo claro */}
        {[olhoE, olhoD].map(([ex, ey], n) => (
          <g key={n} opacity={raio}>
            <line
              x1={ex}
              y1={ey}
              x2={alvo[0]}
              y2={alvo[1]}
              stroke={cor}
              strokeWidth={larguraRaio * 3.2}
              strokeLinecap="round"
              filter="url(#brilho)"
            />
            <line
              x1={ex}
              y1={ey}
              x2={alvo[0]}
              y2={alvo[1]}
              stroke={cor}
              strokeWidth={larguraRaio}
              strokeLinecap="round"
            />
            <line
              x1={ex}
              y1={ey}
              x2={alvo[0]}
              y2={alvo[1]}
              stroke="white"
              strokeWidth={larguraRaio * 0.35}
              strokeLinecap="round"
            />
          </g>
        ))}

        {/* Olhos brilhando */}
        {[olhoE, olhoD].map(([ex, ey], n) => (
          <g key={`olho-${n}`} opacity={brilho}>
            <circle
              cx={ex}
              cy={ey}
              r={26 * tremor}
              fill={cor}
              filter="url(#brilho)"
            />
            <circle cx={ex} cy={ey} r={9} fill={cor} />
            <circle cx={ex} cy={ey} r={5} fill="white" />
          </g>
        ))}

        {/* Impacto e faíscas */}
        <g opacity={raio}>
          <circle
            cx={alvo[0]}
            cy={alvo[1]}
            r={44 * tremor}
            fill="url(#impacto)"
          />
          {faiscas.map((f) => (
            <circle
              key={f.i}
              cx={f.x}
              cy={f.y}
              r={2.5 + f.vida * 2.5}
              fill={f.i % 3 === 0 ? "white" : cor}
              opacity={f.vida}
            />
          ))}
        </g>
      </svg>
    </>
  );
};

export const LaserOlhos = Interactive.create({
  Component: LaserOlhosInner,
  layout: "absolute-fill",
  componentName: "LaserOlhos",
  schema: {
    cor: { type: "color", default: "#3EA8FF", description: "Cor do raio" },
    quadroInicial: { type: "hidden" },
    alvoInicioX: {
      type: "number",
      hiddenFromList: false,
      default: 900,
      description: "Alvo inicial X",
    },
    alvoInicioY: {
      type: "number",
      hiddenFromList: false,
      default: 560,
      description: "Alvo inicial Y",
    },
    alvoFimX: {
      type: "number",
      hiddenFromList: false,
      default: 1160,
      description: "Alvo final X",
    },
    alvoFimY: {
      type: "number",
      hiddenFromList: false,
      default: 650,
      description: "Alvo final Y",
    },
  },
});
