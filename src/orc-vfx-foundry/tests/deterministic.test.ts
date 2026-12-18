import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  EVfxBezierEasing,
  EVfxUsageKind,
  createDefaultUsage,
} from '../contracts/types';
import {
  cubicBezierPointAt,
  cubicBezierTangentAt,
  evaluateBezierEasingAt,
  evaluateUsageEndpointsAt,
} from '../nodes/bezier';
import {
  normalizedAgeAt,
  pcgHash,
  seededUnitAt,
  seededVariationAt,
  stageEnvelopeAt,
} from '../nodes/envelope';

test('PCG hash and seeded variations are strictly deterministic across repeated runs', () => {
  const a1 = pcgHash(424242);
  const a2 = pcgHash(424242);
  assert.equal(a1, a2);
  assert.notEqual(pcgHash(424242), pcgHash(424243));

  for (let i = 0; i < 20; i += 1) {
    const u1 = seededUnitAt(9001, i);
    const u2 = seededUnitAt(9001, i);
    assert.equal(u1, u2);
    assert.ok(u1 >= 0 && u1 <= 1);

    const v = seededVariationAt(9001, i, -2.5, 4.5);
    assert.ok(v >= -2.5 && v <= 4.5);
  }
});

test('cubic Bezier curves and all 4 traversal easings satisfy endpoint and monotonicity invariants', () => {
  const p0 = { x: -2, y: 1.2, z: 1 };
  const p1 = { x: -0.6, y: 3.4, z: 2.3 };
  const p2 = { x: 1.1, y: 2.9, z: -1.6 };
  const p3 = { x: 2.5, y: 0.4, z: -0.8 };

  const start = cubicBezierPointAt(p0, p1, p2, p3, 0);
  const end = cubicBezierPointAt(p0, p1, p2, p3, 1);
  assert.ok(Math.abs(start.x - p0.x) < 1e-6 && Math.abs(start.y - p0.y) < 1e-6);
  assert.ok(Math.abs(end.x - p3.x) < 1e-6 && Math.abs(end.z - p3.z) < 1e-6);

  const tanStart = cubicBezierTangentAt(p0, p1, p2, p3, 0);
  assert.ok(Math.abs(tanStart.x - 3 * (p1.x - p0.x)) < 1e-5);

  const easings = [
    EVfxBezierEasing.EaseInOutCubic,
    EVfxBezierEasing.AnticipateSurge,
    EVfxBezierEasing.WhipSnap,
    EVfxBezierEasing.Linear,
  ];
  for (const mode of easings) {
    assert.ok(Math.abs(evaluateBezierEasingAt(0, mode)) < 1e-6);
    assert.ok(Math.abs(evaluateBezierEasingAt(1, mode) - 1) < 1e-6);
    let prev = -1;
    for (let s = 0; s <= 20; s += 1) {
      const val = evaluateBezierEasingAt(s / 20, mode);
      assert.ok(val >= prev - 1e-6, `Easing ${mode} must be monotonically non-decreasing`);
      prev = val;
    }
  }
});

test('usage endpoint generator is deterministic and respects floor area, spiral, and ring geometry', () => {
  const origin = { x: -2, y: 0, z: 1 };
  const target = { x: 2, y: 0, z: -1 };
  const usage = createDefaultUsage(EVfxUsageKind.AreaScatter);
  usage.areaRadius = 2.4;

  // Deterministic repeatability + bounded inside areaRadius disk on floor
  for (let i = 0; i < 24; i += 1) {
    const a = evaluateUsageEndpointsAt(origin, target, usage, i, 24, 5150);
    const b = evaluateUsageEndpointsAt(origin, target, usage, i, 24, 5150);
    assert.deepEqual(a, b);
    const dx = a.target.x - target.x;
    const dz = a.target.z - target.z;
    const dist = Math.hypot(dx, dz);
    assert.ok(dist <= usage.areaRadius + 1e-5, `AreaScatter point exceeded areaRadius (${dist})`);
  }

  // OriginSpiral and OriginRing center around origin rather than target
  for (const kind of [EVfxUsageKind.OriginSpiral, EVfxUsageKind.OriginRing]) {
    const cfg = createDefaultUsage(kind);
    cfg.areaRadius = 2.0;
    const sample = evaluateUsageEndpointsAt(origin, target, cfg, 3, 8, 77);
    const distFromOrigin = Math.hypot(sample.target.x - origin.x, sample.target.z - origin.z);
    assert.ok(distFromOrigin <= cfg.areaRadius * 1.4, `Origin pattern stayed near origin`);
  }
});

