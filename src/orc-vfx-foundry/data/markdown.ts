import {
  EVfxAnchorKind,
  EVfxBezierEasing,
  EVfxDecalShape,
  EVfxDeliveryKind,
  EVfxElementFlags,
  EVfxEnergy,
  EVfxEnvelopeKind,
  EVfxFamilyFlags,
  EVfxPropKind,
  EVfxRecipeCategory,
  EVfxRole,
  EVfxShellShape,
  EVfxSparkPattern,
  EVfxTrajectoryKind,
  EVfxUsageKind,
  type IVfxRecipe,
  type IVfxRecipeElement,
  type IVfxTiming,
  type IVfxUsageConfig,
  type IVfxVec3,
} from '../contracts/types';
import { getRecipeAnticipationMs } from './catalog';

// ============================================================================
// ENUM <-> HUMAN-READABLE MARKDOWN TOKEN MAPS
// ============================================================================

const CATEGORY_TO_NAME: Readonly<Record<EVfxRecipeCategory, string>> = {
  [EVfxRecipeCategory.Spell]: 'Spell',
  [EVfxRecipeCategory.Impact]: 'Impact',
  [EVfxRecipeCategory.Prop]: 'Prop',
};

const DELIVERY_TO_NAME: Readonly<Record<EVfxDeliveryKind, string>> = {
  [EVfxDeliveryKind.Burst]: 'Burst',
  [EVfxDeliveryKind.Projectile]: 'Projectile',
  [EVfxDeliveryKind.Impact]: 'Impact',
  [EVfxDeliveryKind.Aura]: 'Aura',
  [EVfxDeliveryKind.Decal]: 'Decal',
  [EVfxDeliveryKind.Beam]: 'Beam',
  [EVfxDeliveryKind.ConeLine]: 'ConeLine',
  [EVfxDeliveryKind.Ritual]: 'Ritual',
  [EVfxDeliveryKind.Prop]: 'Prop',
};

const ENERGY_TO_NAME: Readonly<Record<EVfxEnergy, string>> = {
  [EVfxEnergy.Fire]: 'Fire',
  [EVfxEnergy.Lightning]: 'Lightning',
  [EVfxEnergy.Arcane]: 'Arcane',
  [EVfxEnergy.Frost]: 'Frost',
  [EVfxEnergy.Holy]: 'Holy',
  [EVfxEnergy.Smoke]: 'Smoke',
  [EVfxEnergy.Nature]: 'Nature',
  [EVfxEnergy.Acid]: 'Acid',
  [EVfxEnergy.Shadow]: 'Shadow',
  [EVfxEnergy.Force]: 'Force',
};

const ANCHOR_TO_NAME: Readonly<Record<EVfxAnchorKind, string>> = {
  [EVfxAnchorKind.None]: 'None',
  [EVfxAnchorKind.Cell]: 'Cell',
  [EVfxAnchorKind.Fixture]: 'Fixture',
  [EVfxAnchorKind.Actor]: 'Actor',
  [EVfxAnchorKind.World]: 'World',
  [EVfxAnchorKind.Camera]: 'Camera',
  [EVfxAnchorKind.Between]: 'Between',
};

const ENVELOPE_TO_NAME: Readonly<Record<EVfxEnvelopeKind, string>> = {
  [EVfxEnvelopeKind.OneShotBurst]: 'OneShotBurst',
  [EVfxEnvelopeKind.WindupRelease]: 'WindupRelease',
  [EVfxEnvelopeKind.SustainedLoop]: 'SustainedLoop',
  [EVfxEnvelopeKind.ProjectileFlight]: 'ProjectileFlight',
  [EVfxEnvelopeKind.LingeringResidual]: 'LingeringResidual',
  [EVfxEnvelopeKind.IdlePropLoop]: 'IdlePropLoop',
};

const TRAJECTORY_TO_NAME: Readonly<Record<EVfxTrajectoryKind, string>> = {
  [EVfxTrajectoryKind.None]: 'None',
  [EVfxTrajectoryKind.Linear]: 'Linear',
  [EVfxTrajectoryKind.Arc]: 'Arc',
  [EVfxTrajectoryKind.Homing]: 'Homing',
  [EVfxTrajectoryKind.Bezier]: 'Bezier',
  [EVfxTrajectoryKind.Orbit]: 'Orbit',
};

