/** Paper that bends: one mesh, drawn for each sheet that is in the air. */
export type Flying = {
  picture: HTMLCanvasElement
  /** 0 lies on the stack, 1 has gone over the left edge and behind. */
  turn: number
  /** Sheets higher in the stack are nearer. */
  depth: number
  /** The label that sticks out of its right side: how far, in pixels, and where along the side. */
  tab?: { picture: HTMLCanvasElement; out: number; width: number; top: number; height: number }
  /** Held in the hand: its middle moved by x and y pixels, turned by an angle, bent, and made smaller. */
  pull?: { x: number; y: number; angle: number; bend: number; scale: number; light: number; shine: number; rise: number }
}
export type Frame = { left: number; top: number; width: number; height: number }

const columns = 96, rows = 24
const vertex = `
attribute vec2 at;
uniform highp vec4 area; uniform vec4 frame; uniform vec2 view; uniform mediump float flat_; uniform float turn, bend, angle, scale, rise; uniform vec2 move;
varying vec2 uv, on; varying float slope, lift, sunk;
const float PI = 3.14159265, R = .085, FAR = 7.;
void main() {
  vec2 p = area.xy + at * area.zw;
  float s = p.x, z = 0., x = s, phi = 0., down = 0.;
  if (turn > 0.) {
    // The fold runs from the right edge to the left one. Then the standing sheet slides down behind the stack.
    float q = 1. - 2. * turn, late = max(0., -q), side = 2. * p.y - 1.;
    float a = q > 0. ? q : -.075 * min(1., late * 4.) - .015 * late * late;
    a += (.065 * (p.y - .5) + .0925 * side * side - .04) * sin(PI * clamp(turn * 1.15, 0., 1.));
    // It stands up straight at first and leans over as it goes.
    float LEAN = mix(1.45, 1.65, smoothstep(.08, .5, turn));
    float t = max(0., s - a), over = max(0., t - R * LEAN);
    phi = min(t / R, LEAN);
    x = min(s, a) + R * sin(phi) + over * cos(LEAN);
    z = R * (1. - cos(phi)) + over * sin(LEAN);
    down = late * 1.02;
    z -= down;
    x -= down * cos(LEAN) * .45;
  } else if (bend != 0.) {
    float wave = PI * (s * 1.5 + p.y * .7);
    z = bend * (.5 + .5 * sin(wave));
    phi = atan(bend * PI * .75 * cos(wave)) * 1.5;
  }
  uv = at; on = p; slope = cos(phi); lift = max(z, 0.); sunk = down > 0. ? z : 1.;
  vec2 o = (vec2(x, p.y) - .5) * frame.zw;
  float c = cos(angle), n = sin(angle), high = z * frame.z * scale;
  o = mat2(c, n, -n, c) * o * scale;
  if (flat_ > 0.) { lift += rise * .5; o += vec2(.20, .17) * max(high, 0.) + vec2(1. + rise * 60., 3. + rise * 90.) * scale; high = 0.; }
  o = o / (1. - high / (frame.z * FAR)) + move + frame.zw * .5 + frame.xy;
  gl_Position = vec4(o.x / view.x * 2. - 1., 1. - o.y / view.y * 2., -high * .0001, 1.);
}`
const fragment = `
precision mediump float;
uniform highp vec4 area;
uniform sampler2D picture; uniform float flat_, light, shine, dim; uniform vec2 dot;
varying vec2 uv, on; varying float slope, lift, sunk;
void main() {
  if (sunk < 0.) discard;
  if (flat_ > 0.) {
    vec2 soft = min(vec2(.5), (.025 + lift * .4) / area.zw);
    vec2 edge = smoothstep(vec2(0.), soft, uv) * smoothstep(vec2(0.), soft, 1. - uv);
    gl_FragColor = vec4(0., 0., 0., edge.x * edge.y * .20 * dim * (1. - lift * .55));
    return;
  }
  vec3 color;
  if (gl_FrontFacing) {
    color = texture2D(picture, uv).rgb * (.80 + .20 * max(slope, 0.));
    // Light runs across a sheet in the hand, with a shade on each side of it.
    float d = on.x * .8 + on.y * .45 - light;
    color *= 1. - shine * (.048 * exp(-(d - .24) * (d - .24) * 60.) + .042 * exp(-(d + .24) * (d + .24) * 45.) + .012);
    color += shine * .035 * exp(-d * d * 60.) * (1. - color * .5);
    // White paper on white paper still has an edge.
    vec2 rim = min(uv, 1. - uv) / dot;
    color *= 1. - .13 * (1. - smoothstep(.4, 1., min(rim.x, rim.y)));
  } else {
    color = vec3(.686, .678, .663) + .16 * smoothstep(.988, 1., uv.x);
  }
  gl_FragColor = vec4(color, 1.);
}`

