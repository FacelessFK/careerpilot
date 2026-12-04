import type { LanguageStat, ScannedFile } from './types.js';

interface LanguageDef {
  name: string;
  skillId: string | null;
  extensions: readonly string[];
  /** Markup, styles and data count towards the listing but are not programming languages. */
  code: boolean;
}

const L = (
  name: string,
  skillId: string | null,
  extensions: string[],
  code = true,
): LanguageDef => ({
  name,
  skillId,
  extensions,
  code,
});

export const LANGUAGES: readonly LanguageDef[] = [
  L('TypeScript', 'typescript', ['.ts', '.tsx', '.mts', '.cts']),
  L('JavaScript', 'javascript', ['.js', '.jsx', '.mjs', '.cjs']),
  L('Python', 'python', ['.py', '.pyi']),
  L('Go', 'go', ['.go']),
  L('Java', 'java', ['.java']),
  L('Kotlin', 'kotlin', ['.kt', '.kts']),
  L('C#', 'csharp', ['.cs']),
  L('C++', 'cpp', ['.cpp', '.cc', '.cxx', '.hpp', '.hh', '.hxx']),
  L('C', 'c', ['.c', '.h']),
  L('Rust', 'rust', ['.rs']),
  L('PHP', 'php', ['.php']),
  L('Ruby', 'ruby', ['.rb']),
  L('Swift', 'swift', ['.swift']),
  L('Dart', 'dart', ['.dart']),
  L('Scala', 'custom:scala', ['.scala']),
  L('Elixir', 'custom:elixir', ['.ex', '.exs']),
  L('Lua', 'custom:lua', ['.lua']),
  L('R', 'custom:r', ['.r']),
  L('SQL', 'sql', ['.sql']),
  L('Shell', 'bash', ['.sh', '.bash', '.zsh']),
  L('PowerShell', 'custom:powershell', ['.ps1', '.psm1']),
  L('Vue', 'vue', ['.vue']),
  L('Svelte', 'svelte', ['.svelte']),
  L('HTML', null, ['.html', '.htm'], false),
  L('CSS', null, ['.css', '.scss', '.sass', '.less'], false),
];

const BY_EXTENSION: ReadonlyMap<string, LanguageDef> = new Map(
  LANGUAGES.flatMap((l) => l.extensions.map((e) => [e, l] as const)),
);

export function extensionOf(path: string): string {
  const base = path.slice(path.lastIndexOf('/') + 1).toLowerCase();
  const dot = base.lastIndexOf('.');
  return dot > 0 ? base.slice(dot) : '';
}

export function languageOf(path: string): LanguageDef | undefined {
  const lower = path.toLowerCase();
  // Generated or bundled files say nothing about what the developer wrote.
  if (/\.min\.(js|css)$/.test(lower) || /\.d\.ts$/.test(lower) || /(^|\/)generated\//.test(lower)) {
    return undefined;
  }
  return BY_EXTENSION.get(extensionOf(path));
}

/** Language statistics from file extensions. Shares are computed over code files only. */
export function languageStats(files: readonly ScannedFile[]): LanguageStat[] {
  const stats = new Map<string, LanguageStat & { code: boolean }>();
  for (const file of files) {
    const lang = languageOf(file.path);
    if (!lang) continue;
    const stat = stats.get(lang.name) ?? {
      language: lang.name,
      skillId: lang.skillId,
      files: 0,
      bytes: 0,
      share: 0,
      code: lang.code,
    };
    stat.files++;
    stat.bytes += file.size;
    stats.set(lang.name, stat);
  }
  const codeBytes = [...stats.values()].filter((s) => s.code).reduce((n, s) => n + s.bytes, 0);
  return [...stats.values()]
    .map(({ code, ...s }) => ({
      ...s,
      share: code && codeBytes > 0 ? Math.round((s.bytes / codeBytes) * 1000) / 1000 : 0,
    }))
    .sort((a, b) => b.bytes - a.bytes);
}