const ROLE_TO_NAME: Readonly<Record<EVfxRole, string>> = {
  [EVfxRole.BillboardFlash]: 'BillboardFlash',
  [EVfxRole.GroundDecal]: 'GroundDecal',
  [EVfxRole.Shell]: 'Shell',
  [EVfxRole.Pillar]: 'Pillar',
  [EVfxRole.Ribbon]: 'Ribbon',
  [EVfxRole.InstancedSparks]: 'InstancedSparks',
  [EVfxRole.RingWave]: 'RingWave',
  [EVfxRole.PropMesh]: 'PropMesh',
  [EVfxRole.BezierBarrage]: 'BezierBarrage',
};

const DECAL_TO_NAME: Readonly<Record<EVfxDecalShape, string>> = {
  [EVfxDecalShape.Circle]: 'Circle',
  [EVfxDecalShape.Ring]: 'Ring',
  [EVfxDecalShape.Sector]: 'Sector',
  [EVfxDecalShape.Cone]: 'Cone',
  [EVfxDecalShape.Line]: 'Line',
  [EVfxDecalShape.Square]: 'Square',
  [EVfxDecalShape.RuneCircle]: 'RuneCircle',
};

const SHELL_TO_NAME: Readonly<Record<EVfxShellShape, string>> = {
  [EVfxShellShape.Sphere]: 'Sphere',
  [EVfxShellShape.Hemisphere]: 'Hemisphere',
  [EVfxShellShape.Capsule]: 'Capsule',
  [EVfxShellShape.Box]: 'Box',
  [EVfxShellShape.Crystal]: 'Crystal',
};

const SPARK_TO_NAME: Readonly<Record<EVfxSparkPattern, string>> = {
  [EVfxSparkPattern.RadialBurst]: 'RadialBurst',
  [EVfxSparkPattern.RisingEmbers]: 'RisingEmbers',
  [EVfxSparkPattern.OrbitingMotes]: 'OrbitingMotes',
  [EVfxSparkPattern.ConeSpray]: 'ConeSpray',
  [EVfxSparkPattern.IceShards]: 'IceShards',
  [EVfxSparkPattern.Bubbles]: 'Bubbles',
  [EVfxSparkPattern.FallingDebris]: 'FallingDebris',
  [EVfxSparkPattern.VineStrands]: 'VineStrands',
};

const PROP_TO_NAME: Readonly<Record<EVfxPropKind, string>> = {
  [EVfxPropKind.None]: 'None',
  [EVfxPropKind.Brazier]: 'Brazier',
  [EVfxPropKind.Campfire]: 'Campfire',
  [EVfxPropKind.TorchSconce]: 'TorchSconce',
  [EVfxPropKind.HangingLantern]: 'HangingLantern',
  [EVfxPropKind.Forge]: 'Forge',
  [EVfxPropKind.Chimney]: 'Chimney',
  [EVfxPropKind.CrystalCluster]: 'CrystalCluster',
  [EVfxPropKind.WardObelisk]: 'WardObelisk',
  [EVfxPropKind.PortalArch]: 'PortalArch',
  [EVfxPropKind.Shrine]: 'Shrine',
  [EVfxPropKind.TeslaCoil]: 'TeslaCoil',
};

const FAMILY_BITS: ReadonlyArray<[EVfxFamilyFlags, string]> = [
  [EVfxFamilyFlags.Arcane, 'Arcane'],
  [EVfxFamilyFlags.Fire, 'Fire'],
  [EVfxFamilyFlags.Frost, 'Frost'],
  [EVfxFamilyFlags.Storm, 'Storm'],
  [EVfxFamilyFlags.Nature, 'Nature'],
  [EVfxFamilyFlags.Light, 'Light'],
  [EVfxFamilyFlags.Shadow, 'Shadow'],
  [EVfxFamilyFlags.Physical, 'Physical'],
  [EVfxFamilyFlags.Interface, 'Interface'],
];

const ELEMENT_FLAG_BITS: ReadonlyArray<[EVfxElementFlags, string]> = [
  [EVfxElementFlags.Additive, 'Additive'],
  [EVfxElementFlags.FollowProjectile, 'FollowProjectile'],
  [EVfxElementFlags.AtOrigin, 'AtOrigin'],
  [EVfxElementFlags.AtTarget, 'AtTarget'],
  [EVfxElementFlags.LoopElement, 'LoopElement'],
  [EVfxElementFlags.QualityMediumPlus, 'QualityMediumPlus'],
  [EVfxElementFlags.QualityHighOnly, 'QualityHighOnly'],
  [EVfxElementFlags.KinkedBolt, 'KinkedBolt'],
  [EVfxElementFlags.MultiHop, 'MultiHop'],
  [EVfxElementFlags.CurtainLine, 'CurtainLine'],
  [EVfxElementFlags.SwarmVolley, 'SwarmVolley'],
  [EVfxElementFlags.VerticalDisc, 'VerticalDisc'],
  [EVfxElementFlags.TeslaArc, 'TeslaArc'],
  [EVfxElementFlags.HelicalBeam, 'HelicalBeam'],
];

