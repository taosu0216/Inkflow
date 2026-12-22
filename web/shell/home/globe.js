// Earth and every active satellite, drawn from real orbits. One WebGL context serves any number of canvases.
// Orbits: CelesTrak. Ground, city lights and clouds: NASA (Blue Marble, Black Marble, VIIRS).
const MU = 398600.4418,
  RE = 6378.137,
  TAU = Math.PI * 2,
  clamp = (v, a, b) => Math.max(a, Math.min(b, v))
export const KINDS = ['星链', '其他宽带星座', '导航', '地球静止轨道', '科研、遥感和其他', '空间站和飞船']
export const LOOKS = { photo: 0, print: 1, poster: 2 }

const ORBIT = `
const float MU=${MU.toFixed(4)}, RE=${RE.toFixed(3)};
uniform float uT;
vec3 orbit(float n,float e,float i,float O,float w,float M){
  float E=M+e*sin(M)*(1.+e*cos(M));
  for(int k=0;k<3;k++)E-=(E-e*sin(E)-M)/(1.-e*cos(E));
  float a=pow(MU/(n*n),1./3.)/RE;
  vec2 q=a*vec2(cos(E)-e,sqrt(1.-e*e)*sin(E));
  vec2 r=vec2(q.x*cos(w)-q.y*sin(w),q.x*sin(w)+q.y*cos(w));
  return vec3(r.x*cos(O)-r.y*cos(i)*sin(O),r.x*sin(O)+r.y*cos(i)*cos(O),r.y*sin(i));
}
uniform vec3 uC; uniform mat3 uR; uniform float uF; uniform vec2 uRes,uO;
vec3 see(vec3 p){return (p-uC)*uR;}                       // camera space: right, up, forward
vec4 clip(vec3 v){return v.z<.02?vec4(2.,2.,2.,1.):vec4((v.xy/v.z*uF+uO)*2./uRes,0.,1.);}
float hidden(vec3 p){vec3 d=p-uC;float l=length(d);d/=l;float t=-dot(uC,d);float b=dot(uC,uC)-t*t;return b<1.&&t>0.&&l>t-sqrt(max(0.,1.-b))?1.:0.;}
float shade(vec3 p,vec3 s){float d=dot(p,s);return d<0.&&length(p-s*d)<1.?1.:0.;}`

