// Removes build output so the next build starts fresh. Never touches user data.
import { rmSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

for (const pkg of readdirSync('packages')) {
  rmSync(join('packages', pkg, 'dist'), { recursive: true, force: true });
  for (const f of readdirSync(join('packages', pkg))) {
    if (f.endsWith('.tsbuildinfo')) rmSync(join('packages', pkg, f), { force: true });
  }
}
