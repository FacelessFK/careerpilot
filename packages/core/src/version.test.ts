import { describe, expect, it } from 'vitest';
import { compareVersions, isSupportedNodeVersion, parseVersion } from './version.js';

describe('versions', () => {
  it('parses and compares semantic versions', () => {
    expect(parseVersion('v24.15.0')).toEqual([24, 15, 0]);
    expect(parseVersion('banana')).toBeUndefined();
    expect(compareVersions('24.15.0', '24.9.9')).toBeGreaterThan(0);
    expect(compareVersions('v26.0.0', '24.15.0')).toBeGreaterThan(0);
  });

  it('requires Node.js 24.15.0 or later', () => {
    expect(isSupportedNodeVersion('v24.15.0')).toBe(true);
    expect(isSupportedNodeVersion('v24.14.1')).toBe(false);
    expect(isSupportedNodeVersion('v22.23.0')).toBe(false);
    expect(isSupportedNodeVersion('v26.1.0')).toBe(true);
  });
});
