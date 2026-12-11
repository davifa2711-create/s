export const VERT = `
attribute vec2 pos;
varying vec2 vUv;
void main(){ vUv = vec2(pos.x*0.5+0.5, 0.5-pos.y*0.5); gl_Position = vec4(pos,0.0,1.0); }`;

export const FRAG = `
precision highp float;
varying vec2 vUv;
uniform sampler2D tex;
uniform vec2 res, center, shake;
uniform float t;

float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
float noise(vec2 p){
  vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y);
}
float fbm(vec2 p){ float v=0.0,a=0.5; for(int i=0;i<5;i++){ v+=a*noise(p); p*=2.03; a*=0.5; } return v; }
mat2 rot(float a){ float c=cos(a), s=sin(a); return mat2(c,-s,s,c); }

vec3 stars(vec2 q){
  vec3 col = vec3(0.0);
  for(int l=0;l<3;l++){
    float sc = 60.0 + float(l)*55.0;
    vec2 g = q*sc; vec2 id = floor(g); vec2 f = fract(g)-0.5;
    float h = hash(id + float(l)*17.0);
    vec2 o = vec2(hash(id+3.1), hash(id+7.7))-0.5;
    float d = length(f - o*0.7);
    float b = step(0.86, h) * smoothstep(0.09, 0.0, d) * (0.5 + 0.5*hash(id+1.3));
    col += b * mix(vec3(0.7,0.8,1.0), vec3(1.0,0.85,0.7), hash(id+9.0));
  }
  // nebulosa sutil
  float n = fbm(q*3.0);
  col += vec3(0.10,0.04,0.16)*smoothstep(0.45,0.9,n) + vec3(0.02,0.05,0.10)*n;
  return col;
}

vec3 sampleImg(vec2 uv){
  vec3 c = texture2D(tex, clamp(uv, 0.0, 1.0)).rgb;
  vec2 e = smoothstep(vec2(0.0), vec2(0.004), uv) * smoothstep(vec2(0.0), vec2(0.004), 1.0-uv);
  return c * e.x * e.y; // fora da imagem = vazio
}
float inImg(vec2 uv){
  vec2 e = smoothstep(vec2(-0.002), vec2(0.004), uv) * smoothstep(vec2(-0.002), vec2(0.004), 1.0-uv);
  return e.x*e.y;
}

void main(){
  vec2 uv = vUv + shake;
  if (t < 0.0) { gl_FragColor = vec4(texture2D(tex, clamp(uv,0.0,1.0)).rgb, 1.0); return; }

  float aspect = res.y/res.x;
  vec2 d = (uv - center) * vec2(1.0, aspect);   // unidades de largura
  float r = length(d);

  // ---- linha do tempo (t em segundos desde a palma) ----
  float birth   = smoothstep(0.0, 0.35, t);
  float P       = smoothstep(0.25, 3.0, t);             // progresso da sucção
  float implode = smoothstep(3.3, 3.62, t);             // buraco colapsa no final
  float Rs = (0.012 + 0.05*birth + 0.06*P) * (1.0 - implode);  // horizonte de eventos

  // ---- distorção: lente gravitacional + redemoinho + colapso ----
  float swirl = (0.35*birth + 9.0*P) * 0.05 / (r + 0.03);
  float re = mix(1.3, Rs*0.9, pow(P, 1.1));                 // borda visível da imagem
  float collapse = max(1.0, 1.15/re) * (1.0 + 0.6*P*exp(-r*4.0));
  float lens = Rs*Rs*1.6 / max(r, 1e-4);

  vec3 col;
  vec3 ch = vec3(1.0, 1.0+0.03*P, 1.0+0.06*P);          // aberração cromática
  vec3 starsCol;
  {
    vec2 dir = rot(swirl) * d / max(r,1e-5);
    float rs = (r + lens);
    // estrelas: só lente + redemoinho (o espaço "por trás")
    starsCol = stars((dir*rs*(1.0+0.4*P))*0.6 + 0.37) * smoothstep(0.0, 0.9, t);
    float m = 0.0;
    for(int k=0;k<3;k++){
      float rr = rs * collapse * ch[k];
      vec2 suv = center + dir*rr*vec2(1.0, 1.0/aspect);
      vec3 s = sampleImg(suv);
      col[k] = s[k];
      if(k==1) m = inImg(suv);
    }
    // matéria caindo esquenta / avermelha perto do horizonte
    float heat = exp(-(r-Rs)/(0.05+0.1*P)) * birth;
    col = mix(col, col*vec3(1.6,0.7,0.35) + vec3(0.15,0.04,0.0)*heat, clamp(heat*0.9,0.0,1.0));
    col = mix(starsCol, col, m);
  }

  // ---- disco de acreção inclinado ----
  vec2 q = rot(0.35) * d;
  vec2 qd = vec2(q.x, q.y*3.6);
  float dr = length(qd);
  float ang = atan(qd.y, qd.x);
  float inner = Rs*1.35, outer = Rs*(3.4 + 1.5*P);
  float band = smoothstep(inner*0.92, inner*1.15, dr) * (1.0 - smoothstep(inner, outer, dr));
  float swirlN = fbm(vec2(ang*2.5 - t*7.0 + 2.0/(dr+0.02)*0.15, dr*28.0 - t*2.0));
  float doppler = 0.55 + 0.45*cos(ang + 0.6);
  float diskI = band * (0.35 + 1.1*swirlN) * doppler * birth * (1.0 - implode) * (0.6 + 0.8*P);
  vec3 hot = mix(vec3(1.0,0.35,0.05), vec3(1.0,0.85,0.55), smoothstep(outer, inner, dr));
  hot = mix(hot, vec3(1.0,0.98,0.92), smoothstep(inner*1.6, inner, dr));
  // parte de trás do disco fica atrás do buraco (q.y<0 = em cima na tela)
  float front = step(0.0, q.y);
  vec3 disk = hot * diskI * 1.6;

  // anel de fótons
  float ring = exp(-abs(r - Rs*1.08)/(0.0035+0.004*P)) * birth * (1.0 - implode);
  vec3 ringCol = vec3(1.0,0.75,0.45) * ring * 1.3;

  // horizonte de eventos
  float hole = 1.0 - smoothstep(Rs*0.96, Rs*1.04, r);

  col += disk * (1.0 - front);          // disco de trás
  col += ringCol;
  col *= (1.0 - hole);                  // escuridão total
  col += disk * front;                  // disco da frente, por cima do buraco
  // brilho geral
  col += vec3(1.0,0.5,0.2) * exp(-r/(Rs*2.0+1e-3)) * 0.25 * birth * (1.0-implode) * (1.0-hole);

  // clarão da palma
  col += vec3(1.0,0.95,0.9) * exp(-t*9.0) * exp(-r*7.0) * 1.0;
  // clarão do colapso final + fade para o vazio
  float bang = smoothstep(3.55,3.62,t) * exp(-max(t-3.62,0.0)*6.0);
  col += vec3(0.85,0.9,1.0) * bang * (exp(-r*9.0)*1.8 + exp(-r*3.0)*0.35);
  col *= 1.0 - smoothstep(3.75, 4.15, t) * 0.85;

  // vinheta
  col *= 1.0 - 0.35*smoothstep(0.4, 1.1, length((vUv-0.5)*vec2(1.0,1.4))) * birth;
  gl_FragColor = vec4(col, 1.0);
}`;
