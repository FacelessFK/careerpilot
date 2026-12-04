import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

/** Root of the CareerPilot checkout (packages/cli/{src,dist} -> ../../..). */
export const APP_ROOT = resolve(fileURLToPath(new URL('../../../', import.meta.url)));

/** Absolute path of the built CLI entry script that MCP clients launch. */
export const ENTRY_SCRIPT = resolve(APP_ROOT, 'packages', 'cli', 'dist', 'bin.js');
