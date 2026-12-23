/** Paper that bends: one mesh, drawn for each sheet that is in the air. */
export type Flying = {
  picture: HTMLCanvasElement
  /** 0 lies on the stack, 1 is turned over to the left. */
  turn: number
  /** Sheets higher in the stack are nearer. */
  depth: number
  /** Pulled out by hand: moved by x and y pixels, turned by an angle, bent, and made smaller. */
  pull?: { x: number; y: number; angle: number; bend: number; scale: number; light: number }
}
export type Frame = { left: number; top: number; width: number; height: number }

const columns = 48, rows = 10
const vertex = `
attribute vec2 at;
uniform vec4 frame; uniform vec2 view; uniform mediump float flat_; uniform float turn, bend, angle, scale, slant; uniform vec2 move;
varying vec2 uv; varying vec3 normal; varying float lift;
const float PI = 3.14159265, K = .92;
void main() {
  float s = at.x, z = 0., x = s, phi = 0.;
  if (turn > 0.) {
    float a = 1. - turn * (1. + K) + slant * (.5 - at.y) * sin(PI * turn);
    float r = K / PI, w = clamp(s - a, 0., K), o = clamp(-a, 0., K);
    phi = w / r;
    x = min(s, a) + r * sin(phi) - max(0., s - a - K) - (min(0., a) + r * sin(o / r) - max(0., -a - K));
    z = r * (1. - cos(phi)) - r * (1. - cos(o / r));
  } else if (bend != 0.) {
    float wave = PI * (s * 1.15 + at.y * .35);
    z = bend * sin(wave);
    phi = atan(bend * PI * 1.15 * cos(wave)) * 1.6;
  }
  uv = at; normal = vec3(-sin(phi), 0., cos(phi)); lift = max(z, 0.);
  vec2 p = vec2(x, at.y) * frame.zw;
  vec2 pivot = vec2(0., frame.w);
  float c = cos(angle), n = sin(angle);
  p -= pivot; p = mat2(c, n, -n, c) * p * scale + pivot + move;
  float high = z * frame.z * scale;
  if (flat_ > 0.) { p += vec2(.10, .16) * high + vec2(1., 3.); high = 0.; }
  vec2 middle = frame.zw * .5;
  p = (p - middle) * (1. / (1. - high / (frame.z * 3.4))) + middle + frame.xy;
  gl_Position = vec4(p.x / view.x * 2. - 1., 1. - p.y / view.y * 2., -high * .0001, 1.);
}`
const fragment = `
precision mediump float;
uniform sampler2D picture; uniform float flat_, fade, light;
varying vec2 uv; varying vec3 normal; varying float lift;
void main() {
  if (flat_ > 0.) {
    vec2 soft = vec2(.02 + lift * .5);
    vec2 edge = smoothstep(vec2(0.), soft, uv) * smoothstep(vec2(0.), soft, 1. - uv);
    gl_FragColor = vec4(0., 0., 0., 1.) * edge.x * edge.y * .22 * fade * (1. - lift * .8);
    return;
  }
  vec3 n = normalize(normal);
  vec3 color;
  if (n.z >= 0.) {
    color = texture2D(picture, uv).rgb;
    color *= .80 + .20 * n.z;
    float shine = uv.x * .8 + uv.y * .5 - light;
    color += .16 * exp(-shine * shine * 26.) * step(.0001, light) * (1. - color * .6);
    color *= 1. - .07 * exp(-(shine - .28) * (shine - .28) * 40.) * step(.0001, light);
  } else {
    color = vec3(.955, .95, .94) * (.72 + .24 * -n.z);
  }
  gl_FragColor = vec4(color, 1.) * fade;
}`

export function createCurl(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: true, depth: true })
  if (!gl) return
  const program = gl.createProgram()!
  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
    const shader = gl.createShader(type)!
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    gl.attachShader(program, shader)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return
  gl.useProgram(program)
  const points: number[] = [], faces: number[] = []
  for (let row = 0; row <= rows; row++) for (let column = 0; column <= columns; column++) {
    points.push(column / columns, row / rows)
    if (row === rows || column === columns) continue
    const first = row * (columns + 1) + column, below = first + columns + 1
    faces.push(first, first + 1, below, below, first + 1, below + 1)
  }
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(points), gl.STATIC_DRAW)
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(faces), gl.STATIC_DRAW)
  const at = gl.getAttribLocation(program, 'at')
  gl.enableVertexAttribArray(at)
  gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0)
  gl.enable(gl.BLEND)
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
  gl.depthFunc(gl.LEQUAL)
  const places = new Map<string, WebGLUniformLocation | null>()
  const put = (name: string, ...values: number[]) => {
    if (!places.has(name)) places.set(name, gl.getUniformLocation(program, name))
    const place = places.get(name)!
    if (values.length === 1) gl.uniform1f(place, values[0])
    else if (values.length === 2) gl.uniform2f(place, values[0], values[1])
    else gl.uniform4f(place, values[0], values[1], values[2], values[3])
  }
  const textures = new Map<HTMLCanvasElement, WebGLTexture>()
  const bind = (picture: HTMLCanvasElement) => {
    const known = textures.get(picture)
    if (known) { gl.bindTexture(gl.TEXTURE_2D, known); return }
    const texture = gl.createTexture()!
    textures.set(picture, texture)
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, picture)
    for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, side, gl.CLAMP_TO_EDGE)
    for (const size of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, size, gl.LINEAR)
  }
  return {
    /** Draw these sheets, with the stack at `frame` inside a view of this size. */
    draw(sheets: Flying[], frame: Frame, view: { width: number; height: number }, ratio: number) {
      const width = Math.round(view.width * ratio), height = Math.round(view.height * ratio)
      if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height }
      gl.viewport(0, 0, width, height)
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
      for (const [picture, texture] of textures) if (!sheets.some(sheet => sheet.picture === picture)) { gl.deleteTexture(texture); textures.delete(picture) }
      put('frame', frame.left, frame.top, frame.width, frame.height)
      put('view', view.width, view.height)
      put('slant', .16)
      for (const { picture, turn, pull } of [...sheets].sort((a, b) => a.depth - b.depth)) {
        bind(picture)
        put('turn', turn)
        put('fade', pull ? 1 : 1 - Math.min(1, Math.max(0, (turn - .7) / .24)))
        put('bend', pull?.bend ?? 0)
        put('angle', pull?.angle ?? 0)
        put('scale', pull?.scale ?? 1)
        put('light', pull?.light ?? 0)
        put('move', pull?.x ?? 0, pull?.y ?? 0)
        for (const shadow of [1, 0]) {
          put('flat_', shadow)
          // A shadow lies on what is under it, and one sheet folded over itself hides its own far side.
          if (shadow) gl.disable(gl.DEPTH_TEST)
          else { gl.enable(gl.DEPTH_TEST); gl.clear(gl.DEPTH_BUFFER_BIT) }
          gl.drawElements(gl.TRIANGLES, faces.length, gl.UNSIGNED_SHORT, 0)
        }
      }
    },
    close: () => gl.getExtension('WEBGL_lose_context')?.loseContext(),
  }
}
