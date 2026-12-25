import type { CustomLayerInterface, CustomRenderMethodInput, Map as MapLibreMap } from 'maplibre-gl';
import { flatPoint } from '../geo/flat.ts';
import { adams, untilt } from '../geo/ocean.ts';
import type { Projection } from '../geo/plane.ts';
import { toVec, type Vec3 } from '../geo/sphere.ts';

/**
 * Mountains and the sea floor, laid over the plain colours of land and sea as light and shade. One picture in
 * longitude and latitude serves all three maps: each has a mesh that knows which point of the Earth it shows.
 * MapLibre's own image sources end at the Mercator limit and would leave the poles bare.
 */
const VERTEX = `#version 300 es
in vec3 a_position;
in vec3 a_earth;
uniform mat4 u_matrix;
uniform vec4 u_clipping_plane;
uniform float u_shift;
out vec3 v_earth;
out float v_facing;
void main() {
  vec4 position = vec4(a_position.x + u_shift, a_position.yz, 1.0);
  v_earth = a_earth;
  v_facing = dot(position, u_clipping_plane);
  vec4 p = u_matrix * position;
  gl_Position = vec4(p.xy, 0.0, p.w);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
in vec3 v_earth;
in float v_facing;
uniform sampler2D u_relief;
uniform bool u_globe;
uniform float u_strength;
out vec4 fragColor;
const float PI = 3.141592653589793;
void main() {
  if (u_globe && v_facing < 0.0) discard;
  vec3 e = normalize(v_earth);
  vec2 at = vec2(atan(e.x, e.z) / (2.0 * PI) + 0.5, 0.5 - asin(clamp(e.y, -1.0, 1.0)) / PI);
  // Longitude jumps by a whole turn at the antimeridian, which must not count as a steep change.
  vec2 dx = dFdx(at);
  vec2 dy = dFdy(at);
  dx.x -= round(dx.x);
  dy.x -= round(dy.x);
  float height = textureGrad(u_relief, at, dx, dy).r - 128.0 / 255.0;
  float alpha = u_strength * (height > 0.0 ? height * 0.62 : -height * 0.9);
  fragColor = vec4(height > 0.0 ? vec3(0.66, 0.85, 0.86) * alpha : vec3(0.01, 0.07, 0.09) * alpha, alpha);
}`;

const FLOATS = 6;
const [COLUMNS, ROWS] = [180, 90];
const WORLD_COPIES = [-2, -1, 0, 1, 2];
const UNIFORMS = ['u_matrix', 'u_clipping_plane', 'u_shift', 'u_globe', 'u_strength'] as const;

/** The picture has no detail to offer close up, where its blurred patches would only disturb. */
const strengthAt = (zoom: number) => Math.max(0.4, Math.min(1, 1 - (zoom - 3) * 0.25));

const RAD = Math.PI / 180;

/** Where a point of the grid is drawn, and which point of the Earth it shows. */
const PLACE: Record<Projection, (lon: number, lat: number) => [Vec3, Vec3]> = {
  globe: (lon, lat) => [toVec([lon, lat]), toVec([lon, lat])],
  flat: (lon, lat) => [[...flatPoint([lon, lat]), 0], toVec([lon, lat])],
  // The grid lies on the tilted globe, whose edge is the edge of this map.
  ocean: (lon, lat) => [[...adams(lon * RAD, lat * RAD), 0], untilt(toVec([lon, lat]))],
};

function buildMesh(projection: Projection): Float32Array {
  const vertices = new Float32Array((COLUMNS + 1) * (ROWS + 1) * FLOATS);
  for (let row = 0, i = 0; row <= ROWS; row++) {
    for (let column = 0; column <= COLUMNS; column++, i += FLOATS) {
      vertices.set(PLACE[projection]((column / COLUMNS) * 360 - 180, 90 - (row / ROWS) * 180).flat(), i);
    }
  }
  return vertices;
}