const EARTH = `#version 300 es
precision highp float;
uniform vec3 uC,uSun; uniform mat3 uR; uniform float uF,uGmst,uLights,uCloud,uAir,uStars,uRows; uniform vec2 uRes,uO,uAt; uniform int uLook;
uniform vec4 uInk,uPaper,uSea; uniform sampler2D tDay,tAux; out vec4 o;
const float PI=3.14159265;
float hash(vec3 p){p=fract(p*vec3(.1031,.1030,.0973));p+=dot(p,p.yxz+33.33);return fract((p.x+p.y)*p.z);}
float stars(vec3 d){vec3 p=d*150.,i=floor(p),f=fract(p)-.5;float h=hash(i);if(h<.982)return 0.;float r=length(f-(vec3(hash(i+1.),hash(i+2.),hash(i+3.))-.5)*.7);return smoothstep(.13,.0,r)*(.2+.8*pow(hash(i+4.),3.));}
void main(){
  vec2 q=gl_FragCoord.xy-uAt-uRes*.5-uO; vec3 d=normalize(uR*vec3(q,uF));
  float tc=-dot(uC,d); vec3 m=uC+d*tc; float b=length(m), pw=max(tc,.01)/uF;
  float cover=tc>0.?smoothstep(1.+pw*.8,1.-pw*.8,b):0.;
  vec4 back=vec4(0.);
  if(uStars>0.)back=vec4(vec3(stars(d))*uStars,0.);
  vec3 col=vec3(0.); float alpha=cover;
  if(cover>0.){
    float h=sqrt(max(0.,1.-min(b,1.)*min(b,1.))); vec3 n=normalize(uC+d*(tc-h));
    float lon=atan(n.y,n.x)-uGmst, lat=asin(clamp(n.z,-1.,1.)), nv=max(dot(n,-d),0.), mu=dot(n,uSun);
    vec2 uv=vec2(lon/(2.*PI)+.5,.5-lat/PI); float lod=log2(max(1.,float(textureSize(tDay,0).x)/(2.*PI)*pw/max(.22,nv)));
    if(uLook==0){
      vec3 base=pow(textureLod(tDay,uv,lod).rgb,vec3(2.1)); vec3 a=textureLod(tAux,uv,lod).rgb;
      vec3 st=uSun-n*mu; vec3 east=normalize(vec3(-n.y,n.x,1e-5)), north=cross(n,east);
      vec2 so=vec2(dot(st,east)/max(.2,cos(lat)),-dot(st,north))*vec2(.5,1.)*.0032;
      float sh=textureLod(tAux,uv+so,lod+.5).g*uCloud, cl=a.g*uCloud;
      float sunlit=pow(max(mu,0.),.82), edge=smoothstep(-.06,.16,mu);
      vec3 warm=mix(vec3(1.,.46,.22),vec3(1.,.97,.92),smoothstep(.0,.34,mu));
      vec3 lit=base*(1.-sh*.5)*1.95*sunlit*warm;
      float sea=1.-a.b; vec3 hv=normalize(uSun-d); lit+=sea*(1.-cl)*pow(max(dot(n,hv),0.),260.)*vec3(1.,.80,.56)*.42*edge;
      lit=mix(lit,vec3(1.02)*sunlit*warm*1.02,cl*.9);
      float dark=1.-smoothstep(-.20,.05,mu);
      a.r=max(0.,a.r-.12)/.88; float city=pow(a.r,1.5)*(1.-cl*.55); // the picture format leaves a faint grain
      lit+=dark*(base*vec3(.05,.075,.09)*1.5+cl*vec3(.010,.014,.017)+city*vec3(1.,.66,.30)*uLights*2.4+pow(a.r,4.)*vec3(1.,.9,.7)*uLights*1.6);
      float rim=pow(1.-nv,3.2); vec3 air=vec3(.30,.60,.74)*smoothstep(-.22,.35,mu)+vec3(1.,.36,.12)*exp(-pow((mu+.02)/.10,2.))*.75;
      lit+=air*(rim*.95+.022)*uAir;
      col=pow(lit/(1.+lit*.28),vec3(1./2.1));
    }else{
      vec3 key=normalize(uR*vec3(-.55,.62,-.56)); float light=smoothstep(-.35,.9,dot(n,key));
      if(uLook==1){
        float lr=(lat/PI+.5)*uRows, ri=floor(lr), latc=((ri+.5)/uRows-.5)*PI, cnt=max(3.,floor(2.*uRows*cos(latc)+.5)), odd=mod(ri,2.)*.5;
        float lo=(fract(lon/(2.*PI)+.5))*cnt+odd, ci=floor(lo); vec2 uvc=vec2((ci+.5-odd)/cnt,.5-latc/PI);
        vec3 a=textureLod(tAux,uvc,3.).rgb; float land=smoothstep(.35,.65,a.b);
        float r=mix(.115,.30+.17*(1.-light),land)*mix(1.25,.85,light); vec2 c=vec2((fract(lo)-.5)*cos(lat)/max(.05,cos(latc)),fract(lr)-.5);
        float aa=clamp(pw*uRows/PI/max(nv,.3),.02,.4); float dotk=smoothstep(r+aa*.6,r-aa*.6,length(c));
        dotk=mix(dotk,mix(.045,.42,land),smoothstep(.30,.75,aa));
        vec3 disc=mix(uSea.rgb,uPaper.rgb,light*.85); col=mix(disc,uInk.rgb,dotk*uInk.a);
      }else{
        vec3 a=textureLod(tAux,uv,lod+1.).rgb; float land=smoothstep(.3,.7,a.b), k=lat/PI*uRows;
        float w=mix(.0,.14+.30*light,land); float aa=clamp(pw*uRows/PI/max(nv,.2),.02,.5);
        float ln=smoothstep(w+aa*.6,w-aa*.6,abs(fract(k)-.5)); ln=mix(ln,w*2.,smoothstep(.3,.6,aa));
        vec3 disc=mix(uSea.rgb,uPaper.rgb,.25+light*.75); col=mix(disc,uInk.rgb,ln*uInk.a);
      }
      float rimk=smoothstep(.16,.0,nv); col=mix(col,uInk.rgb,rimk*.18*uAir);
    }
  }
  if(uLook==0&&uAir>0.&&b>1.-pw&&tc>0.){
    float alt=max(0.,b-1.); vec3 nn=m/b; float mu=dot(nn,uSun);
    float g=(exp(-alt/.013)*.85+exp(-alt/.05)*.24)*uAir;
    float k=smoothstep(-.32,.30,mu); vec3 ac=mix(vec3(1.,.42,.16),vec3(.46,.78,.92),smoothstep(-.12,.24,mu));
    float ga=clamp(g*k,0.,1.)*(1.-cover); back=vec4(back.rgb*(1.-ga)+ac*ga,ga);
  }
  o=vec4(col*alpha,alpha)+back*(1.-alpha);
}`