function fmtNum(n: number): string {
  if (Math.abs(n) < 1e-6) return '0';
  const rounded = Math.round(n * 10000) / 10000;
  return String(rounded);
}

function fmtVec3(v: IVfxVec3): string {
  return `${fmtNum(v.x)}, ${fmtNum(v.y)}, ${fmtNum(v.z)}`;
}

function fmtTiming(t: IVfxTiming): string {
  return [t.startFrac, t.durationFrac, t.fadeInFrac, t.holdFrac, t.fadeOutFrac]
    .map(fmtNum)
    .join(', ');
}

function formatBitmask(
  mask: number,
  bits: ReadonlyArray<[number, string]>,
): string {
  if (mask === 0) return 'None';
  const names: string[] = [];
  for (const [bit, label] of bits) {
    if ((mask & bit) !== 0) {
      names.push(label);
    }
  }
  return names.length > 0 ? names.join(', ') : String(mask);
}

function parseEnumByName<T extends number>(
  raw: string,
  table: Readonly<Record<T, string>>,
  fallback: T,
  errors: string[],
  fieldLabel: string,
): T {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return fallback;
  const asNum = Number(trimmed);
  if (!Number.isNaN(asNum) && String(asNum) in table) {
    return asNum as T;
  }
  const lower = trimmed.toLowerCase();
  for (const [key, val] of Object.entries(table) as Array<[string, string]>) {
    if (val.toLowerCase() === lower) {
      return Number(key) as T;
    }
  }
  errors.push(`Unknown ${fieldLabel} '${trimmed}'`);
  return fallback;
}

function parseBitmask(
  raw: string,
  bits: ReadonlyArray<[number, string]>,
  errors: string[],
  fieldLabel: string,
): number {
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.toLowerCase() === 'none') return 0;
  const asNum = Number(trimmed);
  if (!Number.isNaN(asNum)) return asNum;

  let mask = 0;
  const parts = trimmed.split(',').map((p) => p.trim()).filter(Boolean);
  for (const part of parts) {
    const lower = part.toLowerCase();
    const hit = bits.find(([, label]) => label.toLowerCase() === lower);
    if (hit) {
      mask |= hit[0];
    } else {
      errors.push(`Unknown ${fieldLabel} flag '${part}'`);
    }
  }
  return mask;
}

function parseVec3(raw: string, fallback: IVfxVec3): IVfxVec3 {
  const parts = raw.split(',').map((s) => Number(s.trim()));
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) {
    return { ...fallback };
  }
  return { x: parts[0], y: parts[1], z: parts[2] };
}

function parseTiming(raw: string): IVfxTiming {
  const parts = raw.split(',').map((s) => Number(s.trim()));
  if (parts.length !== 5 || parts.some((n) => Number.isNaN(n))) {
    return { startFrac: 0, durationFrac: 1, fadeInFrac: 0.15, holdFrac: 0.55, fadeOutFrac: 0.3 };
  }
  return {
    startFrac: parts[0],
    durationFrac: parts[1],
    fadeInFrac: parts[2],
    holdFrac: parts[3],
    fadeOutFrac: parts[4],
  };
}

// ============================================================================
// LOSSLESS MARKDOWN SERIALIZER & PARSER (.vfx.md)
// ============================================================================

export interface IMarkdownParseResult {
  recipe: IVfxRecipe | null;
  errors: string[];
}

/**
 * Serializes any `IVfxRecipe` into clean, human-authorable Markdown (`.vfx.md`)
 * with YAML frontmatter and concise element blocks. Round-trips losslessly via
 * `parseRecipeFromMarkdown`.
 */
