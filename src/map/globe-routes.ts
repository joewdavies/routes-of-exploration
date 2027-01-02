import type { Position } from 'geojson';
import type { CustomLayerInterface, CustomRenderMethodInput, Map as MapLibreMap } from 'maplibre-gl';
import { MERCATOR_LIMIT, type Certainty, type Routes } from '../data/types.ts';
import { buildRibbon, FLOATS_PER_VERTEX, type Ribbon } from '../geo/ribbon.ts';
import type { GlobeView } from '../geo/pick.ts';
import { withoutRetraced } from '../geo/retrace.ts';
import { eraOf } from '../data/eras.ts';
import { CASING_COLOR, CASING_WIDTH, DASH, OPACITY, strokeOf, WIDTH, type Status } from './route-style.ts';

/**
 * Draws on the globe what native line layers cannot:
 * - everything beyond the Mercator limit at 85.05 degrees;
 * - dashed and dotted legs along their whole length, because native dashes are measured in Mercator
 *   units and shrink towards the poles (to a quarter at 78 degrees when the view is centred on 30);
 * - a journey being played back, which is cut off at the distance travelled so far.
 *
 * Width, antialiasing and blending follow MapLibre's own line shader, so a native line running into
 * the polar section shows no seam.
 */
const VERTEX = `#version 300 es
in vec3 a_position;
in vec3 a_sideways;
in float a_side;
in float a_distance;
uniform mat4 u_matrix;
uniform vec4 u_clipping_plane;
uniform vec2 u_half_viewport;
uniform float u_radians_per_pixel;
uniform float u_outset;
out float v_side;
out float v_distance;
out float v_gamma;
out float v_facing;
void main() {
  vec3 offset = a_sideways * a_side * u_outset * u_radians_per_pixel;
  vec4 centre = u_matrix * vec4(a_position, 1.0);
  vec4 edge = u_matrix * vec4(a_position + offset, 1.0);
  v_facing = dot(vec4(a_position, 1.0), u_clipping_plane);
  v_side = a_side;
  v_distance = a_distance;
  float seen = length((edge.xy / edge.w - centre.xy / centre.w) * u_half_viewport);
  v_gamma = u_outset * length(a_sideways) / max(seen, 0.001);
  gl_Position = vec4(edge.xy, 0.0, edge.w);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
in float v_side;
in float v_distance;
in float v_gamma;
in float v_facing;
uniform vec4 u_color;
uniform float u_outset;
uniform float u_pixel_ratio;
uniform float u_width;
uniform vec2 u_dash;
uniform float u_dash_radians_per_pixel;
uniform float u_radians_per_pixel;
uniform float u_travelled;
out vec4 fragColor;
void main() {
  if (v_facing < 0.0 || v_distance > u_travelled) discard;
  float across = abs(v_side) * u_outset;
  float soft = v_gamma / u_pixel_ratio;
  float alpha = clamp((u_outset - across) / soft, 0.0, 1.0);
  if (u_dash.y > 0.0) {
    float period = (u_dash.x + u_dash.y) * u_width;
    float along = abs(mod(v_distance / u_dash_radians_per_pixel, period) - 0.5 * period);
    // Back to real pixels, so edges stay equally crisp at every zoom.
    float stretch = u_dash_radians_per_pixel / u_radians_per_pixel;
    float edge = u_dash.x > 0.0
      ? (0.5 * u_dash.x * u_width - along) * stretch
      : 0.5 * u_width - length(vec2(along * stretch, across));
    float softEdge = max(fwidth(edge), 0.001);
    alpha = min(alpha, clamp(edge / softEdge + 0.5, 0.0, 1.0));
  }
  fragColor = u_color * alpha;
}`;

const UNIFORMS = [
  'u_matrix', 'u_clipping_plane', 'u_half_viewport', 'u_radians_per_pixel', 'u_outset', 'u_color',
  'u_pixel_ratio', 'u_width', 'u_dash', 'u_dash_radians_per_pixel', 'u_travelled',
] as const;