const DOTS = `#version 300 es
precision highp float;
layout(location=0) in vec4 el; layout(location=1) in vec4 en;
${ORBIT}
uniform vec3 uSun; uniform vec4 uA[6],uB[6]; uniform float uWave,uDot,uShadow,uCut; out vec4 vc; out float vs;
void main(){
  int k=int(en.w+.5); vec3 p=orbit(el.x,el.y,el.z,el.w,en.x,en.y+el.x*uT); vec3 v=see(p);
  float w=uWave*1.36-.18, y=p.z/length(p)*.5+.5, m=smoothstep(-.05,.05,w-y), ring=exp(-pow((w-y)/.045,2.))*step(.001,uWave)*step(uWave,.999);
  vec4 c=mix(uA[k],uB[k],m); float s=c.a*uDot*clamp(uF/v.z/uRes.y*2.2,.55,2.6)*(1.+ring*.9);
  if(en.z>uCut||hidden(p)>.5||c.a<.02)s=0.;
  float dark=shade(p,uSun)*uShadow; vc=vec4(c.rgb,1.-dark*.62); vs=s;
  gl_Position=s<=0.?vec4(2.,2.,2.,1.):clip(v); gl_PointSize=s+1.5;
}`
const DOTF = `#version 300 es
precision highp float; in vec4 vc; in float vs; uniform float uGlow; out vec4 o;
void main(){ float r=length(gl_PointCoord-.5)*(vs+1.5); float a=smoothstep(vs*.5+.6,vs*.5-.6,r); float g=uGlow*exp(-r*r/(vs*vs*.12+.2))*.5; a=clamp(a+g,0.,1.)*vc.a; o=vec4(vc.rgb*a,a*(1.-uGlow*.6)); }`

const TRAIL = `#version 300 es
precision highp float;
layout(location=0) in vec4 el; layout(location=1) in vec4 en;
${ORBIT}
uniform float uSpan,uSeg; uniform vec4 uA[6]; out vec4 vc;
void main(){ float k=float(gl_VertexID)/(uSeg-1.); int c=int(en.w+.5); vec3 p=orbit(el.x,el.y,el.z,el.w,en.x,en.y+el.x*uT-uSpan*(1.-k)); vec3 v=see(p);
  float far=smoothstep(3.2,1.3,length(p)); vc=vec4(uA[c].rgb,(uSpan>6.?1.:k*k)*(hidden(p)>.5?0.:1.)*step(.02,uA[c].a)*mix(.35,1.,far)); gl_Position=clip(v); }`
const TRAILF = `#version 300 es
precision highp float; in vec4 vc; uniform float uAlpha; out vec4 o; void main(){ float a=vc.a*uAlpha; o=vec4(vc.rgb*a,a); }`

const RIBBON = `#version 300 es
precision highp float;
${ORBIT}
uniform vec4 uEl; uniform vec2 uEn; uniform float uSeg,uWidth,uSpan; out float vk; out float vh; out float vside;
void main(){ float k=float(gl_VertexID/2)/uSeg, side=float(gl_VertexID%2)*2.-1.; float M=uEn.y+uEl.x*uT-uSpan*(1.-k);
  vec3 p=orbit(uEl.x,uEl.y,uEl.z,uEl.w,uEn.x,M), p2=orbit(uEl.x,uEl.y,uEl.z,uEl.w,uEn.x,M+.01); vec4 a=clip(see(p)),b=clip(see(p2));
  vec2 t=normalize((b.xy-a.xy)*uRes+1e-6); gl_Position=vec4(a.xy+vec2(-t.y,t.x)*side*(uWidth+1.5)/uRes,0.,1.); vk=k; vh=hidden(p); vside=side; }`