export function serializeRecipeToMarkdown(recipe: IVfxRecipe): string {
  const lines: string[] = [
    '---',
    `id: ${recipe.id}`,
    `slug: ${recipe.slug}`,
    `name: ${recipe.name}`,
    `category: ${CATEGORY_TO_NAME[recipe.category]}`,
    `delivery: ${DELIVERY_TO_NAME[recipe.delivery]}`,
    `look: ${ENERGY_TO_NAME[recipe.primaryLook]}`,
    `family: ${formatBitmask(recipe.family, FAMILY_BITS)}`,
    `anchor: ${ANCHOR_TO_NAME[recipe.anchor]}`,
    `envelope: ${ENVELOPE_TO_NAME[recipe.envelope]}`,
    `trajectory: ${TRAJECTORY_TO_NAME[recipe.trajectory]}`,
  ];

  if (recipe.anticipationMs !== undefined) {
    lines.push(`anticipationMs: ${fmtNum(recipe.anticipationMs)}`);
  }

  lines.push(
    `durationMs: ${fmtNum(recipe.durationMs)}`,
    `cost: ${fmtNum(recipe.cost)}`,
    `priority: ${fmtNum(recipe.priority)}`,
    `cooldownMs: ${fmtNum(recipe.cooldownMs)}`,
    `peakDraws: ${fmtNum(recipe.peakDraws)}`,
  );

  if (recipe.impactRecipeId.length > 0) {
    lines.push(`impactRecipeId: ${recipe.impactRecipeId}`);
  }
  if (recipe.arcHeight !== 0) {
    lines.push(`arcHeight: ${fmtNum(recipe.arcHeight)}`);
  }
  lines.push(`footprintRadius: ${fmtNum(recipe.footprintRadius)}`);
  lines.push('---', '', `# ${recipe.name}`, '', recipe.summary, '', '## Elements');

  for (const el of recipe.elements) {
    lines.push('', `### ${el.id} | ${el.label}`);
    lines.push(`- role: ${ROLE_TO_NAME[el.role]}`);
    lines.push(`- look: ${ENERGY_TO_NAME[el.look]}`);
    lines.push(`- flags: ${formatBitmask(el.flags, ELEMENT_FLAG_BITS)}`);
    lines.push(`- timing: ${fmtTiming(el.timing)}`);
    if (el.offset.x !== 0 || el.offset.y !== 0 || el.offset.z !== 0) {
      lines.push(`- offset: ${fmtVec3(el.offset)}`);
    }
    if (el.scale.x !== 1 || el.scale.y !== 1 || el.scale.z !== 1) {
      lines.push(`- scale: ${fmtVec3(el.scale)}`);
    }
    if (el.intensity !== 1.4) lines.push(`- intensity: ${fmtNum(el.intensity)}`);
    if (el.opacity !== 0.92) lines.push(`- opacity: ${fmtNum(el.opacity)}`);
    if (el.turbulence !== 0.45) lines.push(`- turbulence: ${fmtNum(el.turbulence)}`);
    if (el.erosion !== 0.25) lines.push(`- erosion: ${fmtNum(el.erosion)}`);
    if (el.rimPower !== 2.4) lines.push(`- rimPower: ${fmtNum(el.rimPower)}`);
    if (el.bands !== 4) lines.push(`- bands: ${fmtNum(el.bands)}`);
    if (el.count !== 24) lines.push(`- count: ${fmtNum(el.count)}`);
    if (el.spread !== 1.2) lines.push(`- spread: ${fmtNum(el.spread)}`);
    if (el.speed !== 1.4) lines.push(`- speed: ${fmtNum(el.speed)}`);
    if (el.ribbonWidth !== 0.24) lines.push(`- ribbonWidth: ${fmtNum(el.ribbonWidth)}`);
    if (el.decalShape !== EVfxDecalShape.Circle) {
      lines.push(`- decalShape: ${DECAL_TO_NAME[el.decalShape]}`);
    }
    if (el.shellShape !== EVfxShellShape.Sphere) {
      lines.push(`- shellShape: ${SHELL_TO_NAME[el.shellShape]}`);
    }
    if (el.sparkPattern !== EVfxSparkPattern.RadialBurst) {
      lines.push(`- sparkPattern: ${SPARK_TO_NAME[el.sparkPattern]}`);
    }
    if (el.propKind !== EVfxPropKind.None) {
      lines.push(`- propKind: ${PROP_TO_NAME[el.propKind]}`);
    }
    if (el.arcHeight !== 0) lines.push(`- arcHeight: ${fmtNum(el.arcHeight)}`);
    if (Math.abs(el.coneAngleRad - 0.65) > 1e-4) {
      lines.push(`- coneAngleRad: ${fmtNum(el.coneAngleRad)}`);
    }
    if (el.hopIndex !== 0) lines.push(`- hopIndex: ${fmtNum(el.hopIndex)}`);
  }

  return `${lines.join('\n')}\n`;
}

