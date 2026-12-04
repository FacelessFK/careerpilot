import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { CliIo } from './io.js';
import { runCli } from './program.js';

export interface TestCli {
  home: string;
  root: string;
  run(...args: string[]): Promise<{ code: number; out: string; err: string }>;
  answers: string[];
  interactive: boolean;
  /** Simulates running under CI (forces non-interactive setup). */
  ci: boolean;
  cleanup(): void;
}

/** Runs the CLI in-process against a throwaway CAREERPILOT_HOME. */
export function testCli(): TestCli {
  const root = mkdtempSync(join(tmpdir(), 'cp cli تست '));
  const home = join(root, 'data');
  const state: TestCli = {
    home,
    root,
    answers: [],
    interactive: false,
    ci: true,
    cleanup: () => rmSync(root, { recursive: true, force: true }),
    run: async (...args) => {
      let out = '';
      let err = '';
      const io: CliIo = {
        out: (t) => (out += t + '\n'),
        err: (t) => (err += t + '\n'),
        // A fake home outside the temp folder: on Windows the temp folder lives under
        // AppData, which the project policy rightly refuses inside a real home.
        env: {
          CAREERPILOT_HOME: home,
          HOME: join(root, 'home'),
          USERPROFILE: join(root, 'home'),
          PATH: '',
          ...(state.ci ? { CI: '1' } : {}),
        },
        interactive: state.interactive,
        ask: (q) => {
          out += q;
          return Promise.resolve(state.answers.shift() ?? '');
        },
      };
      const code = await runCli(args, io);
      return { code, out, err };
    },
  };
  return state;
}
