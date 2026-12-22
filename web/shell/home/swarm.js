// The same 16,957 dots in different arrangements: where they are now, or sorted into discs. Every dot flies from one to the next.
import { placeAt } from './globe.js'
const VS = `#version 300 es
precision highp float; layout(location=0) in vec3 a; layout(location=1) in vec3 b; layout(location=2) in vec2 m;
uniform vec2 uRes; uniform float uK,uSpinA,uSpinB,uSize,uTurn; uniform vec4 uCol[6]; uniform float uOnly; out vec4 vc; out float vs;
vec3 spot(vec3 p,float s){ if(s<.5)return vec3(p.xy,1.); float c=cos(uTurn),n=sin(uTurn); vec3 q=vec3(p.x*c-p.y*n,p.x*n+p.y*c,p.z); float t=.42; float y=q.z*cos(t)-q.y*sin(t),d=q.z*sin(t)+q.y*cos(t); return vec3(q.x,-y,smoothstep(-1.1,.7,-d/s)); }
void main(){ float k=clamp(uK*1.75-m.y*.75,0.,1.); k=k*k*k*(k*(k*6.-15.)+10.); vec3 A=spot(a,uSpinA),B=spot(b,uSpinB); vec2 d=B.xy-A.xy; vec2 p=mix(A.xy,B.xy,k)+vec2(-d.y,d.x)*sin(k*3.14159)*(.10+.16*m.y);
  int c=int(m.x+.5); float dep=mix(A.z,B.z,k); vc=vec4(uCol[c].rgb,mix(.16,1.,dep)*(uOnly<-.5||abs(uOnly-m.x)<.5?1.:.12)); vs=uSize*uCol[c].a*mix(.75,1.,dep); gl_Position=vec4(p*2./uRes*vec2(1.,-1.),0.,1.); gl_PointSize=vs+1.5; }`
const FS = `#version 300 es
precision highp float; in vec4 vc; in float vs; out vec4 o; void main(){ float r=length(gl_PointCoord-.5)*(vs+1.5),a=smoothstep(vs*.5+.6,vs*.5-.6,r)*vc.a; o=vec4(vc.rgb*a,a); }`
const TURN = Math.PI * (3 - Math.sqrt(5)),
  rgb = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16) / 255)