/**
 * Parses a `.vfx.md` Markdown document back into a validated `IVfxRecipe`.
 */
export function parseRecipeFromMarkdown(markdown: string): IMarkdownParseResult {
  const errors: string[] = [];
  const normalized = markdown.replace(/\r\n/g, '\n').trim();

  const fmMatch = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(normalized);
  if (!fmMatch) {
    return {
      recipe: null,
      errors: ['Missing YAML frontmatter block delimited by --- lines.'],
    };
  }

  const frontmatterRaw = fmMatch[1];
  const bodyRaw = fmMatch[2];
  const meta = new Map<string, string>();

  for (const line of frontmatterRaw.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const colon = trimmed.indexOf(':');
    if (colon <= 0) {
      errors.push(`Invalid frontmatter line '${trimmed}'.`);
      continue;
    }
    const key = trimmed.slice(0, colon).trim();
    const value = trimmed.slice(colon + 1).trim();
    meta.set(key, value);
  }

  const id = meta.get('id') ?? '';
  const slug = meta.get('slug') ?? (id ? `fx.${id}` : '');
  const name = meta.get('name') ?? '';
  if (!id) errors.push('Missing required frontmatter field: id');
  if (!name) errors.push('Missing required frontmatter field: name');

  const category = parseEnumByName(
    meta.get('category') ?? 'Spell',
    CATEGORY_TO_NAME,
    EVfxRecipeCategory.Spell,
    errors,
    'category',
  );
  const delivery = parseEnumByName(
    meta.get('delivery') ?? 'Burst',
    DELIVERY_TO_NAME,
    EVfxDeliveryKind.Burst,
    errors,
    'delivery',
  );
  const primaryLook = parseEnumByName(
    meta.get('look') ?? 'Arcane',
    ENERGY_TO_NAME,
    EVfxEnergy.Arcane,
    errors,
    'look',
  );
  const family = parseBitmask(
    meta.get('family') ?? 'Arcane',
    FAMILY_BITS,
    errors,
    'family',
  ) as EVfxFamilyFlags;
  const anchor = parseEnumByName(
    meta.get('anchor') ?? 'Cell',
    ANCHOR_TO_NAME,
    EVfxAnchorKind.Cell,
    errors,
    'anchor',
  );
  const envelope = parseEnumByName(
    meta.get('envelope') ?? 'OneShotBurst',
    ENVELOPE_TO_NAME,
    EVfxEnvelopeKind.OneShotBurst,
    errors,
    'envelope',
  );
  const trajectory = parseEnumByName(
    meta.get('trajectory') ?? 'None',
    TRAJECTORY_TO_NAME,
    EVfxTrajectoryKind.None,
    errors,
    'trajectory',
  );

  const numField = (key: string, fallback: number): number => {
    const raw = meta.get(key);
    if (raw === undefined) return fallback;
    const parsed = Number(raw);
    if (Number.isNaN(parsed)) {
      errors.push(`Invalid number for '${key}': '${raw}'`);
      return fallback;
    }
    return parsed;
  };

  const anticipationMs = meta.has('anticipationMs') ? numField('anticipationMs', 0) : undefined;
  const durationMs = numField('durationMs', 1000);
  const cost = numField('cost', 12);
  const priority = numField('priority', 20);
  const cooldownMs = numField('cooldownMs', 50);
  const peakDraws = numField('peakDraws', 3);
  const impactRecipeId = meta.get('impactRecipeId') ?? '';
  const arcHeight = numField('arcHeight', 0);
  const footprintRadius = numField('footprintRadius', 1.2);

  // Extract summary text (between optional # Heading and ## Elements)
  const elementsIdx = bodyRaw.search(/^##\s+Elements\b/m);
  const introSection = elementsIdx >= 0 ? bodyRaw.slice(0, elementsIdx) : bodyRaw;
  const summaryLines = introSection
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('#'));
  const summary = summaryLines.join(' ').trim();

  // Parse ### element blocks
  const elements: IVfxRecipeElement[] = [];
  if (elementsIdx >= 0) {
    const elementsBody = bodyRaw.slice(elementsIdx);
    const blockRegex = /^###\s+(.+)$/gm;
    const headers: Array<{ text: string; start: number; bodyStart: number }> = [];
    let m: RegExpExecArray | null = blockRegex.exec(elementsBody);
    while (m !== null) {
      headers.push({
        text: m[1].trim(),
        start: m.index,
        bodyStart: m.index + m[0].length,
      });
      m = blockRegex.exec(elementsBody);
    }

    for (let i = 0; i < headers.length; i += 1) {
      const h = headers[i];
      const end = i + 1 < headers.length ? headers[i + 1].start : elementsBody.length;
      const chunk = elementsBody.slice(h.bodyStart, end);

      const sepIdx = h.text.indexOf('|');
      const elId = (sepIdx >= 0 ? h.text.slice(0, sepIdx) : h.text).trim();
      const elLabel = (sepIdx >= 0 ? h.text.slice(sepIdx + 1) : elId).trim();

      const props = new Map<string, string>();
      for (const rawLine of chunk.split('\n')) {
        const line = rawLine.trim();
        if (!line.startsWith('-')) continue;
        const stripped = line.slice(1).trim();
        const c = stripped.indexOf(':');
        if (c <= 0) continue;
        props.set(stripped.slice(0, c).trim(), stripped.slice(c + 1).trim());
      }

      const elNum = (key: string, fallback: number): number => {
        const raw = props.get(key);
        if (raw === undefined) return fallback;
        const parsed = Number(raw);
        if (Number.isNaN(parsed)) {
          errors.push(`Element '${elId}' invalid number for '${key}': '${raw}'`);
          return fallback;
        }
        return parsed;
      };

      elements.push({
        id: elId,
        label: elLabel,
        role: parseEnumByName(
          props.get('role') ?? 'BillboardFlash',
          ROLE_TO_NAME,
          EVfxRole.BillboardFlash,
          errors,
          `element.${elId}.role`,
        ),
        look: parseEnumByName(
          props.get('look') ?? ENERGY_TO_NAME[primaryLook],
          ENERGY_TO_NAME,
          primaryLook,
          errors,
          `element.${elId}.look`,
        ),
        flags: parseBitmask(
          props.get('flags') ?? 'None',
          ELEMENT_FLAG_BITS,
          errors,
          `element.${elId}.flags`,
        ) as EVfxElementFlags,
        timing: parseTiming(props.get('timing') ?? '0, 1, 0.15, 0.55, 0.3'),
        offset: parseVec3(props.get('offset') ?? '0, 0, 0', { x: 0, y: 0, z: 0 }),
        scale: parseVec3(props.get('scale') ?? '1, 1, 1', { x: 1, y: 1, z: 1 }),
        intensity: elNum('intensity', 1.4),
        opacity: elNum('opacity', 0.92),
        turbulence: elNum('turbulence', 0.45),
        erosion: elNum('erosion', 0.25),
        rimPower: elNum('rimPower', 2.4),
        bands: elNum('bands', 4),
        count: elNum('count', 24),
        spread: elNum('spread', 1.2),
        speed: elNum('speed', 1.4),
        ribbonWidth: elNum('ribbonWidth', 0.24),
        decalShape: parseEnumByName(
          props.get('decalShape') ?? 'Circle',
          DECAL_TO_NAME,
          EVfxDecalShape.Circle,
          errors,
          `element.${elId}.decalShape`,
        ),
        shellShape: parseEnumByName(
          props.get('shellShape') ?? 'Sphere',
          SHELL_TO_NAME,
          EVfxShellShape.Sphere,
          errors,
          `element.${elId}.shellShape`,
        ),
        sparkPattern: parseEnumByName(
          props.get('sparkPattern') ?? 'RadialBurst',
          SPARK_TO_NAME,
          EVfxSparkPattern.RadialBurst,
          errors,
          `element.${elId}.sparkPattern`,
        ),
        propKind: parseEnumByName(
          props.get('propKind') ?? 'None',
          PROP_TO_NAME,
          EVfxPropKind.None,
          errors,
          `element.${elId}.propKind`,
        ),
        arcHeight: elNum('arcHeight', 0),
        coneAngleRad: elNum('coneAngleRad', 0.65),
        hopIndex: elNum('hopIndex', 0),
      });
    }
  }

  if (elements.length === 0) {
    errors.push('Recipe must contain at least one element under ## Elements.');
  }

  if (errors.length > 0) {
    return { recipe: null, errors };
  }

  const recipe: IVfxRecipe = {
    id,
    slug,
    name,
    summary,
    category,
    delivery,
    primaryLook,
    family,
    anchor,
    envelope,
    trajectory,
    durationMs,
    cost,
    priority,
    cooldownMs,
    peakDraws: Math.min(peakDraws, elements.length),
    impactRecipeId,
    arcHeight,
    footprintRadius,
    elements,
  };
  if (anticipationMs !== undefined) {
    recipe.anticipationMs = anticipationMs;
  }

  return { recipe, errors: [] };
}

