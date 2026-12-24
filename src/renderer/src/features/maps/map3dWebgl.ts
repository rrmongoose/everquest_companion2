// ============================================================================
// features/maps/map3dWebgl.ts — lightweight zero-dependency WebGL 3D line renderer.
// ============================================================================

import type { MapBounds, MapLines } from '@shared/maps'
import { elevationRgb } from './map3dMath'
import {
  computeFogBounds,
  isPointExplored,
  resolveFogRadius,
  type ExploredNode,
  type FogBounds,
  type FogRadiusSpec
} from './mapCrawl'
import type { LayerMask } from './mapGeometry'

export type Map3DColorMode = 'elevation' | 'pack'

const VERT_SRC = `
attribute vec3 aPos;
attribute vec3 aColor;
uniform mat4 uMvp;
uniform float uZScale;
uniform float uHasBand;
uniform float uBandMin;
uniform float uBandMax;
varying vec4 vColor;

void main() {
  vec3 world = vec3(aPos.x, aPos.y * uZScale, aPos.z);
  gl_Position = uMvp * vec4(world, 1.0);
  float alpha = 0.92;
  if (uHasBand > 0.5) {
    float z = aPos.y;
    if (z < uBandMin || z > uBandMax) {
      alpha = 0.14;
    } else {
      alpha = 1.0;
    }
  }
  vColor = vec4(aColor, alpha);
}
`

const FRAG_SRC = `
precision mediump float;
varying vec4 vColor;
void main() {
  gl_FragColor = vColor;
}
`

export interface WebGl3DContext {
  gl: WebGLRenderingContext
  program: WebGLProgram
  buffer: WebGLBuffer
  aPos: number
  aColor: number
  uMvp: WebGLUniformLocation | null
  uZScale: WebGLUniformLocation | null
  uHasBand: WebGLUniformLocation | null
  uBandMin: WebGLUniformLocation | null
  uBandMax: WebGLUniformLocation | null
  vertexCount: number
  transparent: boolean
}

function compileShader(gl: WebGLRenderingContext, type: number, src: string): WebGLShader | null {
  const s = gl.createShader(type)
  if (!s) return null
  gl.shaderSource(s, src)
  gl.compileShader(s)
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    gl.deleteShader(s)
    return null
  }
  return s
}

/** Initialize the WebGL program & dynamic line buffer on `canvas`. */
export function initWebGl3D(canvas: HTMLCanvasElement, transparent = false): WebGl3DContext | null {
  const gl = canvas.getContext('webgl', {
    antialias: true,
    alpha: true,
    premultipliedAlpha: false,
    preserveDrawingBuffer: transparent
  })
  if (!gl) return null
  const vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC)
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC)
  if (!vs || !fs) return null

  const program = gl.createProgram()
  if (!program) return null
  gl.attachShader(program, vs)
  gl.attachShader(program, fs)
  gl.linkProgram(program)
  gl.deleteShader(vs)
  gl.deleteShader(fs)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program)
    return null
  }

  const buffer = gl.createBuffer()
  if (!buffer) return null

  return {
    gl,
    program,
    buffer,
    aPos: gl.getAttribLocation(program, 'aPos'),
    aColor: gl.getAttribLocation(program, 'aColor'),
    uMvp: gl.getUniformLocation(program, 'uMvp'),
    uZScale: gl.getUniformLocation(program, 'uZScale'),
    uHasBand: gl.getUniformLocation(program, 'uHasBand'),
    uBandMin: gl.getUniformLocation(program, 'uBandMin'),
    uBandMax: gl.getUniformLocation(program, 'uBandMax'),
    vertexCount: 0,
    transparent
  }
}

export interface FogRenderState {
  enabled: boolean
  nodes: readonly ExploredNode[]
  radius: number
}

export interface UploadGeometry3DOpts {
  lines: MapLines
  bounds: MapBounds
  layers: LayerMask
  colorMode: Map3DColorMode
  fog?: FogRenderState
}

const FOG_DIM_RGB: readonly [number, number, number] = [0.15, 0.2, 0.28]

interface FogLookup {
  nodes: readonly ExploredNode[]
  spec: FogRadiusSpec
  box: FogBounds | null
}

function buildFogLookup(fog?: FogRenderState): FogLookup | null {
  if (!fog?.enabled) return null
  const spec = resolveFogRadius(fog.radius)
  return { nodes: fog.nodes, spec, box: computeFogBounds(fog.nodes, spec) }
}

function writeFloorGrid(data: Float32Array, bounds: MapBounds, gridLines: number): number {
  const gx0 = bounds.minX
  const gx1 = bounds.maxX
  const gy0 = bounds.minY
  const gy1 = bounds.maxY
  const gz = bounds.minZ - 2
  const gridHalf = gridLines / 2
  let ptr = 0
  for (let i = 0; i < gridHalf; i++) {
    const t = i / Math.max(1, gridHalf - 1)
    const x = gx0 + (gx1 - gx0) * t
    const y = gy0 + (gy1 - gy0) * t
    data.set([x, gz, gy0, 0.14, 0.19, 0.28, x, gz, gy1, 0.14, 0.19, 0.28], ptr)
    ptr += 12
    data.set([gx0, gz, y, 0.14, 0.19, 0.28, gx1, gz, y, 0.14, 0.19, 0.28], ptr)
    ptr += 12
  }
  return ptr
}

