import { Video } from "@remotion/media";
import {
  AbsoluteFill,
  Composition,
  Interactive,
  random,
  staticFile,
  useCurrentFrame,
} from "remotion";
import { LaserOlhos } from "./LaserOlhos";
import { WordCaptions } from "./WordCaptions";

// Quadro em que começa o raio (6,2 s, logo depois da fala)
const INICIO_LASER = 186;

// Um clipe = o vídeo do boneco + as legendas sincronizadas com a fala dele.
const BonecoInner: React.FC = () => {
  const frame = useCurrentFrame();
  // Tremidinha na tela enquanto o raio dispara
  const disparando = frame >= INICIO_LASER + 14 && frame < INICIO_LASER + 80;
  const tremX = disparando ? (random(`x-${frame}`) - 0.5) * 8 : 0;
  const tremY = disparando ? (random(`y-${frame}`) - 0.5) * 8 : 0;
  return (
    <>
      <AbsoluteFill
        style={{
          // um pouco de zoom para a tremida não mostrar bordas pretas
          transform: `scale(${disparando ? 1.02 : 1}) translate(${tremX}px, ${tremY}px)`,
        }}
      >
        <Video
          name="Boneco 3D (sem legenda)"
          src={staticFile("boneco.mp4")}
          style={{ width: "100%", height: "100%" }}
        />
        <LaserOlhos
          name="Raio azul dos olhos"
          from={INICIO_LASER}
          durationInFrames={102}
          quadroInicial={INICIO_LASER}
          cor="#3EA8FF"
          alvoInicioX={900}
          alvoInicioY={560}
          alvoFimX={1160}
          alvoFimY={650}
        />
      </AbsoluteFill>
      <WordCaptions
        name="Legendas da fala"
        highlightColor="#FFE14D"
        captions={[
          {
            text: "Ei,",
            startMs: 1500,
            endMs: 1709,
            timestampMs: 1604,
            confidence: null,
          },
          {
            text: " amiguinho",
            startMs: 1732,
            endMs: 2127,
            timestampMs: 1929,
            confidence: null,
          },
          {
            text: " do",
            startMs: 2162,
            endMs: 2231,
            timestampMs: 2196,
            confidence: null,
          },
          {
            text: " Mario!",
            startMs: 2301,
            endMs: 2719,
            timestampMs: 2510,
            confidence: null,
          },
          {
            text: " Para",
            startMs: 2998,
            endMs: 3230,
            timestampMs: 3114,
            confidence: null,
          },
          {
            text: " de",
            startMs: 3276,
            endMs: 3346,
            timestampMs: 3311,
            confidence: null,
          },
          {
            text: " spammar",
            startMs: 3392,
            endMs: 3729,
            timestampMs: 3560,
            confidence: null,
          },
          {
            text: " figurinhas",
            startMs: 3822,
            endMs: 4321,
            timestampMs: 4071,
            confidence: null,
          },
          {
            text: " do",
            startMs: 4368,
            endMs: 4426,
            timestampMs: 4397,
            confidence: null,
          },
          {
            text: " Mario",
            startMs: 4495,
            endMs: 4751,
            timestampMs: 4623,
            confidence: null,
          },
          {
            text: " no",
            startMs: 4774,
            endMs: 4832,
            timestampMs: 4803,
            confidence: null,
          },
          {
            text: " grupo",
            startMs: 4879,
            endMs: 5122,
            timestampMs: 5000,
            confidence: null,
          },
          {
            text: " do",
            startMs: 5157,
            endMs: 5227,
            timestampMs: 5192,
            confidence: null,
          },
          {
            text: " Mario!",
            startMs: 5296,
            endMs: 5958,
            timestampMs: 5627,
            confidence: null,
          },
        ]}
      />
    </>
  );
};

export const Boneco = Interactive.create({
  Component: BonecoInner,
  layout: "absolute-fill",
  componentName: "Boneco",
});

export const MyComponent: React.FC = () => {
  return <Boneco name="Boneco falando" />;
};

export const MyComposition = () => {
  return (
    <Composition
      id="BonecoFalando"
      component={MyComponent}
      durationInFrames={288}
      fps={30}
      width={1280}
      height={720}
    />
  );
};
