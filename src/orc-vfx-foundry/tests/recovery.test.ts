import test from 'node:test';
import assert from 'node:assert/strict';
import { decideDeviceRecovery, getWebGpuRecoveryDelayMs } from '../showcase/deviceRecovery';

test('ignores WebGPU device loss when disposed, unloading, stale, or intentionally destroyed', () => {
  assert.equal(
    decideDeviceRecovery({
      disposed: true,
      unloading: false,
      isActiveRenderer: true,
      reason: 'unknown',
      lossCount: 1,
    }),
    'ignore',
  );

  assert.equal(
    decideDeviceRecovery({
      disposed: false,
      unloading: true,
      isActiveRenderer: true,
      reason: 'unknown',
      lossCount: 1,
    }),
    'ignore',
  );

  assert.equal(
    decideDeviceRecovery({
      disposed: false,
      unloading: false,
      isActiveRenderer: false,
      reason: 'unknown',
      lossCount: 1,
    }),
    'ignore',
  );

  assert.equal(
    decideDeviceRecovery({
      disposed: false,
      unloading: false,
      isActiveRenderer: true,
      reason: 'destroyed',
      lossCount: 1,
    }),
    'ignore',
  );
});

test('recovers strictly with WebGPU up to maxRecoveries and uses progressive backoff', () => {
  assert.equal(
    decideDeviceRecovery({
      disposed: false,
      unloading: false,
      isActiveRenderer: true,
      reason: 'unknown',
      lossCount: 1,
    }),
    'recover-webgpu',
  );

  assert.equal(
    decideDeviceRecovery({
      disposed: false,
      unloading: false,
      isActiveRenderer: true,
      reason: 'unknown',
      lossCount: 3,
      maxRecoveries: 3,
    }),
    'recover-webgpu',
  );

  assert.equal(
    decideDeviceRecovery({
      disposed: false,
      unloading: false,
      isActiveRenderer: true,
      reason: 'unknown',
      lossCount: 4,
      maxRecoveries: 3,
    }),
    'fail',
  );

  assert.ok(getWebGpuRecoveryDelayMs(1) < getWebGpuRecoveryDelayMs(2));
  assert.ok(getWebGpuRecoveryDelayMs(2) < getWebGpuRecoveryDelayMs(3));
});