export function createCurl(canvas: HTMLCanvasElement) {
  const wanted = { alpha: true, premultipliedAlpha: true, antialias: true, depth: true }
  const newer = canvas.getContext('webgl2', wanted) as WebGL2RenderingContext | null, gl: WebGLRenderingContext | null = newer ?? canvas.getContext('webgl', wanted) as WebGLRenderingContext | null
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
    faces.push(first, below, first + 1, below, below + 1, first + 1)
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
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    // Pictures are finer than the screen. Smaller copies keep the words clean as a sheet shrinks.
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, newer ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR)
    if (newer) gl.generateMipmap(gl.TEXTURE_2D)
  }
  return {
    /** Draw these sheets, with the stack at `frame` inside a view of this size. */
    draw(sheets: Flying[], frame: Frame, view: { width: number; height: number }, ratio: number) {
      const width = Math.round(view.width * ratio), height = Math.round(view.height * ratio)
      if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height }
      gl.viewport(0, 0, width, height)
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
      for (const [picture, texture] of textures) if (!sheets.some(sheet => sheet.picture === picture || sheet.tab?.picture === picture)) { gl.deleteTexture(texture); textures.delete(picture) }
      put('frame', frame.left, frame.top, frame.width, frame.height)
      put('view', view.width, view.height)
      for (const { picture, turn, pull, tab } of [...sheets].sort((a, b) => a.depth - b.depth)) {
        put('turn', turn)
        put('bend', pull?.bend ?? 0)
        put('angle', pull?.angle ?? 0)
        put('scale', pull?.scale ?? 1)
        put('light', pull?.light ?? 0)
        put('shine', pull?.shine ?? 0)
        put('rise', pull?.rise ?? 0)
        put('dim', turn > .5 ? Math.max(0, 2.4 - turn * 2.8) : 1)
        put('move', pull?.x ?? 0, pull?.y ?? 0)
        for (const shadow of [1, 0]) {
          put('flat_', shadow)
          // A shadow lies on what is under it, and one sheet folded over itself hides its own far side.
          if (shadow) gl.disable(gl.DEPTH_TEST)
          else { gl.enable(gl.DEPTH_TEST); gl.clear(gl.DEPTH_BUFFER_BIT) }
          if (tab && tab.out > .5) {
            bind(tab.picture)
            put('dot', .8 / tab.width, .8 / tab.height)
            put('area', 1 - (tab.width - tab.out) / frame.width, tab.top / frame.height, tab.width / frame.width, tab.height / frame.height)
            gl.drawElements(gl.TRIANGLES, faces.length, gl.UNSIGNED_SHORT, 0)
          }
          bind(picture)
          put('dot', .8 / frame.width / (pull?.scale ?? 1), .8 / frame.height / (pull?.scale ?? 1))
          put('area', 0, 0, 1, 1)
          gl.drawElements(gl.TRIANGLES, faces.length, gl.UNSIGNED_SHORT, 0)
        }
      }
    },
    close: () => gl.getExtension('WEBGL_lose_context')?.loseContext(),
  }
}
