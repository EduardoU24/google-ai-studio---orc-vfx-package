/**
 * Pure deterministic policy for WebGPU device-loss recovery.
 * Enforces pure WebGPU execution (never downgrades to WebGL).
 */

export type DeviceRecoveryAction = 'ignore' | 'recover-webgpu' | 'fail';

export interface IDeviceLossContext {
  /** Whether the stage controller is already disposed. */
  disposed: boolean;
  /** Whether the page/iframe is actively unloading (`pagehide` / `beforeunload`). */
  unloading: boolean;
  /** Whether the event came from the currently active renderer instance. */
  isActiveRenderer: boolean;
  /** Reported loss reason (`'destroyed'` for intentional teardown, `'unknown'` or `null` otherwise). */
  reason?: string | null;
  /** Total number of unexpected WebGPU device losses handled so far (including this one, >= 1). */
  lossCount: number;
  /** Maximum automatic WebGPU recovery attempts before showing an error state. */
  maxRecoveries?: number;
}

/**
 * Decides how the stage should respond to a Three.js WebGPU `onDeviceLost` callback:
 *  - Ignores intentional destruction, unloading frames, disposed controllers, and stale renderers.
 *  - Recovers cleanly by re-acquiring a fresh WebGPU adapter and device up to `maxRecoveries`.
 *  - Never falls back to WebGL.
 */
export function decideDeviceRecovery(ctx: IDeviceLossContext): DeviceRecoveryAction {
  if (ctx.disposed || ctx.unloading || !ctx.isActiveRenderer) {
    return 'ignore';
  }
  if (ctx.reason === 'destroyed') {
    return 'ignore';
  }

  const maxRecoveries = ctx.maxRecoveries ?? 3;
  if (ctx.lossCount > maxRecoveries) {
    return 'fail';
  }

  return 'recover-webgpu';
}

/**
 * Progressive stabilization delay (ms) before re-acquiring a fresh WebGPU device.
 */
export function getWebGpuRecoveryDelayMs(lossCount: number): number {
  const attempt = Math.max(1, Math.floor(lossCount));
  if (attempt === 1) return 180;
  if (attempt === 2) return 450;
  return 900;
}
