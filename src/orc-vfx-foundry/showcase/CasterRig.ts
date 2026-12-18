import * as THREE from 'three/webgpu';
import {
  abs,
  clamp,
  color,
  cos,
  dot,
  float,
  mix,
  normalView,
  positionLocal,
  positionViewDirection,
  pow,
  sin,
  smoothstep,
  texture,
  uniform,
  uv,
  vec2,
  vec3,
} from 'three/tsl';
import {
  EVfxDecalShape,
  EVfxEnergy,
  EVfxQualityTier,
  arcaneCorePlateShape,
  arcaneGlyphCrestShape,
  billboardClipPosition,
  composeEnergy,
  createClock,
  createEnergyUniforms,
  createLifetime,
  decalShape,
  energyArgs,
  floatingArcaneHaloShape,
  getSharedUnitGeometries,
  layeredArcaneCircleShape,
  normalizedAge,
  stageEnvelope,
  type ICasterSigilSpec,
  type IVfxClock,
  type IVfxEnergyUniforms,
  type IVfxLifetime,
} from '../index';
import {
  getVfxImpactBurstTexture,
  getVfxPlasmaTexture,
  getVfxPyroTexture,
  getVfxShockwaveRingTexture,
} from '../nodes/vfxTextures';
import { createTexturedPbrMaterial, getShowcasePbrPack } from './pbrTextures';

const ENERGY_HEX: Readonly<Record<EVfxEnergy, number>> = {
  [EVfxEnergy.Fire]: 0xff7b33,
  [EVfxEnergy.Lightning]: 0x62ccff,
  [EVfxEnergy.Arcane]: 0xb47dff,
  [EVfxEnergy.Frost]: 0x6ce3ff,
  [EVfxEnergy.Holy]: 0xf7d87c,
  [EVfxEnergy.Smoke]: 0xa5a09a,
  [EVfxEnergy.Nature]: 0x5cd47f,
  [EVfxEnergy.Acid]: 0xaee834,
  [EVfxEnergy.Shadow]: 0x9966d6,
  [EVfxEnergy.Force]: 0x76d6ff,
};

interface ISigilLayer {
  look: EVfxEnergy;
  shape: EVfxDecalShape;
  mesh: THREE.Mesh;
  clock: IVfxClock;
  lifetime: IVfxLifetime;
  energyUniforms: IVfxEnergyUniforms;
  material: THREE.MeshBasicNodeMaterial;
}

export interface ICasterRigUpdateArgs {
  elapsedSec: number;
  anticipationSec: number;
  totalSec: number;
  sigil: ICasterSigilSpec | null;
  motion: number;
  quality: EVfxQualityTier;
}