/** Longer than any leg could be, in radians. */
const FULL_LENGTH = 1e6;

type Pass = 'routes' | 'casing' | 'selected';

interface Drawable {
  leg: number;
  certainty: Certainty;
  color: string;
  firstIndex: number;
  indexCount: number;
  /** The whole leg, for playback, including what is otherwise left to the native layer or to an earlier leg. */
  playbackOnly: boolean;
}

interface Program {
  program: WebGLProgram;
  vao: WebGLVertexArrayObject;
  buffers: WebGLBuffer[];
  uniforms: Record<(typeof UNIFORMS)[number], WebGLUniformLocation | null>;
}

export class GlobeRoutes {
  /** The camera of the latest globe frame, for picking. */
  view: GlobeView | undefined;
  /** During playback: how far each leg has been travelled, in radians. */
  travelled = new Map<number, number>();
  private readonly ribbon: Ribbon = { vertices: [], indices: [] };
  private readonly drawables: Drawable[] = [];

  constructor(
    routes: Routes,
    private readonly statusOf: (leg: number) => Status,
  ) {
    const once = new Map(withoutRetraced(routes).features.map((f) => [f.id, f.geometry.coordinates]));
    for (const { id, properties, geometry } of routes.features) {
      const add = (lines: Position[][], playbackOnly: boolean) => {
        const firstIndex = this.ribbon.indices.length;
        buildRibbon(lines, this.ribbon);
        const indexCount = this.ribbon.indices.length - firstIndex;
        if (indexCount === 0) return;
        const color = eraOf(properties.startYear).color;
        this.drawables.push({ leg: Number(id), certainty: properties.certainty, color, firstIndex, indexCount, playbackOnly });
      };
      if (properties.certainty === 'documented') {
        add(properties.beyond.map((i) => geometry.coordinates[i]), false);
      } else {
        add(once.get(id) ?? [], false);
      }
      add(geometry.coordinates, true);
    }
  }

  /**
   * `routes` holds everything not selected. A selected expedition has its casing and stroke in separate
   * layers, so that the casing of its dashed legs does not cover its native solid ones.
   */
  layer(id: string, pass: Pass): CustomLayerInterface {
    let gpu: Program | undefined;
    let map: MapLibreMap | undefined;
    return {
      id,
      type: 'custom',
      renderingMode: '2d',
      onAdd: (owner, gl) => {
        map = owner;
        gpu = this.upload(gl as WebGL2RenderingContext);
      },
      onRemove: (_, gl) => {
        if (!gpu) return;
        gl.deleteProgram(gpu.program);
        (gl as WebGL2RenderingContext).deleteVertexArray(gpu.vao);
        for (const buffer of gpu.buffers) gl.deleteBuffer(buffer);
      },
      render: (gl, args) => {
        if (gpu && map && args.shaderData.variantName === 'globe') {
          this.draw(gl as WebGL2RenderingContext, gpu, map, args, pass);
        } else {
          this.view = undefined;
        }
      },
    };
  }