const RIBBONF = `#version 300 es
precision highp float; in float vk,vh,vside; uniform vec4 uCol; uniform float uWidth,uDraw; out vec4 o;
void main(){ float w=uWidth+1.5; float a=smoothstep(w*.5,w*.5-1.4,abs(vside)*w*.5)*uCol.a*mix(.16,1.,vk*vk)*(vh>.5?.22:1.)*smoothstep(1.-uDraw-.002,1.-uDraw+.002,vk); o=vec4(uCol.rgb*a,a); }`

export function sunAt(ms) {
  // unit vector to the sun, same axes as the orbits
  const n = ms / 86400000 + 2440587.5 - 2451545,
    r = Math.PI / 180,
    g = (357.528 + 0.9856003 * n) * r,
    l = (280.46 + 0.9856474 * n + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * r,
    e = 23.439 * r
  return [Math.cos(l), Math.cos(e) * Math.sin(l), Math.sin(e) * Math.sin(l)]
}
export const gmst = ms => (((280.46061837 + 360.98564736629 * (ms / 86400000 + 2440587.5 - 2451545)) % 360) * Math.PI) / 180
export const sunLon = ms => {
  const s = sunAt(ms)
  return ((((Math.atan2(s[1], s[0]) - gmst(ms)) * 180) / Math.PI + 540 + 360 * 4) % 360) - 180
}
export function placeAt(el, t) {
  // [n, e, i, raan, argp, m0] at t seconds after the data's epoch, in Earth radii
  const [n, e, i, O, w, M0] = el,
    M = M0 + n * t
  let E = M + e * Math.sin(M)
  for (let k = 0; k < 4; k++) E -= (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E))
  const a = Math.cbrt(MU / (n * n)) / RE,
    x = a * (Math.cos(E) - e),
    y = a * Math.sqrt(1 - e * e) * Math.sin(E),
    c = x * Math.cos(w) - y * Math.sin(w),
    s = x * Math.sin(w) + y * Math.cos(w)
  return [c * Math.cos(O) - s * Math.cos(i) * Math.sin(O), c * Math.sin(O) + s * Math.cos(i) * Math.cos(O), s * Math.sin(i)]
}

export async function readOrbits(buf) {
  if (new Uint8Array(buf, 0, 2).join() === '31,139') buf = await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
  const v = new DataView(buf),
    len = v.getUint32(0, true),
    head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, len))),
    n = head.count
  let at = 4 + len
  const motion = new Uint32Array(buf.slice(at, (at += n * 4))),
    part = () => new Uint16Array(buf.slice(at, (at += n * 2))),
    e = part(),
    i = part(),
    O = part(),
    w = part(),
    M = part(),
    kind = new Uint8Array(buf.slice(at, (at += n))),
    year = new Uint8Array(buf.slice(at, (at += n)))
  const el = new Float32Array(n * 4),
    en = new Float32Array(n * 4),
    alt = new Float32Array(n)
  for (let k = 0; k < n; k++) {
    const m = (motion[k] / (2 ** 24 - 1)) * head.motion
    alt[k] = Math.cbrt(MU / (m * m)) - RE
    el.set([m, e[k] / 65535, (i[k] / 65535) * Math.PI, (O[k] / 65535) * TAU], k * 4)
    en.set([(w[k] / 65535) * TAU, (M[k] / 65535) * TAU, (k * 0.61803398875) % 1, kind[k]], k * 4)
  }
  return { ...head, epoch: Date.parse(head.epoch), el, en, alt, kind, year }
}
/** Addresses of the orbits and the two pictures. In a sandboxed work fetch is closed: pass the bytes and let the browser load the pictures. */
export async function loadGlobe({ orbits, day, aux, direct }) {
  const picture = async url => {
    if (direct) {
      const image = new Image()
      image.src = url
      await image.decode()
      return image
    }
    const response = await fetch(url)
    if (!response.ok) throw Error(url)
    return createImageBitmap(await response.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' })
  }
  const [data, ground, layers] = await Promise.all([
    typeof orbits === 'string'
      ? fetch(orbits)
          .then(r => r.arrayBuffer())
          .then(readOrbits)
      : readOrbits(orbits),
    picture(day),
    picture(aux),
  ])
  return { data, day: ground, aux: layers }
}

export const looks = {
  photo: {
    look: 'photo',
    ink: [0, 0, 0, 1],
    paper: [0, 0, 0, 1],
    sea: [0, 0, 0, 1],
    glow: 1,
    colors: ['#ffb27a', '#7fe3c4', '#ffe07a', '#ff8fa3', '#f4f1ea', '#ffffff'],
    sizes: [1.5, 1.7, 2.6, 2.2, 1.6, 5],
  },
  print: {
    look: 'print',
    ink: '#1c2b25',
    paper: '#fbf7ee',
    sea: '#e9e2d2',
    glow: 0,
    colors: ['#e5472a', '#1f8f6a', '#d99a12', '#1c2b25', '#7a857c', '#1c2b25'],
    sizes: [1.5, 1.8, 2.8, 2.2, 1.6, 5],
  },
  poster: {
    look: 'poster',
    ink: '#fff1dc',
    paper: '#ef4f2b',
    sea: '#d63d1c',
    glow: 0,
    colors: ['#fff1dc', '#ffd27a', '#ffd27a', '#fff1dc', '#fff1dc', '#ffffff'],
    sizes: [1.3, 1.5, 2.4, 2, 1.4, 5],
  },
}
const rgb = c => (Array.isArray(c) ? c.slice(0, 3) : [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16) / 255))