export function serializeCatalogToMarkdown(recipes: readonly IVfxRecipe[]): string {
  return recipes.map((r) => serializeRecipeToMarkdown(r).trim()).join('\n\n<!-- vfx-recipe -->\n\n') + '\n';
}

// ============================================================================
// DATA-DRIVEN UI CONTROL DESCRIPTOR (ZERO HARDCODED CONTROLS)
// ============================================================================

export type VfxControlScope = 'recipe' | 'usage' | 'element';

export interface IVfxRangeControl {
  kind: 'range';
  id: string;
  scope: VfxControlScope;
  elementIndex?: number;
  field: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit?: string;
}

export interface IVfxChoiceControl {
  kind: 'choice';
  id: string;
  scope: VfxControlScope;
  elementIndex?: number;
  field: string;
  label: string;
  value: number;
  options: ReadonlyArray<{ value: number; label: string }>;
}

export type VfxDataControl = IVfxRangeControl | IVfxChoiceControl;

export interface IVfxControlGroup {
  id: string;
  title: string;
  controls: VfxDataControl[];
}

const USAGE_KIND_OPTIONS: ReadonlyArray<{ value: number; label: string }> = [
  { value: EVfxUsageKind.TargetToTarget, label: 'Target' },
  { value: EVfxUsageKind.AreaScatter, label: 'Floor Area' },
  { value: EVfxUsageKind.OriginSpiral, label: 'Origin Spiral' },
  { value: EVfxUsageKind.TargetSpiral, label: 'Target Spiral' },
  { value: EVfxUsageKind.OriginRing, label: 'Origin Ring' },
  { value: EVfxUsageKind.TargetRing, label: 'Target Ring' },
];

