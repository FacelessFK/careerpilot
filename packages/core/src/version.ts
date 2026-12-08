/** Application version. Kept in sync with the package manifests by a unit test. */
export const APP_VERSION = '0.3.0';

/** Minimum supported Node.js version (node:sqlite is a release candidate from here). */
export const MIN_NODE_VERSION = '24.15.0';

/** Version of the export bundle format. Bump on any incompatible change to the bundle layout. */
export const EXPORT_FORMAT_VERSION = 1;

/** Parses "v24.15.0" or "24.15.0" into numeric parts. Returns undefined for anything else. */
export function parseVersion(text: string): [number, number, number] | undefined {
  const match = /^v?(\d+)\.(\d+)\.(\d+)/.exec(text.trim());
  if (!match) return undefined;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

export function compareVersions(a: string, b: string): number {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  if (!pa || !pb) throw new TypeError(`Cannot compare versions "${a}" and "${b}"`);
  for (let i = 0; i < 3; i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

export function isSupportedNodeVersion(version: string): boolean {
  return parseVersion(version) !== undefined && compareVersions(version, MIN_NODE_VERSION) >= 0;
}
