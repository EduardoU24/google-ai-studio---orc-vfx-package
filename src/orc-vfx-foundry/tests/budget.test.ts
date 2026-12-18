import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EVfxStealPolicy,
  VfxBudgetManager,
} from '../index';

test('budget manager enforces ceiling and steals oldest instances deterministically', () => {
  const mgr = new VfxBudgetManager({ ceiling: 30, stealPolicy: EVfxStealPolicy.Oldest });

  const r1 = mgr.tryAllocate(
    { id: 1, slug: 'fx.a', cost: 12, priority: 20, bornAt: 1.0, scale: 1, position: { x: 0, y: 0, z: 0 } },
    1.0,
    0,
  );
  const r2 = mgr.tryAllocate(
    { id: 2, slug: 'fx.b', cost: 12, priority: 20, bornAt: 2.0, scale: 1, position: { x: 2, y: 0, z: 0 } },
    2.0,
    0,
  );
  assert.equal(r1.allowed, true);
  assert.equal(r2.allowed, true);
  assert.equal(mgr.getSnapshot().used, 24);

  // Allocating 12 exceeds 30 -> steals id 1 (oldest)
  const r3 = mgr.tryAllocate(
    { id: 3, slug: 'fx.c', cost: 12, priority: 20, bornAt: 3.0, scale: 1, position: { x: 4, y: 0, z: 0 } },
    3.0,
    0,
  );
  assert.equal(r3.allowed, true);
  assert.deepEqual(r3.stolenIds, [1]);
  assert.equal(mgr.getSnapshot().used, 24);
  assert.equal(mgr.getSnapshot().stolenTotal, 1);
});

test('LowestPriority steal policy protects higher-priority persistent effects', () => {
  const mgr = new VfxBudgetManager({ ceiling: 30, stealPolicy: EVfxStealPolicy.LowestPriority });

  mgr.tryAllocate(
    { id: 10, slug: 'fx.aura', cost: 20, priority: 35, bornAt: 1.0, scale: 1, position: { x: 0, y: 0, z: 0 } },
    1.0,
    0,
  );
  mgr.tryAllocate(
    { id: 11, slug: 'fx.burst', cost: 10, priority: 15, bornAt: 2.0, scale: 1, position: { x: 1, y: 0, z: 0 } },
    2.0,
    0,
  );

  // Priority 20 steals id 11 (priority 15) and leaves id 10 (priority 35) untouched
  const res = mgr.tryAllocate(
    { id: 12, slug: 'fx.burst2', cost: 10, priority: 20, bornAt: 3.0, scale: 1, position: { x: 2, y: 0, z: 0 } },
    3.0,
    0,
  );
  assert.equal(res.allowed, true);
  assert.deepEqual(res.stolenIds, [11]);

  // Priority 10 cannot steal priority 35 or 20 -> rejected cleanly
  const blocked = mgr.tryAllocate(
    { id: 13, slug: 'fx.low', cost: 10, priority: 10, bornAt: 4.0, scale: 1, position: { x: 3, y: 0, z: 0 } },
    4.0,
    0,
  );
  assert.equal(blocked.allowed, false);
});

test('cooldown enforcement and clear() reset budget cleanly to zero', () => {
  const mgr = new VfxBudgetManager({ ceiling: 100, stealPolicy: EVfxStealPolicy.None });

  const first = mgr.tryAllocate(
    { id: 1, slug: 'fx.spell.fireball', cost: 16, priority: 25, bornAt: 10.0, scale: 1, position: { x: 0, y: 0, z: 0 } },
    10.0,
    60,
  );
  assert.equal(first.allowed, true);

  // Within 60 ms cooldown -> blocked
  const tooSoon = mgr.tryAllocate(
    { id: 2, slug: 'fx.spell.fireball', cost: 16, priority: 25, bornAt: 10.02, scale: 1, position: { x: 0, y: 0, z: 0 } },
    10.02,
    60,
  );
  assert.equal(tooSoon.allowed, false);
  assert.equal(tooSoon.reason, 'cooldown');

  // After 60 ms -> allowed
  const later = mgr.tryAllocate(
    { id: 3, slug: 'fx.spell.fireball', cost: 16, priority: 25, bornAt: 10.08, scale: 1, position: { x: 0, y: 0, z: 0 } },
    10.08,
    60,
  );
  assert.equal(later.allowed, true);

  mgr.clear();
  const snap = mgr.getSnapshot();
  assert.equal(snap.used, 0);
  assert.equal(snap.activeCount, 0);
});
