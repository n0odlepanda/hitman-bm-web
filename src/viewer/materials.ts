import * as THREE from "three";
import type { Material } from "../formats/mat.ts";
import type { TextureCache } from "./textures.ts";

/**
 * MAT render state -> three.js material (diffuse + alpha only for now).
 * See docs/FORMATS.md §8 for the meaning of the render-state fields.
 */
export function makeMaterial(mat: Material | null, textures: TextureCache | null): THREE.Material {
  const m = new THREE.MeshLambertMaterial({ color: 0xb8b8b8 });
  if (!mat) return m;
  m.name = mat.name;
  const rs = mat.renderState;

  const slot = mat.textures.mapDiffuse;
  const map = slot && slot.id > 0 && textures ? textures.get(slot.id, slot.tileU, slot.tileV) : null;
  if (map) {
    m.map = map;
    m.color.setRGB(1, 1, 1);
  } else if (mat.diffuseColor) {
    m.color.setRGB(mat.diffuseColor[0], mat.diffuseColor[1], mat.diffuseColor[2], THREE.SRGBColorSpace);
  }

  // Culling. TwoSided = no culling. OneSided/DontCare = back-face culling (engine default).
  // The left-to-right-handed mirror turns the file's clockwise winding into three.js front faces (FORMATS.md §6).
  m.side = rs.cull === "TwoSided" ? THREE.DoubleSide : THREE.FrontSide;

  // Alpha test: ATST + AREF (0..255). The .fx shaders use AlphaFunc=Greater (keep alpha > AREF);
  // three.js keeps alpha >= alphaTest, so shift by half a step.
  if (rs.alphaTest) m.alphaTest = Math.min(1, (rs.alphaRef + 0.5) / 255);

  // Blending only where the material asks for it.
  if (rs.blend) {
    switch (rs.blendMode) {
      case "ADD":
      case "ADD_BEFORE_TRANS":
      case "TRANSADD_ON_OPAQUE":
        m.blending = THREE.AdditiveBlending;
        m.transparent = true;
        m.depthWrite = false;
        break;
      case "SHADOW":
        // Fake shadow decals darken what is below them.
        m.blending = THREE.CustomBlending;
        m.blendSrc = THREE.DstColorFactor;
        m.blendDst = THREE.ZeroFactor;
        m.transparent = true;
        m.depthWrite = false;
        break;
      default:
        // TRANS, TRANS_ON_OPAQUE: regular alpha blending.
        if (rs.alphaTest) {
          // Alpha-tested foliage/fences: keep them in the opaque pass (stable sorting, depth writes).
          m.transparent = false;
        } else {
          m.transparent = true;
          m.depthWrite = false;
        }
        m.opacity = rs.opacity;
    }
  }

  // Coplanar overlays and decals: pull them towards the camera.
  // ZBIA is a small integer (1..7 on M00); TRANS_ON_OPAQUE overlays sit on top of opaque surfaces.
  const bias = rs.zBias + (rs.blend && /ON_OPAQUE/.test(rs.blendMode ?? "") ? 1 : 0);
  if (bias > 0) {
    m.polygonOffset = true;
    m.polygonOffsetFactor = -1;
    m.polygonOffsetUnits = -4 * bias;
  }
  return m;
}
