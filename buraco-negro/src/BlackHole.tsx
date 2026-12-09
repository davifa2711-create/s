import React, {useLayoutEffect, useRef, useState} from 'react';
import {
  AbsoluteFill, Audio, Sequence, continueRender, delayRender, staticFile,
  useCurrentFrame, useVideoConfig, random,
} from 'remotion';
import {FRAG, VERT} from './shader';

// Quadro (30 fps) em que as mãos se encontram — detectado pelo pico de áudio (~3,63 s)
export const CLAP_FRAME = 109;
export const AFTER_CLAP = 125;
const SOURCE_FRAMES = 127;
// Onde as mãos se encontram (0..1, origem no topo-esquerdo)
const CENTER: [number, number] = [0.5, 0.52];

const frameSrc = (i: number) =>
  staticFile(`frames/${String(Math.min(i, SOURCE_FRAMES - 1) + 1).padStart(3, '0')}.jpg`);

type GLState = {gl: WebGLRenderingContext; prog: WebGLProgram; tex: WebGLTexture};

const initGL = (canvas: HTMLCanvasElement): GLState => {
  const gl = canvas.getContext('webgl', {preserveDrawingBuffer: true, antialias: false})!;
  const sh = (type: number, src: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || 'shader');
    return s;
  };
  const prog = gl.createProgram()!;
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT));
  gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG));
  gl.linkProgram(prog);
  gl.useProgram(prog);
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, 'pos');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const tex = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return {gl, prog, tex};
};

export const BlackHole: React.FC = () => {
  const frame = useCurrentFrame();
  const {width, height, fps} = useVideoConfig();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const glRef = useRef<GLState | null>(null);
  const [handle] = useState(() => delayRender('primeiro quadro'));
  const t = (frame - CLAP_FRAME) / fps; // segundos desde a palma

  useLayoutEffect(() => {
    const h = delayRender(`quadro ${frame}`);
    const img = new Image();
    img.onload = () => {
      if (!glRef.current) glRef.current = initGL(canvasRef.current!);
      const {gl, prog, tex} = glRef.current;
      gl.viewport(0, 0, width, height);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, img);
      // tremor de câmera: forte na palma, contínuo durante a sucção
      const shakeAmp = t < 0 ? 0 : 0.012 * Math.exp(-t * 5) + 0.004 * Math.min(1, t / 1.5) * (t < 3.4 ? 1 : 0)
        + (t > 3.55 && t < 3.9 ? 0.015 * Math.exp(-(t - 3.55) * 10) : 0);
      const sx = (random(`x${frame}`) - 0.5) * 2 * shakeAmp;
      const sy = (random(`y${frame}`) - 0.5) * 2 * shakeAmp;
      const u = (n: string) => gl.getUniformLocation(prog, n);
      gl.uniform1i(u('tex'), 0);
      gl.uniform2f(u('res'), width, height);
      gl.uniform2f(u('center'), CENTER[0], CENTER[1]);
      gl.uniform2f(u('shake'), sx, sy);
      gl.uniform1f(u('t'), t);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      continueRender(h);
      continueRender(handle);
    };
    img.onerror = () => { throw new Error('falha ao carregar ' + img.src); };
    img.src = frameSrc(frame);
  }, [frame]);

  return (
    <AbsoluteFill style={{backgroundColor: 'black'}}>
      <canvas ref={canvasRef} width={width} height={height} style={{width: '100%', height: '100%'}} />
      <Audio src={staticFile('audio.m4a')} />
      <Sequence from={CLAP_FRAME}>
        <Audio src={staticFile('sfx.wav')} volume={0.9} />
      </Sequence>
    </AbsoluteFill>
  );
};