export class Swarm {
  constructor(globe) {
    this.globe = globe
    const gl = (this.gl = globe.gl),
      D = (this.data = globe.data),
      n = D.count,
      p = (this.p = gl.createProgram())
    for (const [t, src] of [
      [gl.VERTEX_SHADER, VS],
      [gl.FRAGMENT_SHADER, FS],
    ]) {
      const s = gl.createShader(t)
      gl.shaderSource(s, src)
      gl.compileShader(s)
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s))
      gl.attachShader(p, s)
    }
    gl.linkProgram(p)
    this.u = k => gl.getUniformLocation(p, k)
    const meta = new Float32Array(n * 2)
    for (let i = 0; i < n; i++) {
      meta[i * 2] = D.kind[i]
      meta[i * 2 + 1] = (i * 0.754877) % 1
    }
    this.meta = this.buffer(meta)
    this.sets = {}
    this.vao = gl.createVertexArray()
    this.k = 1
    this.turn = 0
  }
  buffer(data) {
    const gl = this.gl,
      b = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, b)
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW)
    return b
  }
  now(R) {
    const D = this.data,
      out = new Float32Array(D.count * 3),
      t = (Date.now() - D.epoch) / 1000
    for (let i = 0; i < D.count; i++) {
      const [m, e, inc, O] = D.el.subarray(i * 4, i * 4 + 4),
        [w, M] = D.en.subarray(i * 4, i * 4 + 2),
        p = placeAt([m, e, inc, O, w, M], t)
      const r = Math.hypot(...p),
        s = r > 2.2 ? (2.2 + Math.log(r / 2.2) * 0.35) / r : 1
      out.set(
        p.map(v => v * s * R),
        i * 3,
      )
    }
    return { data: out, spin: R, labels: [] }
  }
  discs(groups, W, H, pad = 14, low = 96) {
    // groups: [name, test]; each one is a sunflower whose area is its count
    const D = this.data,
      bins = groups.map(() => [])
    for (let i = 0; i < D.count; i++) {
      const g = groups.findIndex(g => g[1](i))
      if (g >= 0) bins[g].push(i)
    }
    const wide = c => bins.reduce((s, b) => s + Math.max(c * Math.sqrt(b.length) * 2, low) + pad, -pad)
    let a = 0.2,
      z = 4
    for (let k = 0; k < 40; k++) {
      const c = (a + z) / 2
      if (wide(c) > W || c * Math.sqrt(Math.max(...bins.map(b => b.length))) * 2 > H - 56) z = c
      else a = c
    }
    const c = a,
      out = new Float32Array(D.count * 3).fill(-9999),
      labels = []
    let x = -wide(c) / 2
    const top = Math.max(...bins.map(b => c * Math.sqrt(b.length))),
      cy = -H / 2 + top + Math.max(6, (H - top * 2 - 56) * 0.42)
    bins.forEach((b, g) => {
      const r = c * Math.sqrt(b.length),
        slot = Math.max(r * 2, low),
        cx = x + slot / 2
      b.forEach((i, k) => {
        const q = c * Math.sqrt(k + 0.5),
          t = k * TURN
        out[i * 3] = cx + q * Math.cos(t)
        out[i * 3 + 1] = cy + q * Math.sin(t)
        out[i * 3 + 2] = 0
      })
      labels.push({ name: groups[g][0], count: b.length, x: cx + W / 2, y: cy + top + 14 + H / 2 })
      x += slot + pad
    })
    return { data: out, spin: 0, labels, c }
  }
  /** The same discs in as many rows as make them largest. For a chart that is taller than it is wide. */
  rows(groups, W, H, { pad = 8, low = 64, foot = 40 } = {}) {
    const D = this.data,
      bins = groups.map(() => [])
    for (let i = 0; i < D.count; i++) {
      const g = groups.findIndex(g => g[1](i))
      if (g >= 0) bins[g].push(i)
    }
    const r = bins.map(b => Math.sqrt(b.length)),
      n = r.length
    let best = { c: 0 }
    for (let cuts = 0; cuts < 1 << (n - 1); cuts++) {
      const lines = [[0]]
      for (let i = 1; i < n; i++) (cuts >> (i - 1)) & 1 ? lines.push([i]) : lines.at(-1).push(i)
      if (lines.length > 4) continue
      let a = 0,
        z = 4
      for (let k = 0; k < 22; k++) {
        const c = (a + z) / 2,
          wide = Math.max(...lines.map(l => l.reduce((s, i) => s + Math.max(c * r[i] * 2, low) + pad, -pad))),
          tall = lines.reduce((s, l) => s + Math.max(...l.map(i => c * r[i] * 2)) + foot, 0)
        wide > W || tall > H ? (z = c) : (a = c)
      }
      if (a > best.c) best = { c: a, lines }
    }
    const { c, lines } = best,
      out = new Float32Array(D.count * 3).fill(-9999),
      labels = [],
      high = lines.map(l => Math.max(...l.map(i => c * r[i]))),
      spare = (H - high.reduce((s, h) => s + h * 2 + foot, 0)) / (lines.length + 1)
    let y = -H / 2 + spare * 0.7
    lines.forEach((l, row) => {
      const slots = l.map(i => Math.max(c * r[i] * 2, low)),
        air = Math.min(26, (W - slots.reduce((a, b) => a + b, 0)) / l.length)
      let x = -(slots.reduce((a, b) => a + b, 0) + air * (l.length - 1)) / 2
      l.forEach((g, n) => {
        const cx = x + slots[n] / 2,
          cy = y + high[row]
        bins[g].forEach((i, k) => {
          const q = c * Math.sqrt(k + 0.5),
            t = k * TURN
          out[i * 3] = cx + q * Math.cos(t)
          out[i * 3 + 1] = cy + q * Math.sin(t)
          out[i * 3 + 2] = 0
        })
        labels.push({ name: groups[g][0], count: bins[g].length, x: cx + W / 2, y: cy + high[row] + 5 + H / 2 })
        x += slots[n] + air
      })
      y += high[row] * 2 + foot + spare
    })
    return { data: out, spin: 0, labels, c }
  }
  add(id, set) {
    if (this.sets[id]) this.gl.deleteBuffer(this.sets[id].buf)
    this.sets[id] = { ...set, buf: this.buffer(set.data) }
    this.from ??= id
    this.to ??= id
  }
  go(id) {
    if (id === this.to) return false
    this.from = this.to
    this.to = id
    this.k = 0
    return true
  }
  draw(target, { w, h, dpr, colors, sizes, size, only = -1 }) {
    // in discs a dot is as large as its spacing allows
    const dot = s => (s.c ? Math.min(size, s.c * 1.26) : size)
    const gl = this.gl,
      c = this.globe.canvas,
      W = Math.round(w * dpr),
      H = Math.round(h * dpr),
      A = this.sets[this.from],
      B = this.sets[this.to]
    if (!A || !B || this.globe.lost) return
    if (c.width < W || c.height < H) {
      c.width = Math.max(c.width, W)
      c.height = Math.max(c.height, H)
    }
    gl.viewport(0, 0, W, H)
    gl.enable(gl.SCISSOR_TEST)
    gl.scissor(0, 0, W, H)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.useProgram(this.p)
    gl.bindVertexArray(this.vao)
    ;[
      [A.buf, 3],
      [B.buf, 3],
      [this.meta, 2],
    ].forEach(([b, s], i) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, b)
      gl.enableVertexAttribArray(i)
      gl.vertexAttribPointer(i, s, gl.FLOAT, false, 0, 0)
    })
    gl.uniform2f(this.u('uRes'), w, h)
    gl.uniform1f(this.u('uK'), this.k)
    gl.uniform1f(this.u('uSpinA'), A.spin)
    gl.uniform1f(this.u('uSpinB'), B.spin)
    gl.uniform1f(this.u('uTurn'), this.turn)
    gl.uniform1f(this.u('uSize'), (dot(A) + (dot(B) - dot(A)) * this.k) * dpr)
    gl.uniform1f(this.u('uOnly'), only)
    gl.uniform4fv(
      this.u('uCol'),
      colors.flatMap((x, i) => [...rgb(x), sizes[i]]),
    )
    gl.drawArrays(gl.POINTS, 0, this.data.count)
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
/** Names that fit under a small disc. */
export const SHORT = { '科研、遥感和其他': '科研遥感', 其他宽带星座: '其他宽带', 地球静止轨道: '静止轨道', 空间站和飞船: '空间站' }
export const SORTS = D => ({
  owner: [
    ['星链', i => D.kind[i] === 0],
    ['科研、遥感和其他', i => D.kind[i] === 4],
    ['其他宽带星座', i => D.kind[i] === 1],
    ['地球静止轨道', i => D.kind[i] === 3],
    ['导航', i => D.kind[i] === 2 || (D.kind[i] === 5 && false)],
    ['空间站和飞船', i => D.kind[i] === 5],
  ],
  height: [
    ['300 公里以下', i => D.alt[i] < 300],
    ['300 到 450', i => D.alt[i] < 450],
    ['450 到 600', i => D.alt[i] < 600],
    ['600 到 2,000', i => D.alt[i] < 2000],
    ['2,000 到 30,000', i => D.alt[i] < 30000],
    ['36,000 上下', () => true],
  ],
  year: [['2018 及以前', i => D.year[i] <= 68], ...Array.from({ length: 8 }, (_, k) => [String(2019 + k), i => D.year[i] === 69 + k])],
})
