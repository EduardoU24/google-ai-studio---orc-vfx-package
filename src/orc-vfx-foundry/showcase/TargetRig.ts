import * as THREE from 'three/webgpu';
import {
  cameraPosition,
  clamp,
  color,
  float,
  normalWorld,
  positionWorld,
  pow,
  uniform,
  uv,
} from 'three/tsl';
import {
  EVfxDecalShape,
  EVfxEnergy,
  EVfxQualityTier,
  composeEnergy,
  createClock,
  createEnergyUniforms,
  createLifetime,
  decalShape,
  energyArgs,
  fresnelRim,
  getSharedUnitGeometries,
  normalizedAge,
  stageEnvelope,
  type IVfxClock,
  type IVfxEnergyUniforms,
  type IVfxLifetime,
} from '../index';
import { createTexturedPbrMaterial, getShowcasePbrPack } from './pbrTextures';

const ENERGY_HIT_HEX: Readonly<Record<EVfxEnergy, number>> = {
  [EVfxEnergy.Fire]: 0xff7b29,
  [EVfxEnergy.Lightning]: 0x6ce0ff,
  [EVfxEnergy.Arcane]: 0xc082ff,
  [EVfxEnergy.Frost]: 0x76e8ff,
  [EVfxEnergy.Holy]: 0xffe082,
  [EVfxEnergy.Smoke]: 0xa8a096,
  [EVfxEnergy.Nature]: 0x62de84,
  [EVfxEnergy.Acid]: 0xb8f035,
  [EVfxEnergy.Shadow]: 0xa56be8,
  [EVfxEnergy.Force]: 0x82deff,
};

interface IImpactDecalLayer {
  look: EVfxEnergy;
  mesh: THREE.Mesh;
  clock: IVfxClock;
  lifetime: IVfxLifetime;
  energyUniforms: IVfxEnergyUniforms;
  material: THREE.MeshBasicNodeMaterial;
}

export interface ITargetRigUpdateArgs {
  elapsedSec: number;
  impactSec: number;
  look: EVfxEnergy;
  hasImpact: boolean;
  motion: number;
  quality: EVfxQualityTier;
}

