import type { Caption } from "@remotion/captions";
import { createTikTokStyleCaptions } from "@remotion/captions";
import type React from "react";
import { useMemo } from "react";
import {
  AbsoluteFill,
  Interactive,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";

// Legendas estilo TikTok: mostra um grupo de palavras por vez
// e destaca (amarelo + "pulo") a palavra que está sendo falada.
const WordCaptionsInner: React.FC<{
  readonly captions: Caption[];
  readonly highlightColor: string;
  readonly style?: React.CSSProperties;
}> = ({ captions, highlightColor, style }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const timeMs = (frame / fps) * 1000;

  const { pages } = useMemo(
    () =>
      createTikTokStyleCaptions({
        captions,
        combineTokensWithinMilliseconds: 1100,
      }),
    [captions],
  );

  const pageIndex = pages.findIndex((p, i) => {
    const next = pages[i + 1];
    const end = next ? next.startMs : p.startMs + p.durationMs + 400;
    return timeMs >= p.startMs && timeMs < end;
  });
  if (pageIndex === -1) return null;
  const page = pages[pageIndex];

  // Entrada do grupo de palavras
  const pageFrame = frame - Math.round((page.startMs / 1000) * fps);
  const entrada = spring({ frame: pageFrame, fps, config: { damping: 14 } });

  return (
    <AbsoluteFill
      style={{
        justifyContent: "flex-end",
        alignItems: "center",
        paddingBottom: 40,
        ...style,
      }}
    >
      <div
        style={{
          maxWidth: 1100,
          textAlign: "center",
          fontFamily: "Arial Black, Arial, Helvetica, sans-serif",
          fontWeight: 900,
          fontSize: 62,
          lineHeight: 1.15,
          textTransform: "uppercase",
          color: "white",
          WebkitTextStroke: "10px black",
          paintOrder: "stroke fill",
          textShadow: "0 6px 0 rgba(0,0,0,0.35)",
          transform: `scale(${interpolate(entrada, [0, 1], [0.8, 1])})`,
          opacity: entrada,
          whiteSpace: "pre-wrap",
        }}
      >
        {page.tokens.map((t) => {
          const ativo = timeMs >= t.fromMs && timeMs < t.toMs;
          const tokFrame = frame - Math.round((t.fromMs / 1000) * fps);
          const pulo = ativo
            ? spring({
                frame: tokFrame,
                fps,
                config: { damping: 10, stiffness: 200 },
              })
            : 0;
          const espaco = t.text.startsWith(" ") ? " " : "";
          return (
            <span key={t.fromMs}>
              {espaco}
              <span
                style={{
                  display: "inline-block",
                  color: ativo ? highlightColor : "white",
                  transform: `translateY(${-pulo * 8}px)`,
                }}
              >
                {t.text.trimStart()}
              </span>
            </span>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};

export const WordCaptions = Interactive.create({
  Component: WordCaptionsInner,
  layout: "none",
  componentName: "WordCaptions",
  schema: {
    ...Interactive.captionsSchema,
    highlightColor: {
      type: "color",
      default: "#FFE14D",
      description: "Cor da palavra falada",
    },
  },
});