test('normalizedAgeAt and stageEnvelopeAt honor playback rate and looping invariants', () => {
  const life = { bornAt: 2.0, duration: 1.0, fadeIn: 0.2, hold: 0.5, fadeOut: 0.3, looping: false };

  // Before birth -> age 0, envelope 0
  assert.equal(normalizedAgeAt(1.5, 1.0, life), 0);
  assert.equal(stageEnvelopeAt(0, life.fadeIn, life.hold, life.fadeOut, false), 0);

  // Mid-hold at 1x speed (seconds = 2.5 -> age = 0.5 -> envelope = 1)
  const age1x = normalizedAgeAt(2.5, 1.0, life);
  assert.ok(Math.abs(age1x - 0.5) < 1e-6);
  assert.equal(stageEnvelopeAt(age1x, life.fadeIn, life.hold, life.fadeOut, false), 1);

  // At 2x playback rate, same normalized age 0.5 occurs at seconds = 2.25 with identical envelope value
  const age2x = normalizedAgeAt(2.25, 2.0, life);
  assert.ok(Math.abs(age2x - 0.5) < 1e-6);
  assert.equal(
    stageEnvelopeAt(age2x, life.fadeIn, life.hold, life.fadeOut, false),
    stageEnvelopeAt(age1x, life.fadeIn, life.hold, life.fadeOut, false),
  );

  // Looping wraps smoothly and preserves envelope == 1 for late joiners
  const loopLife = { ...life, looping: true };
  const lateAge = normalizedAgeAt(100.25, 1.0, loopLife);
  assert.ok(Math.abs(lateAge - 0.25) < 1e-6);
  assert.equal(stageEnvelopeAt(lateAge, 0.1, 0.8, 0.1, true), 1);
});

test('package source forbids Math.random, Date.now, performance.now, ShaderMaterial, Three time, casts, and React/DOM', () => {
  const pkgRoot = path.resolve(process.cwd(), 'src/orc-vfx-foundry');
  const checkDirs = ['contracts', 'data', 'nodes', 'runtime'];

  const forbiddenPatterns: Array<{ name: string; regex: RegExp }> = [
    { name: 'Math.random', regex: /\bMath\.random\b/ },
    { name: 'Date.now', regex: /\bDate\.now\b/ },
    { name: 'performance.now', regex: /\bperformance\.now\b/ },
    { name: 'ShaderMaterial', regex: /\bShaderMaterial\b/ },
    { name: 'onBeforeCompile', regex: /\bonBeforeCompile\b/ },
    { name: 'as any', regex: /\bas\s+any\b/ },
    { name: 'as unknown', regex: /\bas\s+unknown\b/ },
    { name: 'React import', regex: /from\s+['"]react['"]/ },
    { name: 'window/document', regex: /\b(window|document)\./ },
    { name: 'Three built-in time node import', regex: /import\s+\{[^}]*\btime\b[^}]*\}\s+from\s+['"]three\/tsl['"]/ },
  ];

  for (const dir of checkDirs) {
    const fullDir = path.join(pkgRoot, dir);
    const files = fs.readdirSync(fullDir).filter((f) => f.endsWith('.ts'));
    for (const file of files) {
      const content = fs.readFileSync(path.join(fullDir, file), 'utf8');
      for (const rule of forbiddenPatterns) {
        assert.ok(
          !rule.regex.test(content),
          `Forbidden pattern '${rule.name}' found in ${dir}/${file}`,
        );
      }
      // contracts/** and data/** must never import Three
      if (dir === 'contracts' || dir === 'data') {
        assert.ok(
          !/from\s+['"]three/.test(content),
          `Architecture boundary violation: ${dir}/${file} imports three`,
        );
      }
    }
  }
});