function enableShadows(mesh: THREE.Mesh): THREE.Mesh {
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Showcase-only sculpted & PBR-textured reactive Knight Sentinel Pawn:
 * - Sculpted LatheGeometry gothic plate cuirass, tassets, layered curved pauldrons,
 *   crested knight greathelm, and beveled heraldic kite shield using hammered forged-steel PBR normal maps.
 * - Deterministic impact recoil + stagger + TSL Fresnel elemental hit-flash rim glow.
 * - Lingering elemental ground impact scorch / rune scar underneath the sentinel.
 */
export class TargetRig {
  public readonly root = new THREE.Group();

  private readonly bodyPivot = new THREE.Group();
  private readonly shieldPivot = new THREE.Group();
  private readonly helmGroup = new THREE.Group();

  private readonly hitColorUniform = uniform(new THREE.Color(0xc082ff));
  private readonly hitFlashUniform = uniform(0.0);

  private readonly impactDecalRoot = new THREE.Group();
  private readonly decalCache = new Map<EVfxEnergy, IImpactDecalLayer>();
  private readonly ownedPartMaterials: THREE.Material[] = [];
  private readonly ownedPartGeometries: THREE.BufferGeometry[] = [];
  private activeDecalLook: EVfxEnergy | null = null;

  constructor() {
    this.root.name = 'showcase-target-pawn';

    const pack = getShowcasePbrPack();
    const trackGeom = <T extends THREE.BufferGeometry>(g: T): T => {
      this.ownedPartGeometries.push(g);
      return g;
    };
    const trackMat = <T extends THREE.Material>(m: T): T => {
      this.ownedPartMaterials.push(m);
      return m;
    };

    const viewDir = cameraPosition.sub(positionWorld).normalize();
    const ndotv = normalWorld.dot(viewDir).saturate();
    const hitRim = fresnelRim(ndotv, float(2.0)).mul(0.85).add(0.28);
    const hitEmissive = this.hitColorUniform.mul(this.hitFlashUniform).mul(hitRim);

    const makeReactiveArmorMat = (
      mapSet: typeof pack.metal,
      tintHex: number,
      rMin: number,
      rMax: number,
      metalness: number,
      normalScale = 1.45,
      repeat = 2.0,
      extra?: { clearcoat?: number; iridescence?: number; sheen?: number; sheenColorHex?: number; edgeWear?: number },
    ) => {
      const m = createTexturedPbrMaterial({
        mapSet,
        tintHex,
        repeatX: repeat,
        repeatY: repeat,
        normalScale,
        roughnessMin: rMin,
        roughnessMax: rMax,
        metalness,
        clearcoat: extra?.clearcoat,
        clearcoatRoughness: 0.22,
        iridescence: extra?.iridescence,
        iridescenceIOR: 1.45,
        sheen: extra?.sheen,
        sheenRoughness: 0.56,
        sheenColorHex: extra?.sheenColorHex,
        edgeWear: extra?.edgeWear ?? 0.28,
      });
      m.emissiveNode = hitEmissive;
      return trackMat(m);
    };

    const stonePlinthMat = makeReactiveArmorMat(pack.stone, 0x343b48, 0.36, 0.82, 0.18, 1.6, 2.2, { clearcoat: 0.25 });
    const forgedSteelMat = makeReactiveArmorMat(pack.metal, 0x626b7a, 0.18, 0.44, 0.94, 1.55, 2.4, { clearcoat: 0.42, iridescence: 0.3, edgeWear: 0.36 });
    const darkIronMat = makeReactiveArmorMat(pack.metal, 0x333945, 0.24, 0.5, 0.92, 1.45, 2.2, { clearcoat: 0.32, iridescence: 0.22 });
    const crimsonSteelMat = makeReactiveArmorMat(pack.metal, 0x58232b, 0.2, 0.46, 0.86, 1.45, 2.2, { clearcoat: 0.46, iridescence: 0.26, edgeWear: 0.32 });
    const antiqueBronzeMat = makeReactiveArmorMat(pack.metal, 0x98743e, 0.18, 0.44, 0.94, 1.35, 2.0, { clearcoat: 0.28, edgeWear: 0.26 });
    const gambesonMat = makeReactiveArmorMat(pack.fabric, 0x26171d, 0.72, 0.94, 0.06, 1.35, 2.8, { sheen: 0.65, sheenColorHex: 0x582c36, edgeWear: 0.12 });

    // Smooth radial feathered ambient occlusion contact shadow (zero hard flat sticker circle)
    const shadowGeom = trackGeom(new THREE.PlaneGeometry(1.18, 1.18));
    shadowGeom.rotateX(-Math.PI / 2);
    const shadowDist = uv().sub(0.5).mul(2.0).length();
    const shadowFalloff = pow(clamp(float(1.0).sub(shadowDist), float(0.0), float(1.0)), float(2.1));
    const shadowMat = trackMat(new THREE.MeshBasicNodeMaterial());
    shadowMat.colorNode = color(0x020306);
    shadowMat.opacityNode = shadowFalloff.mul(0.68);
    shadowMat.transparent = true;
    shadowMat.depthWrite = false;
    const shadow = new THREE.Mesh(shadowGeom, shadowMat);
    shadow.position.y = 0.01;
    shadow.updateMatrix();
    shadow.matrixAutoUpdate = false;
    this.root.add(shadow);

    // Base stone plinth + bronze collar
    const plinth = enableShadows(
      new THREE.Mesh(trackGeom(new THREE.CylinderGeometry(0.36, 0.43, 0.13, 24)), stonePlinthMat),
    );
    plinth.position.y = 0.065;
    plinth.updateMatrix();
    plinth.matrixAutoUpdate = false;
    this.root.add(plinth);

    const rim = enableShadows(
      new THREE.Mesh(trackGeom(new THREE.TorusGeometry(0.37, 0.026, 10, 28)), antiqueBronzeMat),
    );
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 0.12;
    rim.updateMatrix();
    rim.matrixAutoUpdate = false;
    this.root.add(rim);

    // Articulated upper body pivot
    this.bodyPivot.position.y = 0.12;
    this.root.add(this.bodyPivot);

    // Sculpted flared plate tassets & armored surcoat (LatheGeometry 24 segments)
    const lowerPoints = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.26, 0.0),
      new THREE.Vector2(0.245, 0.18),
      new THREE.Vector2(0.215, 0.44),
      new THREE.Vector2(0.185, 0.62),
      new THREE.Vector2(0.0, 0.62),
    ];
    const greaves = enableShadows(
      new THREE.Mesh(trackGeom(new THREE.LatheGeometry(lowerPoints, 24)), gambesonMat),
    );
    this.bodyPivot.add(greaves);

    // Armored belt & fauld skirt plates
    const belt = enableShadows(
      new THREE.Mesh(trackGeom(new THREE.CylinderGeometry(0.202, 0.212, 0.09, 24)), antiqueBronzeMat),
    );
    belt.position.y = 0.58;
    this.bodyPivot.add(belt);

    // Sculpted Gothic steel breastplate / cuirass (LatheGeometry with tapered waist & broad chest)
    const cuirassPoints = [
      new THREE.Vector2(0.185, 0.0),
      new THREE.Vector2(0.21, 0.12),
      new THREE.Vector2(0.265, 0.34),
      new THREE.Vector2(0.245, 0.47),
      new THREE.Vector2(0.145, 0.52),
      new THREE.Vector2(0.0, 0.52),
    ];
    const cuirass = enableShadows(
      new THREE.Mesh(trackGeom(new THREE.LatheGeometry(cuirassPoints, 24)), forgedSteelMat),
    );
    cuirass.position.y = 0.61;
    this.bodyPivot.add(cuirass);

    // Gorget neck guard
    const gorget = enableShadows(
      new THREE.Mesh(trackGeom(new THREE.TorusGeometry(0.145, 0.028, 10, 22)), antiqueBronzeMat),
    );
    gorget.rotation.x = Math.PI / 2;
    gorget.position.y = 1.11;
    this.bodyPivot.add(gorget);

    // Layered sculpted knight pauldrons (forged steel + crimson trim)
    const pauldronGeom = trackGeom(new THREE.SphereGeometry(0.135, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.68));
    const pauldronTrimGeom = trackGeom(new THREE.TorusGeometry(0.128, 0.014, 8, 20));

    const pauldronL = enableShadows(new THREE.Mesh(pauldronGeom, forgedSteelMat));
    pauldronL.position.set(-0.25, 1.0, 0);
    pauldronL.rotation.z = 0.42;
    this.bodyPivot.add(pauldronL);
    const pTrimL = enableShadows(new THREE.Mesh(pauldronTrimGeom, antiqueBronzeMat));
    pTrimL.position.set(-0.26, 0.96, 0);
    pTrimL.rotation.set(Math.PI / 2, 0.42, 0);
    this.bodyPivot.add(pTrimL);

    const pauldronR = enableShadows(new THREE.Mesh(pauldronGeom, forgedSteelMat));
    pauldronR.position.set(0.25, 1.0, 0);
    pauldronR.rotation.z = -0.42;
    this.bodyPivot.add(pauldronR);
    const pTrimR = enableShadows(new THREE.Mesh(pauldronTrimGeom, antiqueBronzeMat));
    pTrimR.position.set(0.26, 0.96, 0);
    pTrimR.rotation.set(Math.PI / 2, -0.42, 0);
    this.bodyPivot.add(pTrimR);

    // Crested Knight Greathelm / Barbute
    this.helmGroup.position.set(0, 1.13, 0);
    this.bodyPivot.add(this.helmGroup);

    const helmPoints = [
      new THREE.Vector2(0.135, 0.0),
      new THREE.Vector2(0.14, 0.14),
      new THREE.Vector2(0.125, 0.24),
      new THREE.Vector2(0.08, 0.295),
      new THREE.Vector2(0.0, 0.315),
    ];
    const helmDome = enableShadows(
      new THREE.Mesh(trackGeom(new THREE.LatheGeometry(helmPoints, 22)), forgedSteelMat),
    );
    this.helmGroup.add(helmDome);

    const crest = enableShadows(
      new THREE.Mesh(trackGeom(new THREE.BoxGeometry(0.032, 0.14, 0.26)), crimsonSteelMat),
    );
    crest.position.set(0, 0.27, -0.02);
    this.helmGroup.add(crest);

    const visor = enableShadows(
      new THREE.Mesh(trackGeom(new THREE.BoxGeometry(0.17, 0.036, 0.08)), darkIronMat),
    );
    visor.position.set(0, 0.145, 0.11);
    this.helmGroup.add(visor);

    const visorRidge = enableShadows(
      new THREE.Mesh(trackGeom(new THREE.BoxGeometry(0.026, 0.12, 0.04)), antiqueBronzeMat),
    );
    visorRidge.position.set(0, 0.11, 0.138);
    this.helmGroup.add(visorRidge);

    // Beveled Heraldic Gothic Kite Shield
    this.shieldPivot.position.set(-0.26, 0.78, 0.18);
    this.bodyPivot.add(this.shieldPivot);

    const kiteShape = new THREE.Shape();
    kiteShape.moveTo(0, -0.34);
    kiteShape.quadraticCurveTo(0.21, -0.08, 0.2, 0.24);
    kiteShape.quadraticCurveTo(0.1, 0.31, 0, 0.31);
    kiteShape.quadraticCurveTo(-0.1, 0.31, -0.2, 0.24);
    kiteShape.quadraticCurveTo(-0.21, -0.08, 0, -0.34);
    const shieldGeom = trackGeom(
      new THREE.ExtrudeGeometry(kiteShape, {
        depth: 0.045,
        bevelEnabled: true,
        bevelThickness: 0.018,
        bevelSize: 0.016,
        bevelSegments: 3,
      }),
    );
    shieldGeom.translate(0, 0, -0.022);

    const shield = enableShadows(new THREE.Mesh(shieldGeom, crimsonSteelMat));
    shield.rotation.y = 0.36;
    this.shieldPivot.add(shield);

    const shieldBoss = enableShadows(
      new THREE.Mesh(trackGeom(new THREE.SphereGeometry(0.068, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.55)), antiqueBronzeMat),
    );
    shieldBoss.rotation.x = Math.PI / 2;
    shieldBoss.rotation.z = -0.36;
    shieldBoss.position.set(0.01, 0.04, 0.036);
    this.shieldPivot.add(shieldBoss);

    // Persistent ground impact mark container
    this.impactDecalRoot.position.y = 0.026;
    this.root.add(this.impactDecalRoot);
  }

  private getOrBuildImpactDecal(look: EVfxEnergy): IImpactDecalLayer {
    const existing = this.decalCache.get(look);
    if (existing) return existing;

    const clock = createClock();
    const lifetime = createLifetime({
      bornAt: 0,
      duration: 1.65,
      fadeIn: 0.06,
      hold: 0.42,
      fadeOut: 0.52,
      seed: 313 + look * 19,
      looping: false,
    });
    const isRune = look === EVfxEnergy.Arcane || look === EVfxEnergy.Holy;
    const energyUniforms = createEnergyUniforms(look, {
      intensity: 1.65,
      opacity: 0.94,
      turbulence: 0.65,
      erosion: 0.06,
      softness: 0.06,
      bands: 5,
      speed: 0.35,
      octaves: isRune ? 1 : 2,
    });
    const age = normalizedAge(clock, lifetime);
    const env = stageEnvelope(age, lifetime);

    const shapeKind = isRune
      ? EVfxDecalShape.RuneCircle
      : EVfxDecalShape.Circle;
    const shape = decalShape(shapeKind, clock, float(0.78), float(0.12), look);
    const decalArgs = energyArgs(look, shape, clock, lifetime, energyUniforms, env, float(0));
    decalArgs.fastMode = true;
    const out = composeEnergy(decalArgs);

    const material = new THREE.MeshBasicNodeMaterial();
    material.colorNode = out.color;
    material.opacityNode = out.alpha;
    material.transparent = true;
    material.depthWrite = false;
    material.blending = THREE.AdditiveBlending;
    material.side = THREE.DoubleSide;
    material.polygonOffset = true;
    material.polygonOffsetFactor = -2;
    material.polygonOffsetUnits = -2;

    const mesh = new THREE.Mesh(getSharedUnitGeometries().decal, material);
    mesh.renderOrder = 3;
    mesh.visible = false;
    this.impactDecalRoot.add(mesh);

    const layer: IImpactDecalLayer = {
      look,
      mesh,
      clock,
      lifetime,
      energyUniforms,
      material,
    };
    this.decalCache.set(look, layer);
    return layer;
  }

  public prewarmImpactDecal(look: EVfxEnergy): THREE.Mesh {
    return this.getOrBuildImpactDecal(look).mesh;
  }

  private hideDecals(): void {
    for (const d of this.decalCache.values()) {
      d.mesh.visible = false;
    }
    this.activeDecalLook = null;
  }

  public update(args: ITargetRigUpdateArgs): void {
    const { elapsedSec, impactSec, look, hasImpact, motion, quality } = args;
    const dtHit = elapsedSec - impactSec;

    if (!hasImpact || dtHit < 0) {
      this.bodyPivot.position.set(0, 0.12, 0);
      this.bodyPivot.rotation.set(0, 0, 0);
      this.shieldPivot.rotation.set(0, 0, 0);
      this.helmGroup.rotation.set(0, 0, 0);
      this.hitFlashUniform.value = 0;
      this.hideDecals();
      return;
    }

    const recoilEnv = Math.exp(-dtHit * 5.2);
    const snap = Math.min(1, dtHit / 0.055) * recoilEnv;
    const shiver = Math.sin(dtHit * 44.0) * Math.exp(-dtHit * 8.0) * 0.085 * motion;

    this.bodyPivot.position.set(shiver * 0.35, 0.12 + snap * 0.04, -snap * 0.18);
    this.bodyPivot.rotation.set(-snap * 0.34, shiver * 1.15, shiver * 0.65);
    this.shieldPivot.rotation.set(snap * 0.42, -snap * 0.55, snap * 0.25);
    this.helmGroup.rotation.set(-snap * 0.25, 0, shiver * 0.5);

    const hitHex = ENERGY_HIT_HEX[look] ?? 0xc082ff;
    this.hitColorUniform.value.setHex(hitHex);
    const flash = Math.min(1, dtHit / 0.04) * Math.exp(-dtHit * 4.2);
    this.hitFlashUniform.value = flash * 2.4;

    const decalDuration = 1.65;
    if (dtHit <= decalDuration) {
      const layer = this.getOrBuildImpactDecal(look);
      if (this.activeDecalLook !== look) {
        this.hideDecals();
        this.activeDecalLook = look;
      }
      layer.mesh.visible = true;
      const expand = 0.55 + Math.min(1, dtHit / 0.16) * 0.65;
      const diameter = 2.15 * expand;
      layer.mesh.scale.set(diameter, 1, diameter);
      layer.clock.seconds.value = dtHit;
      layer.clock.rate.value = 1.0;
      layer.clock.motion.value = motion;
      const isRune = look === EVfxEnergy.Arcane || look === EVfxEnergy.Holy;
      layer.energyUniforms.octaves.value =
        isRune || quality === EVfxQualityTier.Low ? 1 : 2;
    } else {
      this.hideDecals();
    }
  }

  public dispose(): void {
    for (const layer of this.decalCache.values()) {
      this.impactDecalRoot.remove(layer.mesh);
      layer.material.dispose();
    }
    this.decalCache.clear();
    for (const mat of this.ownedPartMaterials) {
      mat.dispose();
    }
    for (const geom of this.ownedPartGeometries) {
      geom.dispose();
    }
  }
}
