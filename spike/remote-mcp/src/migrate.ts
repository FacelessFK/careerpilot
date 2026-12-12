import { getMigrations } from 'better-auth/db/migration';
import { auth } from './auth.js';
const { runMigrations, toBeCreated, toBeAdded } = await getMigrations(auth.options);
console.log('tables to create:', toBeCreated.map((t) => t.table).join(', '), '| to add:', toBeAdded.length);
await runMigrations();
console.log('migrated');