/** Starts building a program. `ready` waits for it without stopping the page. */
export function program(gl, vs, fs) {
  const p = gl.createProgram()
  for (const [type, src] of [
    [gl.VERTEX_SHADER, vs],
    [gl.FRAGMENT_SHADER, fs],
  ]) {
    const s = gl.createShader(type)
    gl.shaderSource(s, src)
    gl.compileShader(s)
    gl.attachShader(p, s)
  }
  gl.linkProgram(p)
  return { p, u: {} }
}
export async function ready(gl, programs) {
  const side = gl.getExtension('KHR_parallel_shader_compile'),
    done = () => !side || programs.every(({ p }) => gl.getProgramParameter(p, side.COMPLETION_STATUS_KHR))
  while (!done()) await new Promise(r => setTimeout(r, 12))
  for (const { p, u } of programs) {
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p) || 'no program')
    for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i < n; i++) {
      const { name } = gl.getActiveUniform(p, i)
      u[name.replace('[0]', '')] = gl.getUniformLocation(p, name)
    }
  }
}
export class Globe {
  constructor(assets) {
    this.data = assets.data
    const canvas = (this.canvas = document.createElement('canvas'))
    canvas.width = canvas.height = 16
    const gl = (this.gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, powerPreference: 'high-performance' }))
    if (!gl) throw Error('no webgl2')
    this.earth = program(gl, '#version 300 es\nlayout(location=0) in vec2 p;void main(){gl_Position=vec4(p,0.,1.);}', EARTH)
    this.dots = program(gl, DOTS, DOTF)
    this.trail = program(gl, TRAIL, TRAILF)
    this.ribbon = program(gl, RIBBON, RIBBONF)
    const buffer = data => {
      const b = gl.createBuffer()
      gl.bindBuffer(gl.ARRAY_BUFFER, b)
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW)
      return b
    }
    const quad = buffer(new Float32Array([-1, -1, 3, -1, -1, 3])),
      el = buffer(this.data.el),
      en = buffer(this.data.en)
    const vao = (bufs, size, step) => {
      const v = gl.createVertexArray()
      gl.bindVertexArray(v)
      bufs.forEach((b, i) => {
        gl.bindBuffer(gl.ARRAY_BUFFER, b)
        gl.enableVertexAttribArray(i)
        gl.vertexAttribPointer(i, size, gl.FLOAT, false, step ? 16 * step : 0, 0)
        if (step) gl.vertexAttribDivisor(i, 1)
      })
      gl.bindVertexArray(null)
      return v
    }
    this.vQuad = vao([quad], 2)
    this.vDots = vao([el, en], 4)
    this.vTrail = vao([el, en], 4, 1)
    const few = a => {
      const n = Math.floor(this.data.count / 17),
        out = new Float32Array(n * 4)
      for (let i = 0; i < n; i++) out.set(a.subarray(i * 68, i * 68 + 4), i * 4)
      return buffer(out)
    }
    this.vSome = vao([few(this.data.el), few(this.data.en)], 4, 1)
    this.vNone = gl.createVertexArray()
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE)
    this.tex = [assets.day, assets.aux].map((img, i) => {
      const t = gl.createTexture()
      gl.activeTexture(gl.TEXTURE0 + i)
      gl.bindTexture(gl.TEXTURE_2D, t)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, img)
      gl.generateMipmap(gl.TEXTURE_2D)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
      return t
    })
    canvas.addEventListener('webglcontextlost', e => {
      e.preventDefault()
      this.lost = true
    })
  }
  ready() {
    return ready(this.gl, [this.earth, this.dots, this.trail, this.ribbon])
  }
  /** One drawing surface, made large enough at the start: growing it later would stop the page for a moment. */
  reserve(w, h) {
    const c = this.canvas
    c.width = Math.max(c.width, Math.ceil(w))
    c.height = Math.max(c.height, Math.ceil(h))
  }
  camera(v) {
    // where the eye is, from a point on the ground, a distance in Earth radii and the disc's radius in pixels
    const g = gmst(v.time),
      lon = (v.lon * Math.PI) / 180 + g,
      lat = (v.lat * Math.PI) / 180,
      D = v.dist,
      out = [Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat)]
    let f = out.map(x => -x),
      east = [-Math.sin(lon), Math.cos(lon), 0],
      up = [f[1] * east[2] - f[2] * east[1], f[2] * east[0] - f[0] * east[2], f[0] * east[1] - f[1] * east[0]].map(x => -x)
    if (v.tilt) {
      const c = Math.cos(v.tilt),
        s = Math.sin(v.tilt),
        f2 = f.map((x, i) => x * c + up[i] * s)
      up = up.map((x, i) => x * c - f[i] * s)
      f = f2
    }
    if (v.roll) {
      const c = Math.cos(v.roll),
        s = Math.sin(v.roll),
        e2 = east.map((x, i) => x * c + up[i] * s)
      up = up.map((x, i) => x * c - east[i] * s)
      east = e2
    }
    return { C: out.map(x => x * D), R: [...east, ...up, ...f], F: v.radius * Math.sqrt(D * D - 1), gmst: g }
  }
  project(v, p) {
    const { C, R, F } = this.camera(v),
      d = p.map((x, i) => x - C[i]),
      dot = k => d[0] * R[k] + d[1] * R[k + 1] + d[2] * R[k + 2],
      z = dot(6),
      l = Math.hypot(...d),
      u = d.map(x => x / l),
      t = -(C[0] * u[0] + C[1] * u[1] + C[2] * u[2]),
      b = C[0] ** 2 + C[1] ** 2 + C[2] ** 2 - t * t
    return { x: v.w / 2 + (v.ox || 0) + (dot(0) / z) * F, y: v.h / 2 - (v.oy || 0) - (dot(3) / z) * F, behind: z < 0 || (b < 1 && t > 0 && l > t - Math.sqrt(1 - b)) }
  }
  where(el, v) {
    return placeAt(el, (v.time - this.data.epoch) / 1000)
  }
  draw(target, v) {
    // v is in CSS pixels of the target
    const gl = this.gl
    if (this.lost) return
    const k = v.dpr || 1,
      W = Math.round(v.w * k),
      H = Math.round(v.h * k),
      c = this.canvas
    if (c.width < W || c.height < H) {
      c.width = Math.max(c.width, W)
      c.height = Math.max(c.height, H)
    }
    const cam = this.camera(v),
      L = { ...looks[v.look || 'photo'], ...v.palette },
      sun = v.sun || sunAt(v.time),
      t = (v.time - this.data.epoch) / 1000,
      res = [W, H],
      off = [(v.ox || 0) * k, (v.oy || 0) * k],
      F = cam.F * k,
      id = LOOKS[L.look]
    gl.viewport(0, 0, W, H)
    gl.enable(gl.SCISSOR_TEST)
    gl.scissor(0, 0, W, H)
    gl.disable(gl.DEPTH_TEST)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    if (v.bg) gl.clearColor(...rgb(v.bg), 1)
    else gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT)
    // `clip`: how much of the top stays empty
    if (v.clip) gl.scissor(0, 0, W, Math.max(0, H - Math.round(v.clip * k)))
    const use = ({ p, u }) => {
      gl.useProgram(p)
      gl.uniform3fv(u.uC, cam.C)
      gl.uniformMatrix3fv(u.uR, false, cam.R)
      gl.uniform1f(u.uF, F)
      gl.uniform2fv(u.uRes, res)
      gl.uniform2fv(u.uO, off)
      if (u.uT) gl.uniform1f(u.uT, t)
      if (u.uSun) gl.uniform3fv(u.uSun, sun)
      return u
    }
    const colors = (u, name, list, sizes) =>
      gl.uniform4fv(
        u[name],
        list.flatMap((c, i) => [...rgb(c), sizes[i]]),
      )
    let u = use(this.earth)
    gl.uniform1i(u.tDay, 0)
    gl.uniform1i(u.tAux, 1)
    gl.uniform2f(u.uAt, 0, 0)
    gl.uniform1i(u.uLook, id)
    gl.uniform1f(u.uGmst, cam.gmst)
    gl.uniform1f(u.uLights, v.lights ?? 1)
    gl.uniform1f(u.uCloud, v.clouds ?? 1)
    gl.uniform1f(u.uAir, v.air ?? 1)
    gl.uniform1f(u.uStars, v.stars ?? 0)
    gl.uniform1f(u.uRows, v.rows || (id === 1 ? 104 : 84))
    gl.uniform4f(u.uInk, ...rgb(L.ink), v.inkAlpha ?? 1)
    gl.uniform4f(u.uPaper, ...rgb(L.paper), 1)
    gl.uniform4f(u.uSea, ...rgb(L.sea), 1)
    gl.bindVertexArray(this.vQuad)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    const A = v.colors || L.colors,
      B = v.to?.colors || A,
      sa = v.sizes || L.sizes,
      sb = v.to?.sizes || sa
    if (v.trail) {
      u = use(this.trail)
      const seg = v.trail.seg || 14
      gl.uniform1f(u.uSpan, v.trail.span || 0.5)
      gl.uniform1f(u.uSeg, seg)
      gl.uniform1f(u.uAlpha, v.trail.alpha ?? 0.3)
      colors(u, 'uA', v.trail.colors || A, sa)
      gl.bindVertexArray(v.trail.some ? this.vSome : this.vTrail)
      gl.drawArraysInstanced(gl.LINE_STRIP, 0, seg, Math.floor((this.data.count / (v.trail.some ? 17 : 1)) * (v.trail.part ?? 1)))
    }
    if ((v.cut ?? 1) > 0) {
      u = use(this.dots)
      colors(u, 'uA', A, sa)
      colors(u, 'uB', B, sb)
      gl.uniform1f(u.uWave, v.to?.wave ?? 0)
      gl.uniform1f(u.uDot, (v.dot ?? 1) * k)
      gl.uniform1f(u.uShadow, v.shadow ?? (id ? 0 : 1))
      gl.uniform1f(u.uGlow, v.glow ?? L.glow)
      gl.uniform1f(u.uCut, v.cut ?? 1)
      gl.bindVertexArray(this.vDots)
      gl.drawArrays(gl.POINTS, 0, this.data.count)
    }
    for (const r of v.tracks || []) {
      u = use(this.ribbon)
      const [n, e, i, O, w, M] = r.el
      gl.uniform4f(u.uEl, n, e, i, O)
      gl.uniform2f(u.uEn, w, M)
      gl.uniform1f(u.uSeg, 220)
      gl.uniform1f(u.uWidth, (r.width || 2) * k)
      gl.uniform1f(u.uSpan, r.span || TAU)
      gl.uniform1f(u.uDraw, r.draw ?? 1)
      gl.uniform4f(u.uCol, ...rgb(r.color || '#ffffff'), r.alpha ?? 1)
      gl.bindVertexArray(this.vNone)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 442)
    }
    gl.bindVertexArray(null)
    if (target.width !== W || target.height !== H) {
      target.width = W
      target.height = H
    }
    const x = (target._2d ||= target.getContext('2d'))
    x.globalCompositeOperation = 'copy'
    x.drawImage(c, 0, c.height - H, W, H, 0, 0, W, H)
  }
}