function resolveSegmentColor(
  opts: { colorMode: Map3DColorMode; bounds: MapBounds; palette: Uint8Array },
  z: number,
  pIdx: number
): [number, number, number] {
  if (opts.colorMode === 'elevation') return elevationRgb(z, opts.bounds.minZ, opts.bounds.maxZ)
  const r = opts.palette[pIdx] / 255
  const g = opts.palette[pIdx + 1] / 255
  const b = opts.palette[pIdx + 2] / 255
  // Lift very dark ink (classic black-on-white map packs) so it stays luminous on dark 3D backdrop.
  if (r + g + b < 0.35) return [0.76, 0.84, 0.94]
  return [Math.max(0.2, r), Math.max(0.2, g), Math.max(0.2, b)]
}

/** Build & upload interleaved `[x, z, y, r, g, b]` line vertices + faint ground grid. */
export function uploadMapGeometry3D(
  ctx: WebGl3DContext,
  opts: UploadGeometry3DOpts
): { exploredPct: number } {
  const { lines, bounds, layers, colorMode } = opts
  const { coords, palette, colorIndex, layer, count } = lines
  const colorCfg = { colorMode, bounds, palette }
  const fogLookup = buildFogLookup(opts.fog)

  let visibleSegs = 0
  for (let i = 0; i < count; i++) {
    if (layers[layer[i]]) visibleSegs++
  }

  const gridLines = 18
  const totalVerts = (visibleSegs + gridLines) * 2
  const data = new Float32Array(totalVerts * 6)
  let ptr = writeFloorGrid(data, bounds, gridLines)
  let exploredSegs = 0

  for (let i = 0; i < count; i++) {
    if (!layers[layer[i]]) continue
    const o = i * 6
    const x1 = coords[o]
    const y1 = coords[o + 1]
    const z1 = coords[o + 2]
    const x2 = coords[o + 3]
    const y2 = coords[o + 4]
    const z2 = coords[o + 5]
    const revealed =
      fogLookup === null ||
      isPointExplored(
        { x: (x1 + x2) * 0.5, y: (y1 + y2) * 0.5, z: (z1 + z2) * 0.5 },
        fogLookup.nodes,
        fogLookup.spec,
        fogLookup.box
      )
    if (revealed) exploredSegs++

    const pIdx = colorIndex[i] * 3
    const [r1, g1, b1] = revealed ? resolveSegmentColor(colorCfg, z1, pIdx) : FOG_DIM_RGB
    const [r2, g2, b2] = revealed ? resolveSegmentColor(colorCfg, z2, pIdx) : FOG_DIM_RGB
    data.set([x1, z1, y1, r1, g1, b1, x2, z2, y2, r2, g2, b2], ptr)
    ptr += 12
  }

  const { gl } = ctx
  gl.bindBuffer(gl.ARRAY_BUFFER, ctx.buffer)
  gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW)
  ctx.vertexCount = totalVerts
  const exploredPct =
    visibleSegs > 0 ? Math.min(100, Math.round((exploredSegs / visibleSegs) * 100)) : 0
  return { exploredPct }
}

/** Render the 3D map geometry frame via WebGL. */
export function drawWebGl3D(
  ctx: WebGl3DContext,
  mvp: Float32Array,
  zScale: number,
  zBand: readonly [number, number] | null
): void {
  const { gl } = ctx
  gl.viewport(0, 0, gl.canvas.width, gl.canvas.height)
  if (ctx.transparent) {
    gl.clearColor(0, 0, 0, 0)
  } else {
    gl.clearColor(0.055, 0.075, 0.115, 1)
  }
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
  if (ctx.vertexCount === 0) return

  gl.enable(gl.DEPTH_TEST)
  gl.enable(gl.BLEND)
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA)
  gl.useProgram(ctx.program)

  gl.bindBuffer(gl.ARRAY_BUFFER, ctx.buffer)
  const stride = 6 * 4
  gl.enableVertexAttribArray(ctx.aPos)
  gl.vertexAttribPointer(ctx.aPos, 3, gl.FLOAT, false, stride, 0)
  gl.enableVertexAttribArray(ctx.aColor)
  gl.vertexAttribPointer(ctx.aColor, 3, gl.FLOAT, false, stride, 3 * 4)

  gl.uniformMatrix4fv(ctx.uMvp, false, mvp)
  gl.uniform1f(ctx.uZScale, zScale)
  gl.uniform1f(ctx.uHasBand, zBand ? 1 : 0)
  gl.uniform1f(ctx.uBandMin, zBand ? zBand[0] : -99999)
  gl.uniform1f(ctx.uBandMax, zBand ? zBand[1] : 99999)

  gl.drawArrays(gl.LINES, 0, ctx.vertexCount)
}