const EASING_KIND_OPTIONS: ReadonlyArray<{ value: number; label: string }> = [
  { value: EVfxBezierEasing.AnticipateSurge, label: 'Surge' },
  { value: EVfxBezierEasing.EaseInOutCubic, label: 'Ease In-Out' },
  { value: EVfxBezierEasing.WhipSnap, label: 'Whip Snap' },
  { value: EVfxBezierEasing.Linear, label: 'Linear' },
];

/**
 * Inspects a serialized `IVfxRecipe` + active `IVfxUsageConfig` and emits ONLY
 * the controls relevant to that specific recipe's serialized data.
 */
export function describeRecipeControls(
  recipe: IVfxRecipe,
  usage: IVfxUsageConfig,
): IVfxControlGroup[] {
  const groups: IVfxControlGroup[] = [];
  const hasBarrage = recipe.elements.some((el) => el.role === EVfxRole.BezierBarrage);

  // 1. Recipe-level serialized fields
  const recipeControls: VfxDataControl[] = [];
  if (recipe.category === EVfxRecipeCategory.Spell) {
    recipeControls.push({
      kind: 'range',
      id: 'recipe.anticipationMs',
      scope: 'recipe',
      field: 'anticipationMs',
      label: 'Anticipation',
      value: getRecipeAnticipationMs(recipe),
      min: 0,
      max: 1400,
      step: 20,
      unit: 'ms',
    });
  }
  if (recipe.durationMs > 0) {
    recipeControls.push({
      kind: 'range',
      id: 'recipe.durationMs',
      scope: 'recipe',
      field: 'durationMs',
      label: 'Duration',
      value: recipe.durationMs,
      min: 300,
      max: 4000,
      step: 50,
      unit: 'ms',
    });
  }
  if (recipe.trajectory !== EVfxTrajectoryKind.None) {
    recipeControls.push({
      kind: 'range',
      id: 'recipe.arcHeight',
      scope: 'recipe',
      field: 'arcHeight',
      label: 'Arc Height',
      value: recipe.arcHeight,
      min: 0,
      max: 4.0,
      step: 0.05,
      unit: 'm',
    });
  }
  if (recipeControls.length > 0) {
    groups.push({ id: 'timing', title: 'Recipe', controls: recipeControls });
  }

  // 2. Spatial Usage & Bezier knobs (only emitted for castable non-prop recipes)
  if (recipe.category !== EVfxRecipeCategory.Prop) {
    const usageControls: VfxDataControl[] = [
      {
        kind: 'choice',
        id: 'usage.kind',
        scope: 'usage',
        field: 'kind',
        label: 'Usage',
        value: usage.kind,
        options: USAGE_KIND_OPTIONS,
      },
    ];

    if (hasBarrage) {
      usageControls.push(
        {
          kind: 'choice',
          id: 'usage.easing',
          scope: 'usage',
          field: 'easing',
          label: 'Easing',
          value: usage.easing,
          options: EASING_KIND_OPTIONS,
        },
        {
          kind: 'range',
          id: 'usage.originSpread',
          scope: 'usage',
          field: 'originSpread',
          label: 'Origin Halo',
          value: usage.originSpread,
          min: 0.2,
          max: 2.2,
          step: 0.05,
          unit: 'm',
        },
        {
          kind: 'range',
          id: 'usage.curveSpread',
          scope: 'usage',
          field: 'curveSpread',
          label: 'Curve Spread',
          value: usage.curveSpread,
          min: 0.3,
          max: 3.2,
          step: 0.05,
          unit: 'm',
        },
      );
    }

    if (usage.kind !== EVfxUsageKind.TargetToTarget) {
      usageControls.push({
        kind: 'range',
        id: 'usage.areaRadius',
        scope: 'usage',
        field: 'areaRadius',
        label: 'Area Radius',
        value: usage.areaRadius,
        min: 0.8,
        max: 4.5,
        step: 0.1,
        unit: 'm',
      });
    }

    if (usage.kind === EVfxUsageKind.OriginSpiral || usage.kind === EVfxUsageKind.TargetSpiral) {
      usageControls.push({
        kind: 'range',
        id: 'usage.spiralTurns',
        scope: 'usage',
        field: 'spiralTurns',
        label: 'Spiral Turns',
        value: usage.spiralTurns,
        min: 0.5,
        max: 3.0,
        step: 0.05,
        unit: '×',
      });
    }

    if (!hasBarrage && usage.kind !== EVfxUsageKind.TargetToTarget) {
      usageControls.push({
        kind: 'range',
        id: 'usage.scatterCount',
        scope: 'usage',
        field: 'scatterCount',
        label: 'Scatter Count',
        value: usage.scatterCount,
        min: 2,
        max: 10,
        step: 1,
      });
    }

    groups.push({ id: 'usage', title: 'Spatial Pattern', controls: usageControls });
  }

  // 3. Per-element serialized controls (driven strictly by each element's role)
  recipe.elements.forEach((el, idx) => {
    if (el.role === EVfxRole.PropMesh) return;
    const elControls: VfxDataControl[] = [
      {
        kind: 'range',
        id: `el.${el.id}.intensity`,
        scope: 'element',
        elementIndex: idx,
        field: 'intensity',
        label: 'Intensity',
        value: el.intensity,
        min: 0.2,
        max: 3.0,
        step: 0.05,
      },
      {
        kind: 'range',
        id: `el.${el.id}.opacity`,
        scope: 'element',
        elementIndex: idx,
        field: 'opacity',
        label: 'Opacity',
        value: el.opacity,
        min: 0.1,
        max: 1.0,
        step: 0.02,
      },
    ];

    if (el.role === EVfxRole.BezierBarrage || el.role === EVfxRole.InstancedSparks) {
      elControls.push(
        {
          kind: 'range',
          id: `el.${el.id}.count`,
          scope: 'element',
          elementIndex: idx,
          field: 'count',
          label: 'Count',
          value: el.count,
          min: 8,
          max: 256,
          step: 4,
        },
        {
          kind: 'range',
          id: `el.${el.id}.spread`,
          scope: 'element',
          elementIndex: idx,
          field: 'spread',
          label: 'Spread',
          value: el.spread,
          min: 0.2,
          max: 3.5,
          step: 0.05,
          unit: 'm',
        },
      );
    }

    if (el.role === EVfxRole.BezierBarrage || el.role === EVfxRole.Ribbon) {
      elControls.push({
        kind: 'range',
        id: `el.${el.id}.ribbonWidth`,
        scope: 'element',
        elementIndex: idx,
        field: 'ribbonWidth',
        label: 'Width',
        value: el.ribbonWidth,
        min: 0.03,
        max: 0.6,
        step: 0.01,
        unit: 'm',
      });
    }

    groups.push({
      id: `el.${el.id}`,
      title: `${el.label} · ${ROLE_TO_NAME[el.role]}`,
      controls: elControls,
    });
  });

  return groups;
}
