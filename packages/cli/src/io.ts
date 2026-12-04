import { createInterface } from 'node:readline/promises';

/** Everything the CLI needs from the outside world, so commands can be tested in-process. */
export interface CliIo {
  out(text: string): void;
  err(text: string): void;
  env: NodeJS.ProcessEnv;
  /** True when both stdin and stdout are terminals (a person is at the keyboard). */
  interactive: boolean;
  /** Asks a question and returns the trimmed answer. Only valid when interactive. */
  ask(question: string): Promise<string>;
}

export function processIo(): CliIo {
  return {
    out: (text) => process.stdout.write(text.endsWith('\n') ? text : text + '\n'),
    err: (text) => process.stderr.write(text.endsWith('\n') ? text : text + '\n'),
    env: process.env,
    interactive: process.stdin.isTTY && process.stdout.isTTY,
    ask: async (question) => {
      const rl = createInterface({ input: process.stdin, output: process.stdout });
      try {
        return (await rl.question(question)).trim();
      } finally {
        rl.close();
      }
    },
  };
}