function enableShadows(mesh: THREE.Mesh): THREE.Mesh {
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Showcase-only sculpted & PBR-textured articulated Caster Wizard figurine:
 *  - Draped LatheGeometry velvet robes with woven fabric normal map & hammered antique gold trim
 *  - Floating embossed leather grimoire with hinged covers & fluttering parchment pages
 *  - Articulated somatic arms & verbal arcane crests + levitating counter-rotating clockwork halo
 *  - Stage-owned floor ritual sigil dynamically mapped from the active spell's energy look
 */
export class CasterRig {
  public readonly root = new THREE.Group();

  private readonly torsoPivot = new THREE.Group();
  private readonly headGroup = new THREE.Group();
  private readonly leftArmPivot = new THREE.Group();
  private readonly rightArmPivot = new THREE.Group();
  private readonly leftForearmPivot = new THREE.Group();
  private readonly rightForearmPivot = new THREE.Group();

  private readonly bookGroup = new THREE.Group();
  private readonly leftCoverPivot = new THREE.Group();
  private readonly rightCoverPivot = new THREE.Group();
  private readonly flutterPageA = new THREE.Group();
  private readonly flutterPageB = new THREE.Group();
  private readonly bookAuraMesh: THREE.Mesh;

  private readonly castHandOrb: THREE.Mesh;
  private readonly castIgnitionFlare: THREE.Mesh;
  private readonly castReleaseRing: THREE.Mesh;
  private readonly floatingHaloMesh: THREE.Mesh;
  private readonly verbalRings: THREE.Mesh[] = [];
  private readonly casterClock = createClock({ seconds: 0, rate: 1, motion: 1 });
  private readonly accentColorUniform = uniform(new THREE.Color(0xb47dff));
  private readonly bookGlowOpacity = uniform(0.0);
  private readonly handGlowOpacity = uniform(0.0);
  private readonly handFlareOpacity = uniform(0.0);
  private readonly handFlareSize = uniform(0.65);
  private readonly releaseRingOpacity = uniform(0.0);
  private readonly haloGlowOpacity = uniform(0.0);
  private readonly verbalOpacities: Array<ReturnType<typeof uniform>> = [];
  private readonly ownedPartMaterials: THREE.Material[] = [];
  private readonly ownedPartGeometries: THREE.BufferGeometry[] = [];

  private readonly sigilRoot = new THREE.Group();
  private readonly sigilCache = new Map<string, ISigilLayer>();
  private activeSigilKey = '';

  constructor() {
    this.root.name = 'showcase-caster-pawn';

    const pack = getShowcasePbrPack();
    const trackGeom = <T extends THREE.BufferGeometry>(g: T): T => {
      this.ownedPartGeometries.push(g);
      return g;
    };
    const trackMat = <T extends THREE.Material>(m: T): T => {
      this.ownedPartMaterials.push(m);
      return m;
    };

    // High-contrast AAA dark-fantasy PBR materials (blackened obsidian stone, tarnished gold, midnight velvet with sheen)
    const plinthMat = trackMat(
      createTexturedPbrMaterial({
        mapSet: pack.stone,
        tintHex: 0x353c4a,
        repeatX: 2.2,
        repeatY: 1.0,
        normalScale: 1.65,
        roughnessMin: 0.34,
        roughnessMax: 0.78,
        metalness: 0.18,
        clearcoat: 0.25,
        edgeWear: 0.26,
      }),
    );
    const goldMat = trackMat(
      createTexturedPbrMaterial({
        mapSet: pack.metal,
        tintHex: 0xa68346,
        repeatX: 2.0,
        repeatY: 2.0,
        normalScale: 1.25,
        roughnessMin: 0.2,
        roughnessMax: 0.46,
        metalness: 0.94,
        clearcoat: 0.28,
        iridescence: 0.18,
        edgeWear: 0.24,
      }),
    );
    const robeMat = trackMat(
      createTexturedPbrMaterial({
        mapSet: pack.fabric,
        tintHex: 0x171d2c,
        repeatX: 3.2,
        repeatY: 3.6,
        normalScale: 1.35,
        roughnessMin: 0.72,
        roughnessMax: 0.94,
        metalness: 0.06,
        sheen: 0.72,
        sheenRoughness: 0.56,
        sheenColorHex: 0x3c527a,
      }),
    );
    const mantleMat = trackMat(
      createTexturedPbrMaterial({
        mapSet: pack.fabric,
        tintHex: 0x222c42,
        repeatX: 2.6,
        repeatY: 2.6,
        normalScale: 1.3,
        roughnessMin: 0.54,
        roughnessMax: 0.82,
        metalness: 0.16,
        sheen: 0.8,
        sheenRoughness: 0.48,
        sheenColorHex: 0x5c7eb0,
      }),
    );
    const sleeveMat = trackMat(
      createTexturedPbrMaterial({
        mapSet: pack.fabric,
        tintHex: 0x151a28,
        repeatX: 2.2,
        repeatY: 2.6,
        normalScale: 1.25,
        roughnessMin: 0.72,
        roughnessMax: 0.92,
        metalness: 0.06,
        sheen: 0.65,
        sheenRoughness: 0.58,
        sheenColorHex: 0x364a6e,
      }),
    );
    const shadowFaceMat = trackMat(
      createTexturedPbrMaterial({
        mapSet: pack.fabric,
        tintHex: 0x090b12,
        repeatX: 1.5,
        repeatY: 1.5,
        normalScale: 0.7,
        roughnessMin: 0.86,
        roughnessMax: 0.98,
        metalness: 0.04,
      }),
    );
    const eyeMat = trackMat(new THREE.MeshBasicNodeMaterial());
    eyeMat.colorNode = this.accentColorUniform.mul(float(3.1));

    const coverMat = trackMat(
      createTexturedPbrMaterial({
        mapSet: pack.fabric,
        tintHex: 0x3a1822,
        repeatX: 2.0,
        repeatY: 2.0,
        normalScale: 1.35,
        roughnessMin: 0.44,
        roughnessMax: 0.74,
        metalness: 0.18,
        clearcoat: 0.22,
      }),
    );
    const pageMat = trackMat(
      createTexturedPbrMaterial({
        mapSet: pack.plaster,
        tintHex: 0xd9cbb0,
        repeatX: 1.5,
        repeatY: 1.5,
        normalScale: 0.55,
        roughnessMin: 0.74,
        roughnessMax: 0.92,
        metalness: 0.02,
        emissiveHex: 0x3b3348,
        emissiveIntensity: 0.45,
      }),
    );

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

    // Stage-owned floor sigil mount
    this.sigilRoot.position.y = 0.024;
    this.sigilRoot.updateMatrix();
    this.sigilRoot.matrixAutoUpdate = false;
    this.root.add(this.sigilRoot);

    // Sculpted beveled stone plinth + hammered gold collar
    const plinth = enableShadows(
      new THREE.Mesh(trackGeom(new THREE.CylinderGeometry(0.36, 0.43, 0.13, 24)), plinthMat),
    );
    plinth.position.y = 0.065;
    plinth.updateMatrix();
    plinth.matrixAutoUpdate = false;
    this.root.add(plinth);

    const rim = enableShadows(
      new THREE.Mesh(trackGeom(new THREE.TorusGeometry(0.37, 0.026, 10, 28)), goldMat),
    );
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 0.12;
    rim.updateMatrix();
    rim.matrixAutoUpdate = false;
    this.root.add(rim);

    // Torso pivot
    this.torsoPivot.position.y = 0.12;
    this.root.add(this.torsoPivot);

    // Sculpted draped wizard robe (24-segment LatheGeometry with flared hem & cinched waist)
    const robePoints = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.32, 0.0),
      new THREE.Vector2(0.295, 0.16),
      new THREE.Vector2(0.24, 0.42),
      new THREE.Vector2(0.175, 0.64),
      new THREE.Vector2(0.165, 0.76),
      new THREE.Vector2(0.215, 0.94),
      new THREE.Vector2(0.14, 1.04),
      new THREE.Vector2(0.0, 1.04),
    ];
    const robeGeom = trackGeom(new THREE.LatheGeometry(robePoints, 24));
    const lowerRobe = enableShadows(new THREE.Mesh(robeGeom, robeMat));
    this.torsoPivot.add(lowerRobe);

    // Gold embroidered hem trim & waist sash
    const hemTrim = enableShadows(
      new THREE.Mesh(trackGeom(new THREE.TorusGeometry(0.315, 0.016, 8, 28)), goldMat),
    );
    hemTrim.rotation.x = Math.PI / 2;
    hemTrim.position.y = 0.022;
    this.torsoPivot.add(hemTrim);

    const sash = enableShadows(
      new THREE.Mesh(trackGeom(new THREE.CylinderGeometry(0.185, 0.195, 0.09, 24)), goldMat),
    );
    sash.position.y = 0.68;
    this.torsoPivot.add(sash);

    // Draped layered shoulder mantle (LatheGeometry capelet)
    const mantlePoints = [
      new THREE.Vector2(0.265, 0.0),
      new THREE.Vector2(0.285, 0.08),
      new THREE.Vector2(0.245, 0.2),
      new THREE.Vector2(0.15, 0.28),
      new THREE.Vector2(0.11, 0.31),
    ];
    const mantle = enableShadows(
      new THREE.Mesh(trackGeom(new THREE.LatheGeometry(mantlePoints, 24)), mantleMat),
    );
    mantle.position.y = 0.77;
    this.torsoPivot.add(mantle);

    const collarBrooch = enableShadows(
      new THREE.Mesh(trackGeom(new THREE.OctahedronGeometry(0.042, 1)), goldMat),
    );
    collarBrooch.position.set(0, 1.01, 0.17);
    collarBrooch.scale.set(1.0, 1.3, 0.45);
    this.torsoPivot.add(collarBrooch);

    // Head, sculpted hooded cowl & subtle glowing arcane eyes
    this.headGroup.position.set(0, 1.15, 0.01);
    this.torsoPivot.add(this.headGroup);

    const head = enableShadows(
      new THREE.Mesh(trackGeom(new THREE.SphereGeometry(0.12, 16, 14)), shadowFaceMat),
    );
    this.headGroup.add(head);

    const eyeGeom = trackGeom(new THREE.SphereGeometry(0.015, 8, 8));
    const eyeL = new THREE.Mesh(eyeGeom, eyeMat);
    eyeL.position.set(-0.04, 0.015, 0.112);
    this.headGroup.add(eyeL);
    const eyeR = new THREE.Mesh(eyeGeom, eyeMat);
    eyeR.position.set(0.04, 0.015, 0.112);
    this.headGroup.add(eyeR);

    const hoodPoints = [
      new THREE.Vector2(0.185, -0.06),
      new THREE.Vector2(0.19, 0.05),
      new THREE.Vector2(0.145, 0.16),
      new THREE.Vector2(0.065, 0.25),
      new THREE.Vector2(0.008, 0.32),
    ];
    const hood = enableShadows(
      new THREE.Mesh(trackGeom(new THREE.LatheGeometry(hoodPoints, 20)), robeMat),
    );
    hood.position.set(0, 0.0, -0.025);
    hood.rotation.x = -0.22;
    this.headGroup.add(hood);

    // Articulated Left Arm (supports floating grimoire)
    const upperSleeveGeom = trackGeom(new THREE.CylinderGeometry(0.058, 0.072, 0.34, 14));
    const foreSleeveGeom = trackGeom(new THREE.CylinderGeometry(0.07, 0.054, 0.28, 14));
    const cuffGeom = trackGeom(new THREE.TorusGeometry(0.058, 0.016, 8, 16));
    const handGeom = trackGeom(new THREE.SphereGeometry(0.052, 12, 10));

    this.leftArmPivot.position.set(0.22, 0.98, 0.02);
    this.torsoPivot.add(this.leftArmPivot);

    const lUpper = enableShadows(new THREE.Mesh(upperSleeveGeom, sleeveMat));
    lUpper.position.y = -0.16;
    this.leftArmPivot.add(lUpper);

    this.leftForearmPivot.position.set(0, -0.32, 0);
    this.leftArmPivot.add(this.leftForearmPivot);

    const lFore = enableShadows(new THREE.Mesh(foreSleeveGeom, sleeveMat));
    lFore.position.y = -0.14;
    this.leftForearmPivot.add(lFore);

    const lCuff = enableShadows(new THREE.Mesh(cuffGeom, goldMat));
    lCuff.rotation.x = Math.PI / 2;
    lCuff.position.y = -0.26;
    this.leftForearmPivot.add(lCuff);

    const lHand = enableShadows(new THREE.Mesh(handGeom, mantleMat));
    lHand.position.y = -0.3;
    this.leftForearmPivot.add(lHand);

    // Articulated Right Arm (somatic incantation & spell release)
    this.rightArmPivot.position.set(-0.22, 0.98, 0.02);
    this.torsoPivot.add(this.rightArmPivot);

    const rUpper = enableShadows(new THREE.Mesh(upperSleeveGeom, sleeveMat));
    rUpper.position.y = -0.16;
    this.rightArmPivot.add(rUpper);

    this.rightForearmPivot.position.set(0, -0.32, 0);
    this.rightArmPivot.add(this.rightForearmPivot);

    const rFore = enableShadows(new THREE.Mesh(foreSleeveGeom, sleeveMat));
    rFore.position.y = -0.14;
    this.rightForearmPivot.add(rFore);

    const rCuff = enableShadows(new THREE.Mesh(cuffGeom, goldMat));
    rCuff.rotation.x = Math.PI / 2;
    rCuff.position.y = -0.26;
    this.rightForearmPivot.add(rCuff);

    const rHand = enableShadows(new THREE.Mesh(handGeom, mantleMat));
    rHand.position.y = -0.3;
    this.rightForearmPivot.add(rHand);

    // Volumetric Pre-VFX elemental charge orb at right hand (scrolling pyro/plasma textures + GPU boiling)
    const tPre = this.casterClock.seconds.mul(this.casterClock.motion);
    const pyroTex = getVfxPyroTexture();
    const plasmaTex = getVfxPlasmaTexture();
    const burstTex = getVfxImpactBurstTexture();
    const ringTex = getVfxShockwaveRingTexture();

    const orbUv = uv();
    const orbPyro = texture(pyroTex, orbUv.mul(vec2(2.2, 1.8)).add(vec2(tPre.mul(0.45), tPre.mul(-1.35)))).r;
    const orbPlasma = texture(
      plasmaTex,
      orbUv.mul(vec2(1.8, 1.8)).add(vec2(tPre.mul(-0.55), tPre.mul(0.85))),
    ).r;
    const orbHeat = clamp(orbPyro.mul(0.62).add(orbPlasma.mul(0.56)), float(0), float(1));
    const orbNdotV = clamp(abs(dot(normalView.normalize(), positionViewDirection.normalize())), float(0), float(1));
    const orbCoreHot = pow(orbNdotV, float(1.15));
    const orbColor = mix(
      this.accentColorUniform.mul(float(1.65)),
      vec3(1.0, 0.96, 0.86).mul(float(2.9)),
      smoothstep(float(0.42), float(0.92), orbHeat.mul(0.68).add(orbCoreHot.mul(0.54))),
    );
    const orbBoil = sin(positionLocal.x.mul(16.0).add(tPre.mul(11.0)))
      .mul(cos(positionLocal.y.mul(16.0).sub(tPre.mul(9.5))))
      .mul(0.018);

    const handOrbMat = trackMat(new THREE.MeshBasicNodeMaterial());
    handOrbMat.colorNode = orbColor;
    handOrbMat.opacityNode = clamp(orbHeat.mul(0.55).add(orbCoreHot.mul(0.62)), float(0), float(1)).mul(
      this.handGlowOpacity,
    );
    handOrbMat.positionNode = positionLocal.add(positionLocal.normalize().mul(orbBoil));
    handOrbMat.transparent = true;
    handOrbMat.blending = THREE.AdditiveBlending;
    handOrbMat.depthWrite = false;
    this.castHandOrb = new THREE.Mesh(trackGeom(new THREE.SphereGeometry(0.16, 24, 18)), handOrbMat);
    this.castHandOrb.position.set(0, -0.35, 0.06);
    this.castHandOrb.renderOrder = 14;
    this.rightForearmPivot.add(this.castHandOrb);

    // Camera-facing Pre-VFX starburst ignition flare over the casting hand
    const flareCentered = uv().sub(0.5);
    const fAng = tPre.mul(2.1);
    const fCos = cos(fAng);
    const fSin = sin(fAng);
    const flareRotUv = vec2(
      flareCentered.x.mul(fCos).sub(flareCentered.y.mul(fSin)),
      flareCentered.x.mul(fSin).add(flareCentered.y.mul(fCos)),
    ).add(0.5);
    const flareSample = texture(burstTex, flareRotUv).r;
    const flareDist = flareCentered.length().mul(2.0);
    const flareMask = clamp(
      flareSample.mul(1.35).mul(smoothstep(float(1.0), float(0.76), flareDist)),
      float(0),
      float(1),
    );
    const flareMat = trackMat(new THREE.MeshBasicNodeMaterial());
    flareMat.colorNode = mix(
      this.accentColorUniform.mul(float(2.15)),
      vec3(1.0, 0.97, 0.9).mul(float(3.2)),
      smoothstep(float(0.38), float(0.88), flareSample),
    );
    flareMat.opacityNode = flareMask.mul(this.handFlareOpacity);
    flareMat.vertexNode = billboardClipPosition(this.handFlareSize);
    flareMat.transparent = true;
    flareMat.blending = THREE.AdditiveBlending;
    flareMat.depthWrite = false;
    flareMat.side = THREE.DoubleSide;
    this.castIgnitionFlare = new THREE.Mesh(getSharedUnitGeometries().quad, flareMat);
    this.castIgnitionFlare.position.set(0, -0.35, 0.06);
    this.castIgnitionFlare.frustumCulled = false;
    this.castIgnitionFlare.renderOrder = 16;
    this.castIgnitionFlare.visible = false;
    this.rightForearmPivot.add(this.castIgnitionFlare);

    // Forward-facing Pre-VFX muzzle shockwave ring that snaps outward at spell launch
    const ringCentered = uv().sub(0.5);
    const rAng = tPre.mul(-1.6);
    const rCos = cos(rAng);
    const rSin = sin(rAng);
    const ringRotUv = vec2(
      ringCentered.x.mul(rCos).sub(ringCentered.y.mul(rSin)),
      ringCentered.x.mul(rSin).add(ringCentered.y.mul(rCos)),
    ).add(0.5);
    const ringSample = texture(ringTex, ringRotUv).r;
    const ringDist = ringCentered.length().mul(2.0);
    const ringMask = clamp(
      ringSample.mul(1.42).mul(smoothstep(float(1.0), float(0.82), ringDist)),
      float(0),
      float(1),
    );
    const releaseRingMat = trackMat(new THREE.MeshBasicNodeMaterial());
    releaseRingMat.colorNode = mix(
      this.accentColorUniform.mul(float(1.95)),
      vec3(1.0, 0.97, 0.88).mul(float(2.85)),
      smoothstep(float(0.45), float(0.9), ringSample),
    );
    releaseRingMat.opacityNode = ringMask.mul(this.releaseRingOpacity);
    releaseRingMat.transparent = true;
    releaseRingMat.blending = THREE.AdditiveBlending;
    releaseRingMat.depthWrite = false;
    releaseRingMat.side = THREE.DoubleSide;
    this.castReleaseRing = new THREE.Mesh(trackGeom(new THREE.PlaneGeometry(1.25, 1.25)), releaseRingMat);
    this.castReleaseRing.position.set(-0.08, 0.98, 0.56);
    this.castReleaseRing.renderOrder = 15;
    this.castReleaseRing.visible = false;
    this.torsoPivot.add(this.castReleaseRing);

    // Floating Grimoire / Spellbook near left off-hand
    this.bookGroup.position.set(0.28, 1.02, 0.48);
    this.torsoPivot.add(this.bookGroup);

    const spine = enableShadows(
      new THREE.Mesh(trackGeom(new THREE.BoxGeometry(0.048, 0.038, 0.33)), goldMat),
    );
    this.bookGroup.add(spine);

    const coverGeom = trackGeom(new THREE.BoxGeometry(0.22, 0.022, 0.32));
    const trimGeom = trackGeom(new THREE.BoxGeometry(0.228, 0.014, 0.03));
    const pagesGeom = trackGeom(new THREE.BoxGeometry(0.195, 0.026, 0.285));

    // Left book cover + page block
    this.leftCoverPivot.position.set(0.015, 0, 0);
    this.bookGroup.add(this.leftCoverPivot);
    const lCover = enableShadows(new THREE.Mesh(coverGeom, coverMat));
    lCover.position.set(0.11, -0.008, 0);
    this.leftCoverPivot.add(lCover);
    const lTrim = enableShadows(new THREE.Mesh(trimGeom, goldMat));
    lTrim.position.set(0.11, -0.012, 0.148);
    this.leftCoverPivot.add(lTrim);
    const lPages = enableShadows(new THREE.Mesh(pagesGeom, pageMat));
    lPages.position.set(0.102, 0.014, 0);
    this.leftCoverPivot.add(lPages);

    // Right book cover + page block
    this.rightCoverPivot.position.set(-0.015, 0, 0);
    this.bookGroup.add(this.rightCoverPivot);
    const rCover = enableShadows(new THREE.Mesh(coverGeom, coverMat));
    rCover.position.set(-0.11, -0.008, 0);
    this.rightCoverPivot.add(rCover);
    const rTrim = enableShadows(new THREE.Mesh(trimGeom, goldMat));
    rTrim.position.set(-0.11, -0.012, 0.148);
    this.rightCoverPivot.add(rTrim);
    const rPages = enableShadows(new THREE.Mesh(pagesGeom, pageMat));
    rPages.position.set(-0.102, 0.014, 0);
    this.rightCoverPivot.add(rPages);

    // Turning / fluttering loose pages
    const leafGeom = trackGeom(new THREE.BoxGeometry(0.185, 0.005, 0.275));
    leafGeom.translate(0.095, 0, 0);
    this.flutterPageA.position.set(0, 0.026, 0);
    this.flutterPageA.add(new THREE.Mesh(leafGeom, pageMat));
    this.bookGroup.add(this.flutterPageA);

    this.flutterPageB.position.set(0, 0.028, 0);
    this.flutterPageB.add(new THREE.Mesh(leafGeom, pageMat));
    this.bookGroup.add(this.flutterPageB);

    // Spinning arcane core crest hovering just above the open grimoire pages
    const bookAuraGeom = trackGeom(new THREE.PlaneGeometry(0.48, 0.48));
    bookAuraGeom.rotateX(-Math.PI / 2);
    const bookCoreShape = arcaneCorePlateShape(EVfxEnergy.Arcane, this.casterClock, float(0.85));
    const bookAuraMat = trackMat(new THREE.MeshBasicNodeMaterial());
    bookAuraMat.colorNode = this.accentColorUniform.mul(float(1.55).add(bookCoreShape.gradient.mul(0.85)));
    bookAuraMat.opacityNode = bookCoreShape.mask.mul(this.bookGlowOpacity);
    bookAuraMat.transparent = true;
    bookAuraMat.blending = THREE.AdditiveBlending;
    bookAuraMat.depthWrite = false;
    bookAuraMat.side = THREE.DoubleSide;
    this.bookAuraMesh = new THREE.Mesh(bookAuraGeom, bookAuraMat);
    this.bookAuraMesh.position.set(0, 0.1, 0);
    this.bookGroup.add(this.bookAuraMesh);

    // Levitating mid-air counter-rotating arcane clockwork halo rising around the caster
    const haloShape = floatingArcaneHaloShape(this.casterClock, float(-0.92));
    const haloMat = trackMat(new THREE.MeshBasicNodeMaterial());
    haloMat.colorNode = this.accentColorUniform.mul(float(1.45).add(haloShape.gradient.mul(0.9)));
    haloMat.opacityNode = haloShape.mask.mul(this.haloGlowOpacity);
    haloMat.transparent = true;
    haloMat.blending = THREE.AdditiveBlending;
    haloMat.depthWrite = false;
    haloMat.side = THREE.DoubleSide;
    this.floatingHaloMesh = new THREE.Mesh(getSharedUnitGeometries().decal, haloMat);
    this.floatingHaloMesh.renderOrder = 6;
    this.floatingHaloMesh.visible = false;
    this.root.add(this.floatingHaloMesh);

    // Verbal component floating spell crests
    const verbalGeom = trackGeom(new THREE.PlaneGeometry(0.28, 0.28));
    for (let i = 0; i < 3; i += 1) {
      const opU = uniform(0.0);
      this.verbalOpacities.push(opU);
      const crestShape = arcaneGlyphCrestShape(
        float(i),
        this.casterClock,
        float((i % 2 === 0 ? 1 : -1) * 0.42),
      );
      const vMat = trackMat(new THREE.MeshBasicNodeMaterial());
      vMat.colorNode = this.accentColorUniform.mul(float(1.5).add(crestShape.gradient.mul(0.95)));
      vMat.opacityNode = crestShape.mask.mul(opU);
      vMat.transparent = true;
      vMat.blending = THREE.AdditiveBlending;
      vMat.depthWrite = false;
      vMat.side = THREE.DoubleSide;
      const crest = new THREE.Mesh(verbalGeom, vMat);
      crest.visible = false;
      this.torsoPivot.add(crest);
      this.verbalRings.push(crest);
    }
  }

  private getOrBuildSigilLayer(spec: ICasterSigilSpec): ISigilLayer {
    const key = `${spec.look}:${spec.decalShape}`;
    const existing = this.sigilCache.get(key);
    if (existing) {
      return existing;
    }

    const clock = createClock();
    const lifetime = createLifetime({
      bornAt: 0,
      duration: 1.5,
      fadeIn: 0.18,
      hold: 0.52,
      fadeOut: 0.3,
      seed: 707 + spec.look * 13,
      looping: false,
    });
    const energyUniforms = createEnergyUniforms(spec.look, {
      intensity: 1.62,
      opacity: 0.96,
      turbulence: 0.2,
      erosion: 0.03,
      softness: 0.032,
      bands: 6,
      speed: 0.45,
      octaves: spec.decalShape === EVfxDecalShape.RuneCircle ? 1 : 2,
    });
    const age = normalizedAge(clock, lifetime);
    const env = stageEnvelope(age, lifetime);
    const isRuneCircle = spec.decalShape === EVfxDecalShape.RuneCircle;
    const shape = isRuneCircle
      ? layeredArcaneCircleShape(spec.look, clock, float(0.45))
      : decalShape(spec.decalShape, clock, float(0.78), float(0.32));
    const sigilEnergyArgs = energyArgs(
      spec.look,
      shape,
      clock,
      lifetime,
      energyUniforms,
      env,
      float(0),
    );
    if (isRuneCircle) {
      sigilEnergyArgs.fastMode = true;
    }
    const out = composeEnergy(sigilEnergyArgs);

    const material = new THREE.MeshBasicNodeMaterial();
    material.colorNode = out.color;
    material.opacityNode = out.alpha;
    material.transparent = true;
    material.depthWrite = false;
    material.blending = THREE.AdditiveBlending;
    material.side = THREE.DoubleSide;

    const mesh = new THREE.Mesh(getSharedUnitGeometries().decal, material);
    mesh.renderOrder = 2;
    mesh.visible = false;
    this.sigilRoot.add(mesh);

    const layer: ISigilLayer = {
      look: spec.look,
      shape: spec.decalShape,
      mesh,
      clock,
      lifetime,
      energyUniforms,
      material,
    };
    this.sigilCache.set(key, layer);
    return layer;
  }

  public prewarmSigil(spec: ICasterSigilSpec): THREE.Mesh {
    return this.getOrBuildSigilLayer(spec).mesh;
  }

  public update(args: ICasterRigUpdateArgs): void {
    const { elapsedSec, anticipationSec, sigil, motion, quality } = args;
    const isCastingSpell = sigil !== null && anticipationSec > 0.01;
    const lookColor = sigil ? ENERGY_HEX[sigil.look] ?? 0xb47dff : 0x76d6ff;
    this.accentColorUniform.value.setHex(lookColor);
    this.casterClock.seconds.value = elapsedSec;
    this.casterClock.motion.value = motion;

    if (!isCastingSpell) {
      this.bookGroup.visible = false;
      this.castHandOrb.visible = false;
      this.castIgnitionFlare.visible = false;
      this.castReleaseRing.visible = false;
      this.floatingHaloMesh.visible = false;
      this.handGlowOpacity.value = 0;
      this.handFlareOpacity.value = 0;
      this.releaseRingOpacity.value = 0;
      this.bookGlowOpacity.value = 0;
      this.haloGlowOpacity.value = 0;
      this.leftArmPivot.rotation.set(0.08, 0, 0.14);
      this.leftForearmPivot.rotation.set(-0.2, 0, 0);
      this.rightArmPivot.rotation.set(0.08, 0, -0.14);
      this.rightForearmPivot.rotation.set(-0.2, 0, 0);
      this.headGroup.rotation.set(0, 0, 0);
      this.torsoPivot.rotation.set(0, 0, 0);
      for (let i = 0; i < this.verbalRings.length; i += 1) {
        this.verbalRings[i].visible = false;
        this.verbalOpacities[i].value = 0;
      }
      this.hideAllSigils();
      return;
    }

    const antU = Math.min(1, Math.max(0, elapsedSec / anticipationSec));
    const afterSec = Math.max(0, elapsedSec - anticipationSec);
    const releaseDuration = 0.42;
    const releaseU = Math.min(1, afterSec / releaseDuration);
    const settleU = Math.min(1, Math.max(0, (afterSec - releaseDuration) / 0.55));
    const inAnticipation = elapsedSec < anticipationSec;

    const openAmount = inAnticipation
      ? Math.min(1, antU * 2.2)
      : Math.max(0, 1 - settleU * 0.92);

    // 1. Floating Grimoire near left hand
    this.bookGroup.visible = openAmount > 0.03;
    const hoverBob = Math.sin(elapsedSec * 5.2 * motion) * 0.045;
    const bookLift = 0.78 + openAmount * 0.28 + hoverBob;
    const bookForward = 0.34 + openAmount * 0.22 + (inAnticipation ? 0 : Math.sin(releaseU * Math.PI) * 0.08);
    this.bookGroup.position.set(0.28, bookLift, bookForward);
    this.bookGroup.rotation.set(
      0.42 - openAmount * 0.12,
      -0.28 + Math.sin(elapsedSec * 2.6 * motion) * 0.08,
      Math.cos(elapsedSec * 3.1 * motion) * 0.05,
    );
    const bookScale = 0.55 + openAmount * 0.52;
    this.bookGroup.scale.setScalar(bookScale);

    const coverOpenAngle = 1.48 - openAmount * 1.18;
    this.leftCoverPivot.rotation.z = coverOpenAngle;
    this.rightCoverPivot.rotation.z = -coverOpenAngle;

    const pagePhaseA = (antU * 2.4) % 1;
    const pagePhaseB = (antU * 2.4 + 0.5) % 1;
    const flutterVisibility = openAmount > 0.45 && inAnticipation;
    this.flutterPageA.visible = flutterVisibility;
    this.flutterPageB.visible = flutterVisibility;
    this.flutterPageA.rotation.z = Math.PI * (0.08 + pagePhaseA * 0.84);
    this.flutterPageB.rotation.z = Math.PI * (0.08 + pagePhaseB * 0.84);

    const pagePulse = 0.72 + Math.sin(elapsedSec * 9.0 * motion) * 0.28;
    this.bookGlowOpacity.value = openAmount * (inAnticipation ? 0.52 : (1 - settleU) * 0.4) * pagePulse;
    this.bookAuraMesh.scale.setScalar(0.85 + antU * 0.35);

    // 2. Somatic Arm Gestures & Torso Anticipation
    this.leftArmPivot.rotation.set(
      -0.88 * openAmount - Math.sin(antU * Math.PI) * 0.18,
      0.14 * openAmount,
      0.18 - 0.1 * openAmount,
    );
    this.leftForearmPivot.rotation.set(-0.62 * openAmount, 0, 0);

    if (inAnticipation) {
      const swirl = antU * Math.PI * 2.2 * (motion > 0 ? 1 : 0.35);
      const lift = Math.sin(antU * Math.PI * 0.85);
      this.rightArmPivot.rotation.set(
        -0.95 - lift * 0.82 + Math.sin(swirl) * 0.26,
        -0.25 + Math.cos(swirl) * 0.34,
        -0.22 - lift * 0.36 + Math.sin(swirl * 0.5) * 0.18,
      );
      this.rightForearmPivot.rotation.set(-0.55 - Math.cos(swirl) * 0.32, 0, 0);
      this.torsoPivot.rotation.set(-0.12 * antU, Math.sin(swirl * 0.5) * 0.14, 0);
      this.headGroup.rotation.set(-0.08 * antU, 0.12 * openAmount, 0);

      this.castHandOrb.visible = true;
      const orbScale = 0.42 + Math.pow(antU, 0.85) * 1.18;
      this.castHandOrb.scale.setScalar(orbScale);
      this.castHandOrb.rotation.y = elapsedSec * 5.6 * motion;
      this.castHandOrb.rotation.x = elapsedSec * 3.4 * motion;
      this.handGlowOpacity.value = 0.32 + antU * 0.68;

      this.castIgnitionFlare.visible = antU > 0.14;
      const preSpike = Math.max(0, (antU - 0.72) / 0.28);
      this.handFlareSize.value = 0.46 + antU * 0.58 + preSpike * 0.42;
      this.handFlareOpacity.value = Math.min(1, antU * 0.55 + preSpike * 0.55);

      this.castReleaseRing.visible = false;
      this.releaseRingOpacity.value = 0;
    } else {
      const thrust = Math.sin(Math.min(1, releaseU * 1.35) * Math.PI * 0.5) * (1 - settleU);
      this.rightArmPivot.rotation.set(-1.58 * thrust + 0.08 * settleU, 0.18 * thrust, -0.14);
      this.rightForearmPivot.rotation.set(-0.18, 0, 0);
      this.torsoPivot.rotation.set(0.18 * thrust, -0.15 * thrust, 0);
      this.headGroup.rotation.set(0.06 * thrust, 0, 0);

      const orbFade = Math.max(0, 1 - releaseU * 1.65);
      this.castHandOrb.visible = orbFade > 0.02;
      this.castHandOrb.scale.setScalar(1.6 - releaseU * 0.95);
      this.handGlowOpacity.value = orbFade * 0.92;

      const flareFade = Math.max(0, 1 - releaseU * 2.15);
      this.castIgnitionFlare.visible = flareFade > 0.02;
      this.handFlareSize.value = 1.45 + releaseU * 0.65;
      this.handFlareOpacity.value = flareFade * 0.98;

      const ringPhase = Math.min(1, afterSec / 0.36);
      const ringEnv = Math.sin(Math.min(1, ringPhase * 2.4) * (Math.PI * 0.5)) * (1 - ringPhase);
      this.castReleaseRing.visible = ringPhase < 0.98 && ringEnv > 0.02;
      if (this.castReleaseRing.visible) {
        const ringScale = 0.34 + Math.pow(ringPhase, 0.62) * 1.65;
        this.castReleaseRing.position.set(-0.08, 1.0, 0.52 + ringPhase * 0.55);
        this.castReleaseRing.scale.setScalar(ringScale);
        this.releaseRingOpacity.value = ringEnv * 0.95;
      } else {
        this.releaseRingOpacity.value = 0;
      }
    }

    // 3. Verbal Component Floating Arcane Crests
    for (let i = 0; i < this.verbalRings.length; i += 1) {
      const ring = this.verbalRings[i];
      const phase = ((elapsedSec * 1.35 + i * 0.33) % 1);
      const activeEnv = inAnticipation
        ? Math.min(1, antU * 2.4)
        : Math.max(0, 1 - releaseU * 1.6);
      const fade = Math.sin(phase * Math.PI) * activeEnv;
      ring.visible = fade > 0.03;
      if (ring.visible) {
        const angle = (i - 1) * 0.65 + Math.sin(elapsedSec * 2.1 * motion + i) * 0.16;
        ring.position.set(
          Math.sin(angle) * (0.24 + phase * 0.18),
          1.06 + phase * 0.44,
          0.26 + phase * 0.28,
        );
        ring.scale.setScalar(0.75 + phase * 0.95);
        ring.rotation.set(0.12, angle * 0.45, Math.sin(phase * Math.PI) * 0.18);
        this.verbalOpacities[i].value = fade * 0.88;
      } else {
        this.verbalOpacities[i].value = 0;
      }
    }

    // 4. Levitating Clockwork Halo + Floor Ritual Sigil
    const sigilDuration = anticipationSec + 0.85;
    if (elapsedSec <= sigilDuration) {
      const layer = this.getOrBuildSigilLayer(sigil);
      const key = `${sigil.look}:${sigil.decalShape}`;
      if (this.activeSigilKey !== key) {
        this.hideAllSigils();
        this.activeSigilKey = key;
      }
      layer.mesh.visible = true;
      const sigilRadius = sigil.radius * (0.82 + Math.min(1, antU * 1.4) * 0.24);
      layer.mesh.scale.set(sigilRadius * 2.15, 1, sigilRadius * 2.15);
      layer.clock.seconds.value = elapsedSec;
      layer.clock.rate.value = 1.0;
      layer.clock.motion.value = motion;
      layer.lifetime.duration.value = sigilDuration;
      layer.energyUniforms.octaves.value =
        sigil.decalShape === EVfxDecalShape.RuneCircle
          ? 1
          : quality === EVfxQualityTier.Low
            ? 1
            : 2;

      const haloEnv = inAnticipation
        ? Math.sin(Math.min(1, antU * 1.2) * (Math.PI * 0.5))
        : Math.max(0, 1 - afterSec / 0.85);
      this.floatingHaloMesh.visible = haloEnv > 0.03;
      if (this.floatingHaloMesh.visible) {
        const haloLift = 0.1 + antU * 0.62 + (inAnticipation ? 0 : releaseU * 0.22);
        const haloScale = sigilRadius * (1.28 + antU * 0.36);
        this.floatingHaloMesh.position.set(0, haloLift, 0);
        this.floatingHaloMesh.scale.set(haloScale, 1, haloScale);
        this.haloGlowOpacity.value = haloEnv * 0.86;
      }
    } else {
      this.floatingHaloMesh.visible = false;
      this.haloGlowOpacity.value = 0;
      this.hideAllSigils();
    }
  }

  private hideAllSigils(): void {
    for (const layer of this.sigilCache.values()) {
      layer.mesh.visible = false;
    }
    this.activeSigilKey = '';
  }

  public dispose(): void {
    for (const layer of this.sigilCache.values()) {
      this.sigilRoot.remove(layer.mesh);
      layer.material.dispose();
    }
    this.sigilCache.clear();
    for (const mat of this.ownedPartMaterials) {
      mat.dispose();
    }
    for (const geom of this.ownedPartGeometries) {
      geom.dispose();
    }
  }
}