  private upload(gl: WebGL2RenderingContext): Program {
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
      throw new Error(`Route shader failed: ${gl.getProgramInfoLog(program)}`);
    }

    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const vertices = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vertices);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(this.ribbon.vertices), gl.STATIC_DRAW);
    let offset = 0;
    for (const [name, size] of [['a_position', 3], ['a_sideways', 3], ['a_side', 1], ['a_distance', 1]] as const) {
      const location = gl.getAttribLocation(program, name);
      gl.enableVertexAttribArray(location);
      gl.vertexAttribPointer(location, size, gl.FLOAT, false, FLOATS_PER_VERTEX * 4, offset * 4);
      offset += size;
    }
    const indices = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(this.ribbon.indices), gl.STATIC_DRAW);
    gl.bindVertexArray(null);

    const uniforms = Object.fromEntries(UNIFORMS.map((u) => [u, gl.getUniformLocation(program, u)])) as Program['uniforms'];
    return { program, vao, buffers: [vertices, indices], uniforms };
  }

  private draw(gl: WebGL2RenderingContext, gpu: Program, map: MapLibreMap, args: CustomRenderMethodInput, pass: Pass): void {
    const { mainMatrix, clippingPlane } = args.defaultProjectionData;
    const { clientWidth: width, clientHeight: height } = map.getCanvas();
    const plane = [...clippingPlane] as [number, number, number, number];
    this.view = { matrix: mainMatrix, clippingPlane: plane, width, height };

    const { uniforms } = gpu;
    const pixelRatio = map.getPixelRatio();
    // MapLibre stops scaling the globe with latitude at the Mercator limit, so this has to as well.
    const latitude = Math.min(Math.abs(map.getCenter().lat), MERCATOR_LIMIT);
    const radiansPerPixel = (2 * Math.PI * Math.cos((latitude * Math.PI) / 180)) / (512 * 2 ** map.getZoom());

    gl.useProgram(gpu.program);
    gl.bindVertexArray(gpu.vao);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.STENCIL_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.uniformMatrix4fv(uniforms.u_matrix, false, new Float32Array(mainMatrix));
    gl.uniform4f(uniforms.u_clipping_plane, ...plane);
    gl.uniform2f(uniforms.u_half_viewport, width / 2, height / 2);
    gl.uniform1f(uniforms.u_radians_per_pixel, radiansPerPixel);
    gl.uniform1f(uniforms.u_pixel_ratio, pixelRatio);
    // Dashes stay fixed to the ground and only change length at whole zoom steps, or they would crawl while zooming.
    gl.uniform1f(uniforms.u_dash_radians_per_pixel, 2 ** Math.round(Math.log2(radiansPerPixel)));

    const stroke = (d: Drawable, lineWidth: number, color: string, opacity: number, dash: [number, number]) => {
      gl.uniform1f(uniforms.u_width, lineWidth);
      gl.uniform1f(uniforms.u_outset, lineWidth / 2 + 0.5 / pixelRatio);
      gl.uniform2f(uniforms.u_dash, ...dash);
      gl.uniform4f(uniforms.u_color, ...premultiplied(color, opacity));
      gl.drawElements(gl.TRIANGLES, d.indexCount, gl.UNSIGNED_INT, d.firstIndex * 4);
    };
    for (const d of this.drawables) {
      const status = this.statusOf(d.leg);
      const playing = status === 'playing';
      if (status === 'hidden' || (d.playbackOnly && !playing)) continue;
      if (playing && pass === 'routes') {
        // What lies ahead stays visible, faintly, like the solid legs in the native layer.
        gl.uniform1f(uniforms.u_travelled, FULL_LENGTH);
        if (!d.playbackOnly) stroke(d, WIDTH.faded, d.color, OPACITY.faded, DASH[d.certainty]);
        continue;
      }
      if ((status === 'selected' || playing) === (pass === 'routes')) continue;
      // While playing, a leg is drawn whole by its playback copy.
      if (playing && !d.playbackOnly) continue;
      gl.uniform1f(uniforms.u_travelled, playing ? (this.travelled.get(d.leg) ?? 0) : FULL_LENGTH);
      if (pass === 'casing') stroke(d, CASING_WIDTH, CASING_COLOR, 1, DASH.documented);
      else {
        const { width: lineWidth, opacity } = strokeOf(status, map.getZoom());
        stroke(d, lineWidth, d.color, opacity, DASH[d.certainty]);
      }
    }
    gl.bindVertexArray(null);
  }
}

function premultiplied(hex: string, opacity: number): [number, number, number, number] {
  const channel = (i: number) => (parseInt(hex.slice(i, i + 2), 16) / 255) * opacity;
  return [channel(1), channel(3), channel(5), opacity];
}
