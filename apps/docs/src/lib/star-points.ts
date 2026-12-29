import type { Sky, Vector } from "@/lib/sky"

export interface View {
  look: Vector
  right: Vector
  up: Vector
  scale: number
  fov: number
}

const starColors = [
  [169, 196, 255],
  [213, 225, 255],
  [251, 248, 255],
  [255, 241, 216],
  [255, 217, 166],
  [255, 184, 122],
]

const vertexShader = `#version 300 es
layout(location = 0) in vec3 position;
layout(location = 1) in float radius;
layout(location = 2) in vec4 color;
uniform mat3 axes;
uniform vec2 size;
uniform float scale, zoom, ratio;
out vec4 tint;
out float dustSize;

void main() {
  vec3 at = position * axes;
  bool isDust = radius == 0.0;
  dustSize = isDust ? 1.4 * ratio : 0.0;
  tint = color;
  gl_PointSize = isDust ? dustSize + 1.0 : radius * zoom * 2.0 * ratio;
  gl_Position = at.z < -0.35
    ? vec4(2.0, 2.0, 0.0, 1.0)
    : vec4(at.xy * scale * 2.0 / (1.0 + at.z) / size, 0.0, 1.0);
}`

const fragmentShader = `#version 300 es
precision highp float;
in vec4 tint;
in float dustSize;
out vec4 color;

float ramp(float from, float to, float x) {
  return clamp((x - from) / (to - from), 0.0, 1.0);
}

void main() {
  vec2 offset = gl_PointCoord - 0.5;
  vec3 rgb = tint.rgb;
  float alpha = tint.a;
  if (dustSize > 0.0) {
    vec2 covered = clamp(dustSize * 0.5 + 0.5 - abs(offset) * (dustSize + 1.0), 0.0, 1.0);
    alpha *= covered.x * covered.y;
  } else {
    float r = length(offset) * 2.0;
    rgb = mix(vec3(1.0), rgb, ramp(0.1, 0.17, r));
    alpha *= 1.0 - 0.733 * ramp(0.17, 0.3, r) - 0.204 * ramp(0.3, 0.6, r) - 0.063 * ramp(0.6, 1.0, r);
  }
  color = vec4(rgb, 1.0) * alpha;
}`

export function createStarPoints(
  canvas: HTMLCanvasElement,
  { stars, dust }: Sky,
) {
  const context = canvas.getContext("webgl2", {
    antialias: false,
    depth: false,
  })
  if (!context) return
  const gl = context
  const points = [
    ...dust.flatMap((positions, i) =>
      positions.map((position) => [
        ...position,
        0,
        ...(i > 2 ? [169, 180, 240] : [122, 134, 204]).map((c) => c / 255),
        0.235 + i * 0.075,
      ]),
    ),
    ...stars.map(({ position, magnitude, color }) => [
      ...position,
      Math.max(2.2, (6.6 - magnitude) * 3.1),
      ...starColors[color].map((c) => c / 255),
      Math.min(1, 0.32 + (6.2 - magnitude) * 0.2),
    ]),
  ]
  const data = new Float32Array(points.flat())
  let uniforms = setUp(gl, data)

  function restore() {
    uniforms = setUp(gl, data)
  }

  function draw(view: View, ratio: number) {
    const { clientWidth, clientHeight } = canvas
    const width = Math.round(clientWidth * ratio)
    const height = Math.round(clientHeight * ratio)
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width
      canvas.height = height
    }
    gl.viewport(0, 0, width, height)
    const { axes, size, scale, zoom } = uniforms
    const { right, up, look, fov } = view
    gl.uniformMatrix3fv(axes, false, [...right, ...up, ...look])
    gl.uniform2f(size, clientWidth, clientHeight)
    gl.uniform1f(scale, view.scale)
    gl.uniform1f(zoom, Math.min(1.5, 0.75 + 18 / fov))
    gl.uniform1f(uniforms.ratio, ratio)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.drawArrays(gl.POINTS, 0, points.length)
  }

  return { draw, restore }
}

function setUp(gl: WebGL2RenderingContext, data: Float32Array<ArrayBuffer>) {
  const program = gl.createProgram()
  attachShader(gl, program, gl.VERTEX_SHADER, vertexShader)
  attachShader(gl, program, gl.FRAGMENT_SHADER, fragmentShader)
  gl.linkProgram(program)
  gl.useProgram(program)
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW)
  let offset = 0
  for (const [location, size] of [3, 1, 4].entries()) {
    gl.enableVertexAttribArray(location)
    gl.vertexAttribPointer(location, size, gl.FLOAT, false, 32, offset * 4)
    offset += size
  }
  gl.enable(gl.BLEND)
  gl.blendFunc(gl.ONE, gl.ONE)
  return {
    axes: gl.getUniformLocation(program, "axes"),
    size: gl.getUniformLocation(program, "size"),
    scale: gl.getUniformLocation(program, "scale"),
    zoom: gl.getUniformLocation(program, "zoom"),
    ratio: gl.getUniformLocation(program, "ratio"),
  }
}

function attachShader(
  gl: WebGL2RenderingContext,
  program: WebGLProgram,
  type: number,
  source: string,
) {
  const shader = gl.createShader(type)!
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  gl.attachShader(program, shader)
}
