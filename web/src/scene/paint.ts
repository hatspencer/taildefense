import * as THREE from 'three/webgpu';
import { BRDF_Lambert, abs, context, diffuseColor, float, normalView, pow, smoothstep, uniform, vec3 } from 'three/tsl';

// Painted light: a lit material's diffuse light in three flat steps instead of a smooth
// falloff, the way the picture is shaded: a side is in the light, turned half away, or out of
// it, and a round limb shows a lit side and a shaded side with a soft pixel between, not a
// gradient. Shadows, the sky's light and coloured lights (the flashlight, the lamp) work as
// before; only how a surface's angle to a light counts is stepped.
//
// The steps: turned more than about 60 degrees from a light is the half tone, less is full
// light, away from it none. The edges are a few degrees wide so they do not
// crawl as a figure turns.
const HALF = 0.55;

class PaintedLight extends THREE.PhongLightingModel {
  constructor() { super(false); }

  override direct(data: THREE.LightingModelDirectInput): void {
    // Three's types leave a light's nodes untyped.
    const dir = data.lightDirection as THREE.Node<'vec3'>, light = data.lightColor as THREE.Node<'vec3'>;
    const diffuse = data.reflectedLight.directDiffuse as THREE.Node<'vec3'> & { addAssign(n: THREE.Node<'vec3'>): void };
    const d = normalView.dot(dir);
    const steps = smoothstep(0.02, 0.1, d).mul(HALF).add(smoothstep(0.44, 0.54, d).mul(1 - HALF));
    const brdf = BRDF_Lambert({ diffuseColor: diffuseColor.rgb }) as unknown as THREE.Node<'vec3'>;
    diffuse.addAssign(brdf.mul(light).mul(steps));
  }
}

// Makes a lit node material (Lambert or Phong) take the picture's stepped light. One call
// where the material is made: `const m = painted(new THREE.MeshLambertNodeMaterial())`.
export function painted<T extends THREE.NodeMaterial>(m: T): T {
  m.setupLightingModel = () => new PaintedLight();
  return m;
}

// A figure (a survivor, a creep) takes the night lights' shadows, so one behind a wall is not
// lit by a flashlight through it, but not the sun's: by day figures look as they always have.
// Three asks a material's context for each light's shadow (AnalyticLightNode.setupShadow);
// the directional lights get their light unshadowed. A figure stands square to a beam that
// only grazes the ground, so it would take several times the ground's light and blow out to a
// flat pale block close in: the night's spots light a figure at FIGURE_SPOT of their strength.
const FIGURE_SPOT = 0.6;
// The night's floor under a figure: a cold moonlit edge and a little cold fill, added light
// whatever the figure's colours, so a creep in sight but outside every light still shows as a
// cold silhouette against the black ground, shape and outline. world.ts sets it by the night
// (nightlight.ts mood rim), 0 by day. The ground takes none of it.
export const uRim = uniform(0);
const RIM = vec3(0.42, 0.56, 1);
export function nightShadowsOnly<T extends THREE.NodeMaterial>(m: T): T {
  m.contextNode = context({
    getShadow: (ln: { light: THREE.Light; colorNode: THREE.Node; shadowColorNode: THREE.Node }) =>
      (ln.light as THREE.DirectionalLight).isDirectionalLight ? ln.colorNode : (ln.shadowColorNode as THREE.Node<'vec3'>).mul(FIGURE_SPOT),
  });
  const make = m.setupLightingModel.bind(m);
  m.setupLightingModel = () => {
    const lm = make(), indirect = lm.indirect.bind(lm);
    lm.indirect = (builder: THREE.NodeBuilder) => {
      indirect(builder);
      // An edge turned from the camera takes the most: the outline.
      const edge = pow(float(1).sub(abs(normalView.z)), 2);
      const rim = RIM.mul(uRim).mul(edge.mul(0.85).add(0.15)).mul(diffuseColor.rgb.mul(1.5).add(0.5));
      (builder.context as unknown as { reflectedLight: { indirectDiffuse: { addAssign(n: THREE.Node): void } } }).reflectedLight.indirectDiffuse.addAssign(rim);
    };
    return lm;
  };
  return m;
}
