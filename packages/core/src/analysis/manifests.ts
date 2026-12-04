import type { DeclaredDependency, Ecosystem, ScannedFile } from './types.js';

/**
 * Parsers for dependency manifests. They read declared dependencies only; nothing is resolved,
 * installed or executed. Every parser tolerates malformed input and returns what it can.
 */

export function basename(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

/** 1-based line of the first line containing needle, or null. */
export function lineOf(content: string, needle: string, from = 0): number | null {
  const index = content.indexOf(needle, from);
  if (index < 0) return null;
  let line = 1;
  for (let i = 0; i < index; i++) if (content.charCodeAt(i) === 10) line++;
  return line;
}

export function lineText(content: string, line: number | null): string | null {
  if (line === null) return null;
  return content.split(/\r?\n/)[line - 1]?.trim() ?? null;
}

function dep(
  ecosystem: Ecosystem,
  name: string,
  version: string | null,
  file: ScannedFile,
  needle: string,
  dev = false,
): DeclaredDependency {
  return {
    ecosystem,
    name,
    version: version?.trim() || null,
    path: file.path,
    line: file.content ? lineOf(file.content, needle) : null,
    dev,
  };
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export interface PackageJsonInfo {
  path: string;
  name: string | null;
  description: string | null;
  workspaces: boolean;
  bin: boolean;
  scripts: Record<string, string>;
}

export function parsePackageJson(file: ScannedFile): {
  deps: DeclaredDependency[];
  info: PackageJsonInfo | null;
} {
  const data = record(safeJson(file.content ?? ''));
  if (Object.keys(data).length === 0) return { deps: [], info: null };
  const deps: DeclaredDependency[] = [];
  const sections: [string, boolean][] = [
    ['dependencies', false],
    ['peerDependencies', false],
    ['optionalDependencies', false],
    ['devDependencies', true],
  ];
  for (const [section, dev] of sections) {
    for (const [name, version] of Object.entries(record(data[section]))) {
      deps.push(
        dep('npm', name, typeof version === 'string' ? version : null, file, `"${name}"`, dev),
      );
    }
  }
  const scripts = Object.fromEntries(
    Object.entries(record(data['scripts'])).filter(
      (e): e is [string, string] => typeof e[1] === 'string',
    ),
  );
  return {
    deps,
    info: {
      path: file.path,
      name: typeof data['name'] === 'string' ? data['name'] : null,
      description: typeof data['description'] === 'string' ? data['description'] : null,
      workspaces: data['workspaces'] !== undefined,
      bin: data['bin'] !== undefined,
      scripts,
    },
  };
}

const PY_NAME = /^\s*([A-Za-z0-9][A-Za-z0-9._-]*)(\[[^\]]*\])?\s*([<>=!~].*)?$/;

export function parseRequirements(file: ScannedFile): DeclaredDependency[] {
  const out: DeclaredDependency[] = [];
  const dev = /dev|test/i.test(basename(file.path));
  (file.content ?? '').split(/\r?\n/).forEach((raw, i) => {
    const line = raw.replace(/#.*/, '').trim();
    if (!line || line.startsWith('-')) return;
    const m = PY_NAME.exec(line);
    if (m?.[1]) {
      out.push({
        ecosystem: 'pypi',
        name: m[1].toLowerCase(),
        version: m[3]?.trim() ?? null,
        path: file.path,
        line: i + 1,
        dev,
      });
    }
  });
  return out;
}

/** Minimal TOML section reader: returns [section, key, value, line] for simple key lines. */
function tomlEntries(
  content: string,
): { section: string; key: string; value: string; line: number }[] {
  const out: { section: string; key: string; value: string; line: number }[] = [];
  let section = '';
  content.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.replace(/\s+#.*$/, '').trim();
    const header = /^\[\[?([^\]]+)\]\]?$/.exec(line);
    if (header?.[1]) {
      section = header[1].trim();
      return;
    }
    const kv = /^("?[A-Za-z0-9_.@/-]+"?)\s*=\s*(.*)$/.exec(line);
    if (kv?.[1])
      out.push({ section, key: kv[1].replace(/"/g, ''), value: kv[2] ?? '', line: i + 1 });
  });
  return out;
}

export function parsePyproject(file: ScannedFile): DeclaredDependency[] {
  const out: DeclaredDependency[] = [];
  const lines = (file.content ?? '').split(/\r?\n/);
  let section = '';
  let collecting: { dev: boolean } | null = null;
  lines.forEach((raw, i) => {
    const line = raw.replace(/\s+#.*$/, '').trim();
    const header = /^\[\[?([^\]]+)\]\]?$/.exec(line);
    if (header?.[1] && !collecting) {
      section = header[1].trim();
      return;
    }
    const push = (text: string, dev: boolean) => {
      for (const item of text.matchAll(/["']([^"']+)["']/g)) {
        const spec = PY_NAME.exec(item[1] ?? '');
        if (spec?.[1]) {
          out.push({
            ecosystem: 'pypi',
            name: spec[1].toLowerCase(),
            version: spec[3]?.trim() ?? null,
            path: file.path,
            line: i + 1,
            dev,
          });
        }
      }
    };
    const closes = (t: string) => t.replace(/"[^"]*"|'[^']*'/g, '').includes(']');
    if (collecting) {
      push(line, collecting.dev);
      if (closes(line)) collecting = null;
      return;
    }
    // PEP 621 and PEP 735: dependencies = [...], optional groups, dependency groups.
    const arr = /^([A-Za-z0-9_-]+)\s*=\s*\[(.*)$/.exec(line);
    const pep621 =
      (section === 'project' && arr?.[1] === 'dependencies') ||
      section === 'project.optional-dependencies' ||
      section === 'dependency-groups';
    if (arr && pep621) {
      const dev = section !== 'project';
      const rest = arr[2] ?? '';
      push(rest, dev);
      if (!closes(rest)) collecting = { dev };
      return;
    }
    // Poetry: [tool.poetry.dependencies] name = "^1.0"
    const kv = /^"?([A-Za-z0-9_.-]+)"?\s*=\s*(.*)$/.exec(line);
    if (
      kv?.[1] &&
      kv[1] !== 'python' &&
      /^tool\.poetry\.(dev-)?dependencies$|^tool\.poetry\.group\.[^.]+\.dependencies$/.test(section)
    ) {
      out.push({
        ecosystem: 'pypi',
        name: kv[1].toLowerCase(),
        version: (kv[2] ?? '').replace(/["']/g, '') || null,
        path: file.path,
        line: i + 1,
        dev: section !== 'tool.poetry.dependencies',
      });
    }
  });
  return out;
}

export function parseGoMod(file: ScannedFile): DeclaredDependency[] {
  const out: DeclaredDependency[] = [];
  let inBlock = false;
  (file.content ?? '').split(/\r?\n/).forEach((raw, i) => {
    const line = raw.replace(/\/\/.*$/, '').trim();
    if (/^require\s*\($/.test(line)) return void (inBlock = true);
    if (inBlock && line === ')') return void (inBlock = false);
    const m = inBlock ? /^(\S+)\s+(\S+)/.exec(line) : /^require\s+(\S+)\s+(\S+)/.exec(line);
    if (m?.[1]) {
      out.push({
        ecosystem: 'go',
        name: m[1],
        version: m[2] ?? null,
        path: file.path,
        line: i + 1,
        dev: false,
      });
    }
  });
  return out;
}

export function parseCargoToml(file: ScannedFile): DeclaredDependency[] {
  return tomlEntries(file.content ?? '')
    .filter((e) => /^(dev-|build-)?dependencies$|^target\..*dependencies$/.test(e.section))
    .map((e) => ({
      ecosystem: 'cargo' as const,
      name: e.key,
      version: /"([^"]+)"/.exec(e.value)?.[1] ?? null,
      path: file.path,
      line: e.line,
      dev: e.section.startsWith('dev-'),
    }));
}

export function parsePomXml(file: ScannedFile): DeclaredDependency[] {
  const content = file.content ?? '';
  const out: DeclaredDependency[] = [];
  for (const m of content.matchAll(/<dependency>([\s\S]*?)<\/dependency>/g)) {
    const body = m[1] ?? '';
    const group = /<groupId>\s*([^<\s]+)\s*<\/groupId>/.exec(body)?.[1];
    const artifact = /<artifactId>\s*([^<\s]+)\s*<\/artifactId>/.exec(body)?.[1];
    if (!group || !artifact) continue;
    const version = /<version>\s*([^<\s]+)\s*<\/version>/.exec(body)?.[1] ?? null;
    const scope = /<scope>\s*([^<\s]+)\s*<\/scope>/.exec(body)?.[1];
    out.push({
      ecosystem: 'maven',
      name: `${group}:${artifact}`,
      version,
      path: file.path,
      line: lineOf(content, `<artifactId>${artifact}</artifactId>`, m.index),
      dev: scope === 'test',
    });
  }
  return out;
}

export function parseGradle(file: ScannedFile): DeclaredDependency[] {
  const out: DeclaredDependency[] = [];
  (file.content ?? '').split(/\r?\n/).forEach((raw, i) => {
    const m =
      /^\s*(implementation|api|compileOnly|runtimeOnly|testImplementation|testRuntimeOnly|kapt|ksp|annotationProcessor)\s*\(?\s*["']([^:"']+):([^:"']+)(?::([^"']+))?["']/.exec(
        raw,
      );
    if (m?.[2] && m[3]) {
      out.push({
        ecosystem: 'gradle',
        name: `${m[2]}:${m[3]}`,
        version: m[4] ?? null,
        path: file.path,
        line: i + 1,
        dev: (m[1] ?? '').startsWith('test'),
      });
    }
  });
  return out;
}

export function parseComposerJson(file: ScannedFile): DeclaredDependency[] {
  const data = record(safeJson(file.content ?? ''));
  const out: DeclaredDependency[] = [];
  for (const [section, dev] of [
    ['require', false],
    ['require-dev', true],
  ] as const) {
    for (const [name, version] of Object.entries(record(data[section]))) {
      if (name === 'php' || name.startsWith('ext-')) continue;
      out.push(
        dep('composer', name, typeof version === 'string' ? version : null, file, `"${name}"`, dev),
      );
    }
  }
  return out;
}

export function parseGemfile(file: ScannedFile): DeclaredDependency[] {
  const out: DeclaredDependency[] = [];
  let group = false;
  (file.content ?? '').split(/\r?\n/).forEach((raw, i) => {
    if (/^\s*group\s+.*(:test|:development)/.test(raw)) group = true;
    if (/^\s*end\s*$/.test(raw)) group = false;
    const m = /^\s*gem\s+["']([^"']+)["'](?:\s*,\s*["']([^"']+)["'])?/.exec(raw);
    if (m?.[1]) {
      out.push({
        ecosystem: 'rubygems',
        name: m[1],
        version: m[2] ?? null,
        path: file.path,
        line: i + 1,
        dev: group,
      });
    }
  });
  return out;
}

export function parseCsproj(file: ScannedFile): DeclaredDependency[] {
  const content = file.content ?? '';
  const out: DeclaredDependency[] = [];
  for (const m of content.matchAll(
    /<PackageReference\s+Include="([^"]+)"(?:\s+Version="([^"]*)")?/g,
  )) {
    if (!m[1]) continue;
    out.push({
      ecosystem: 'nuget',
      name: m[1],
      version: m[2] ?? null,
      path: file.path,
      line: lineOf(content, m[0]),
      dev: /test|xunit|nunit|mstest|moq/i.test(m[1]),
    });
  }
  return out;
}

export function parsePubspec(file: ScannedFile): DeclaredDependency[] {
  const out: DeclaredDependency[] = [];
  let section: string | null = null;
  (file.content ?? '').split(/\r?\n/).forEach((raw, i) => {
    const top = /^([A-Za-z_]+):\s*$/.exec(raw);
    if (top?.[1]) {
      section = top[1];
      return;
    }
    if (/^\S/.test(raw)) section = null;
    if (section !== 'dependencies' && section !== 'dev_dependencies') return;
    const m = /^ {2}([A-Za-z0-9_]+):\s*(.*)$/.exec(raw);
    if (m?.[1]) {
      out.push({
        ecosystem: 'pub',
        name: m[1],
        version: m[2]?.trim() || null,
        path: file.path,
        line: i + 1,
        dev: section === 'dev_dependencies',
      });
    }
  });
  return out;
}

/** Parses every recognised manifest in the scanned files. */
export function declaredDependencies(files: readonly ScannedFile[]): {
  deps: DeclaredDependency[];
  packageJsons: PackageJsonInfo[];
} {
  const deps: DeclaredDependency[] = [];
  const packageJsons: PackageJsonInfo[] = [];
  for (const file of files) {
    if (file.content === null) continue;
    const name = basename(file.path).toLowerCase();
    if (name === 'package.json') {
      const parsed = parsePackageJson(file);
      deps.push(...parsed.deps);
      if (parsed.info) packageJsons.push(parsed.info);
    } else if (/^requirements.*\.txt$/.test(name)) deps.push(...parseRequirements(file));
    else if (name === 'pyproject.toml') deps.push(...parsePyproject(file));
    else if (name === 'go.mod') deps.push(...parseGoMod(file));
    else if (name === 'cargo.toml') deps.push(...parseCargoToml(file));
    else if (name === 'pom.xml') deps.push(...parsePomXml(file));
    else if (name === 'build.gradle' || name === 'build.gradle.kts')
      deps.push(...parseGradle(file));
    else if (name === 'composer.json') deps.push(...parseComposerJson(file));
    else if (name === 'gemfile') deps.push(...parseGemfile(file));
    else if (name.endsWith('.csproj') || name.endsWith('.fsproj')) deps.push(...parseCsproj(file));
    else if (name === 'pubspec.yaml') deps.push(...parsePubspec(file));
  }
  return { deps, packageJsons };
}