function buildIndices(): Uint16Array {
  const indices: number[] = [];
  for (let row = 0; row < ROWS; row++) {
    for (let column = 0; column < COLUMNS; column++) {
      const a = row * (COLUMNS + 1) + column;
      const b = a + COLUMNS + 1;
      indices.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  return new Uint16Array(indices);
}

interface Gpu {
  program: WebGLProgram;
  texture: WebGLTexture;
  vaos: Partial<Record<Projection, WebGLVertexArrayObject>>;
  buffers: WebGLBuffer[];
  uniforms: Record<(typeof UNIFORMS)[number], WebGLUniformLocation | null>;
}

export class Relief {
  projection: Projection = 'globe';
  on = false;

  /** `picture` has middle grey where the land or the sea floor has its usual height, and is lighter above that. */
  layer(id: string, picture: ImageBitmap): CustomLayerInterface {
    let gpu: Gpu | undefined;
    let map: MapLibreMap | undefined;
    return {
      id,
      type: 'custom',
      renderingMode: '2d',
      onAdd: (owner, gl) => {
        map = owner;
        gpu = upload(gl as WebGL2RenderingContext, picture);
      },
      onRemove: (_, context) => {
        if (!gpu) return;
        const gl = context as WebGL2RenderingContext;
        gl.deleteProgram(gpu.program);
        gl.deleteTexture(gpu.texture);
        for (const vao of Object.values(gpu.vaos)) gl.deleteVertexArray(vao);
        for (const buffer of gpu.buffers) gl.deleteBuffer(buffer);
      },
      render: (gl, args) => {
        // MapLibre can be a frame behind when the projection changes.
        const isGlobe = args.shaderData.variantName === 'globe';
        if (this.on && gpu && map && isGlobe === (this.projection === 'globe')) this.draw(gl as WebGL2RenderingContext, gpu, map, args);
      },
    };
  }

  private draw(gl: WebGL2RenderingContext, gpu: Gpu, map: MapLibreMap, args: CustomRenderMethodInput): void {
    const { mainMatrix, clippingPlane } = args.defaultProjectionData;
    gl.useProgram(gpu.program);
    gl.bindVertexArray((gpu.vaos[this.projection] ??= uploadMesh(gl, gpu, this.projection)));
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, gpu.texture);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.STENCIL_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.uniformMatrix4fv(gpu.uniforms.u_matrix, false, new Float32Array(mainMatrix));
    gl.uniform4f(gpu.uniforms.u_clipping_plane, ...(clippingPlane as [number, number, number, number]));
    gl.uniform1i(gpu.uniforms.u_globe, this.projection === 'globe' ? 1 : 0);
    gl.uniform1f(gpu.uniforms.u_strength, strengthAt(map.getZoom()));
    for (const shift of map.getRenderWorldCopies() && this.projection === 'flat' ? WORLD_COPIES : [0]) {
      gl.uniform1f(gpu.uniforms.u_shift, shift);
      gl.drawElements(gl.TRIANGLES, COLUMNS * ROWS * 6, gl.UNSIGNED_SHORT, 0);
    }
    gl.bindVertexArray(null);
  }
}

function upload(gl: WebGL2RenderingContext, picture: ImageBitmap): Gpu {
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) {
    throw new Error(`Relief shader failed: ${gl.getProgramInfoLog(program)}`);
  }
  const texture = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  // MapLibre leaves these as its last upload needed them.
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, picture);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const uniforms = Object.fromEntries(UNIFORMS.map((u) => [u, gl.getUniformLocation(program, u)])) as Gpu['uniforms'];
  return { program, texture, vaos: {}, buffers: [], uniforms };
}

function uploadMesh(gl: WebGL2RenderingContext, gpu: Gpu, projection: Projection): WebGLVertexArrayObject {
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const [vertices, indices] = [gl.createBuffer(), gl.createBuffer()];
  gl.bindBuffer(gl.ARRAY_BUFFER, vertices);
  gl.bufferData(gl.ARRAY_BUFFER, buildMesh(projection), gl.STATIC_DRAW);
  for (const [name, offset] of [['a_position', 0], ['a_earth', 3]] as const) {
    const location = gl.getAttribLocation(gpu.program, name);
    gl.enableVertexAttribArray(location);
    gl.vertexAttribPointer(location, 3, gl.FLOAT, false, FLOATS * 4, offset * 4);
  }
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, buildIndices(), gl.STATIC_DRAW);
  gpu.buffers.push(vertices, indices);
  return vao;
}
