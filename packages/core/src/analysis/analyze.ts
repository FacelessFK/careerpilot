import { resolveSkill } from '../skills.js';
import type { ConfidenceLevel, EvidenceBasis } from '../evidence/model.js';
import { languageOf, languageStats } from './languages.js';
import {
  basename,
  declaredDependencies,
  lineOf,
  lineText,
  type PackageJsonInfo,
} from './manifests.js';
import {
  DOC_MENTION_NAMES,
  KNOWN_IMAGES,
  knownPackageFor,
  type KnownPackage,
} from './technologies.js';
import type {
  DeclaredDependency,
  Ecosystem,
  Finding,
  FindingCategory,
  FindingEvidence,
  GitSummary,
  ProjectAnalysis,
  ScannedFile,
} from './types.js';

export interface AnalyzeInput {
  files: readonly ScannedFile[];
  git: GitSummary | null;
}

const MAX_EVIDENCE_PER_FINDING = 5;
const MAX_DEPENDENCIES_LISTED = 1000;

/** Paths whose content usually does not describe the project itself. */
const PERIPHERAL =
  /(^|\/)(examples?|samples?|fixtures?|templates?|docs?|demo|test-data|testdata|__fixtures__)\//i;

const TEST_FILE = [
  /(^|\/)(__tests__|tests?|spec|specs)\//i,
  /\.(test|spec)\.[cm]?[jt]sx?$/i,
  /_test\.go$/,
  /(^|\/)test_[^/]+\.py$|_test\.py$/,
  /(Test|Tests|IT)\.(java|kt|cs)$/,
  /_spec\.rb$/,
  /_test\.dart$/,
];

export function isTestFile(path: string): boolean {
  return TEST_FILE.some((re) => re.test(path));
}

const rank: Record<ConfidenceLevel, number> = { high: 2, medium: 1, low: 0 };
const basisRank: Record<EvidenceBasis, number> = { observed: 2, inferred: 1, unsupported: 0 };

function clip(text: string | null, max = 200): string | null {
  if (!text) return null;
  const t = text.trim();
  return t.length > max ? t.slice(0, max - 1) + '…' : t;
}

function ev(
  path: string,
  line: number | null,
  excerpt: string | null,
  reference: string | null = null,
): FindingEvidence {
  return { path, line, excerpt: clip(excerpt), reference };
}

class FindingSet {
  private readonly map = new Map<string, Finding>();

  add(f: Finding): void {
    const existing = this.map.get(f.key);
    if (!existing) {
      this.map.set(f.key, { ...f, evidence: f.evidence.slice(0, MAX_EVIDENCE_PER_FINDING) });
      return;
    }
    // Merge: the strongest basis and confidence win; summaries accumulate.
    const stronger =
      basisRank[f.basis] > basisRank[existing.basis] ||
      (basisRank[f.basis] === basisRank[existing.basis] &&
        rank[f.confidence] > rank[existing.confidence]);
    const evidence = [...existing.evidence];
    for (const e of f.evidence) {
      if (evidence.length >= MAX_EVIDENCE_PER_FINDING) break;
      if (!evidence.some((x) => x.path === e.path && x.line === e.line)) evidence.push(e);
    }
    this.map.set(f.key, {
      ...existing,
      basis: stronger ? f.basis : existing.basis,
      confidence: stronger ? f.confidence : existing.confidence,
      summary: stronger ? `${f.summary} ${existing.summary}` : `${existing.summary} ${f.summary}`,
      evidence,
    });
  }

  has(key: string): boolean {
    return this.map.has(key);
  }

  hasSkill(skillId: string): boolean {
    return [...this.map.values()].some((f) => f.skillId === skillId);
  }

  list(): Finding[] {
    const order: FindingCategory[] = [
      'language',
      'framework',
      'database',
      'messaging',
      'api',
      'library',
      'cloud',
      'infrastructure',
      'ci_cd',
      'deployment',
      'testing',
      'architecture',
      'functionality',
      'contribution',
    ];
    return [...this.map.values()].sort(
      (a, b) =>
        order.indexOf(a.category) - order.indexOf(b.category) ||
        basisRank[b.basis] - basisRank[a.basis] ||
        rank[b.confidence] - rank[a.confidence] ||
        a.name.localeCompare(b.name),
    );
  }
}

interface ImportHit {
  path: string;
  line: number;
  excerpt: string;
}

/** Import roots found in source files, per ecosystem. */
function collectImports(files: readonly ScannedFile[]): Map<string, ImportHit> {
  const hits = new Map<string, ImportHit>();
  const record = (key: string, file: ScannedFile, index: number) => {
    if (hits.has(key) || !file.content) return;
    const line = lineOfIndex(file.content, index);
    hits.set(key, { path: file.path, line, excerpt: lineText(file.content, line) ?? '' });
  };
  for (const file of files) {
    const content = file.content;
    if (!content) continue;
    const lower = file.path.toLowerCase();
    if (/\.(m|c)?[jt]sx?$|\.vue$|\.svelte$/.test(lower)) {
      for (const m of content.matchAll(
        /(?:\bfrom\s*|\bimport\s*\(\s*|\brequire\s*\(\s*|^\s*import\s+)['"]((?:@[\w.-]+\/)?[\w.-]+)(?:\/[^'"]*)?['"]/gm,
      )) {
        if (m[1]) record(`npm:${m[1]}`, file, m.index);
      }
    } else if (lower.endsWith('.py')) {
      for (const m of content.matchAll(
        /^\s*(?:from\s+([A-Za-z_][\w]*)[\w.]*\s+import|import\s+([A-Za-z_][\w]*))/gm,
      )) {
        const root = m[1] ?? m[2];
        if (root) record(`pypi:${root}`, file, m.index);
      }
    } else if (lower.endsWith('.go')) {
      for (const m of content.matchAll(/"([a-z0-9.-]+\.[a-z]+\/[^"\s]+)"/g)) {
        if (m[1]) record(`go:${m[1]}`, file, m.index);
      }
    }
  }
  return hits;
}

function lineOfIndex(content: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index && i < content.length; i++) if (content.charCodeAt(i) === 10) line++;
  return line;
}

function importEvidence(
  pkg: KnownPackage,
  deps: DeclaredDependency[],
  imports: Map<string, ImportHit>,
): ImportHit | undefined {
  if (pkg.ecosystem === 'go') {
    const prefixes = pkg.modules ?? deps.map((d) => d.name);
    for (const [key, hit] of imports) {
      if (!key.startsWith('go:')) continue;
      const path = key.slice(3);
      if (prefixes.some((p) => path === p || path.startsWith(p.replace(/\*$/, '')))) return hit;
    }
    return undefined;
  }
  if (pkg.ecosystem !== 'npm' && pkg.ecosystem !== 'pypi') return undefined;
  const roots = pkg.modules ?? deps.map((d) => d.name);
  for (const root of roots) {
    const hit = imports.get(`${pkg.ecosystem}:${root}`);
    if (hit) return hit;
  }
  // Scoped wildcard packages such as @aws-sdk/*: any import under that scope counts.
  for (const d of deps) {
    const hit = imports.get(`${pkg.ecosystem}:${d.name}`);
    if (hit) return hit;
  }
  return undefined;
}

function codePatternEvidence(
  pkg: KnownPackage,
  files: readonly ScannedFile[],
): ImportHit | undefined {
  if (!pkg.codePattern) return undefined;
  for (const file of files) {
    if (!file.content || !languageOf(file.path)) continue;
    const m = pkg.codePattern.exec(file.content);
    if (m) {
      const line = lineOfIndex(file.content, m.index);
      return { path: file.path, line, excerpt: lineText(file.content, line) ?? '' };
    }
  }
  return undefined;
}

function skillFinding(
  category: FindingCategory,
  skillId: string,
  name: string,
  basis: EvidenceBasis,
  confidence: ConfidenceLevel,
  summary: string,
  evidence: FindingEvidence[],
): Finding {
  return { key: `tech:${skillId}`, category, name, skillId, basis, confidence, summary, evidence };
}

function practice(
  key: string,
  category: FindingCategory,
  name: string,
  skillId: string | null,
  basis: EvidenceBasis,
  confidence: ConfidenceLevel,
  summary: string,
  evidence: FindingEvidence[],
): Finding {
  return { key, category, name, skillId, basis, confidence, summary, evidence };
}

function kb(bytes: number): string {
  return bytes >= 1024 * 1024
    ? `${(bytes / 1024 / 1024).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function analyzeLanguages(files: readonly ScannedFile[], out: FindingSet) {
  const stats = languageStats(files);
  for (const stat of stats) {
    if (!stat.skillId) continue;
    const samples = files
      .filter((f) => languageOf(f.path)?.name === stat.language && !isTestFile(f.path))
      .sort((a, b) => b.size - a.size)
      .slice(0, 3);
    const mainCode = samples.filter((f) => !PERIPHERAL.test(f.path));
    const confidence: ConfidenceLevel =
      mainCode.length === 0 ? 'low' : stat.files >= 3 || stat.share >= 0.1 ? 'high' : 'medium';
    const share = stat.share > 0 ? `, ${Math.round(stat.share * 100)}% of code` : '';
    out.add(
      skillFinding(
        'language',
        stat.skillId,
        stat.language,
        'observed',
        confidence,
        `${stat.files} ${stat.language} file${stat.files === 1 ? '' : 's'} (${kb(stat.bytes)}${share}).`,
        (samples.length
          ? samples
          : files.filter((f) => languageOf(f.path)?.name === stat.language).slice(0, 3)
        ).map((f) => ev(f.path, null, null, `${stat.language} source file`)),
      ),
    );
  }
  return stats;
}

function analyzeDependencies(
  files: readonly ScannedFile[],
  deps: DeclaredDependency[],
  imports: Map<string, ImportHit>,
  testFiles: number,
  out: FindingSet,
) {
  const groups = new Map<string, { pkg: KnownPackage; deps: DeclaredDependency[] }>();
  for (const d of deps) {
    const pkg = knownPackageFor(d.ecosystem, d.name);
    if (!pkg) continue;
    const key = pkg.skillId;
    const g = groups.get(key) ?? { pkg, deps: [] };
    g.deps.push(d);
    groups.set(key, g);
  }
  for (const { pkg, deps: list } of groups.values()) {
    const first = list[0];
    if (!first) continue;
    const file = files.find((f) => f.path === first.path);
    const manifestEv = list
      .slice(0, 2)
      .map((d) =>
        ev(
          d.path,
          d.line,
          file?.path === d.path ? lineText(file.content ?? '', d.line) : null,
          `${basename(d.path)}: ${d.dev ? 'dev ' : ''}dependency ${d.name}`,
        ),
      );
    const peripheralOnly = list.every((d) => PERIPHERAL.test(d.path));
    const used = importEvidence(pkg, list, imports) ?? codePatternEvidence(pkg, files);
    const names = [...new Set(list.map((d) => d.name))].join(', ');
    let basis: EvidenceBasis;
    let confidence: ConfidenceLevel;
    let summary: string;
    const evidence = [...manifestEv];
    if (used) {
      basis = 'observed';
      confidence = peripheralOnly ? 'medium' : 'high';
      summary = `Declares ${names} in ${basename(first.path)} and imports it in ${used.path}.`;
      evidence.push(ev(used.path, used.line, used.excerpt, 'import in source code'));
    } else if (pkg.category === 'testing' && testFiles > 0) {
      basis = 'observed';
      confidence = peripheralOnly ? 'medium' : 'high';
      summary = `Declares ${names} in ${basename(first.path)}, and the project has ${testFiles} test file${testFiles === 1 ? '' : 's'}.`;
    } else {
      basis = 'inferred';
      confidence = peripheralOnly || list.every((d) => d.dev) ? 'low' : 'medium';
      summary = `Declares ${names} in ${basename(first.path)}, but no import or use was found in the scanned source files.`;
    }
    if (peripheralOnly) summary += ' Only declared in example, fixture or documentation folders.';
    out.add(
      skillFinding(pkg.category, pkg.skillId, pkg.name, basis, confidence, summary, evidence),
    );
  }
}

function yamlImages(content: string): { image: string; line: number }[] {
  const out: { image: string; line: number }[] = [];
  content.split(/\r?\n/).forEach((raw, i) => {
    const m = /^\s*image:\s*["']?([^"'\s#]+)["']?/.exec(raw);
    if (m?.[1]) out.push({ image: m[1], line: i + 1 });
  });
  return out;
}

function imageName(ref: string): string {
  // Strip registry host, tag and digest: "docker.io/library/postgres:16" -> "postgres".
  let name = ref.split('@')[0] ?? ref;
  const lastColon = name.lastIndexOf(':');
  if (lastColon > name.lastIndexOf('/')) name = name.slice(0, lastColon);
  const parts = name.split('/');
  if (parts.length > 1 && /[.:]/.test(parts[0] ?? '')) parts.shift();
  if (parts[0] === 'library') parts.shift();
  return parts.join('/').toLowerCase();
}

function analyzeInfrastructure(files: readonly ScannedFile[], out: FindingSet) {
  const dockerfiles = files.filter((f) =>
    /(^|\/)(Dockerfile|Containerfile)(\.[^/]*)?$|\.Dockerfile$/i.test(f.path),
  );
  const composes = files.filter((f) => /(^|\/)(docker-)?compose(\.[\w-]+)?\.ya?ml$/i.test(f.path));
  if (dockerfiles.length || composes.length) {
    const evidence: FindingEvidence[] = [];
    for (const f of dockerfiles.slice(0, 3)) {
      const line = f.content ? lineOf(f.content, 'FROM') : null;
      evidence.push(ev(f.path, line, lineText(f.content ?? '', line), 'Dockerfile'));
    }
    for (const f of composes.slice(0, 2)) evidence.push(ev(f.path, null, null, 'Compose file'));
    out.add(
      skillFinding(
        'infrastructure',
        'docker',
        'Docker',
        'observed',
        PERIPHERAL.test(evidence[0]?.path ?? '') ? 'medium' : 'high',
        `${dockerfiles.length} Dockerfile${dockerfiles.length === 1 ? '' : 's'} and ${composes.length} Compose file${composes.length === 1 ? '' : 's'}.`,
        evidence,
      ),
    );
  }
  let buildServices = 0;
  for (const f of composes) {
    if (!f.content) continue;
    buildServices += (f.content.match(/^\s+build:/gm) ?? []).length;
    for (const { image, line } of yamlImages(f.content)) {
      const name = imageName(image);
      const known = KNOWN_IMAGES.find((k) => k.pattern.test(name));
      if (!known) continue;
      out.add(
        skillFinding(
          known.category,
          known.skillId,
          known.name,
          'inferred',
          'medium',
          `${f.path} runs a ${known.name} container (${image}).`,
          [ev(f.path, line, lineText(f.content, line), 'Compose service image')],
        ),
      );
    }
  }
  const dockerDirs = new Set(dockerfiles.map((f) => f.path.split('/').slice(0, -1).join('/')));
  if (buildServices >= 2 || dockerDirs.size >= 2) {
    out.add(
      practice(
        'arch:multi-service',
        'architecture',
        'Multiple deployable services',
        'microservices',
        'inferred',
        'medium',
        `The project builds ${Math.max(buildServices, dockerDirs.size)} separate container images, which suggests a multi-service architecture.`,
        [...dockerfiles, ...composes]
          .slice(0, 3)
          .map((f) => ev(f.path, null, null, 'container build')),
      ),
    );
  }

  const k8s = files.filter(
    (f) =>
      /\.ya?ml$/i.test(f.path) &&
      f.content !== null &&
      /^apiVersion:\s*\S+/m.test(f.content) &&
      /^kind:\s*(Deployment|StatefulSet|DaemonSet|Service|Ingress|CronJob|Job|ConfigMap|HorizontalPodAutoscaler)\b/m.test(
        f.content,
      ),
  );
  const charts = files.filter((f) => /(^|\/)Chart\.ya?ml$/.test(f.path));
  if (k8s.length || charts.length) {
    const evidence = [...k8s.slice(0, 3), ...charts.slice(0, 1)].map((f) => {
      const line = f.content ? lineOf(f.content, 'kind:') : null;
      return ev(
        f.path,
        line,
        lineText(f.content ?? '', line),
        charts.includes(f) ? 'Helm chart' : 'Kubernetes manifest',
      );
    });
    out.add(
      skillFinding(
        'infrastructure',
        'kubernetes',
        'Kubernetes',
        'observed',
        'high',
        `${k8s.length} Kubernetes manifest${k8s.length === 1 ? '' : 's'}${charts.length ? ` and ${charts.length} Helm chart${charts.length === 1 ? '' : 's'}` : ''}.`,
        evidence,
      ),
    );
  }

  const tf = files.filter((f) => /\.tf$/i.test(f.path));
  if (tf.length) {
    out.add(
      skillFinding(
        'infrastructure',
        'terraform',
        'Terraform',
        'observed',
        'high',
        `${tf.length} Terraform file${tf.length === 1 ? '' : 's'}.`,
        tf.slice(0, 3).map((f) => ev(f.path, null, null, 'Terraform configuration')),
      ),
    );
    const providers: [RegExp, string, string][] = [
      [/provider\s+"aws"|source\s*=\s*"hashicorp\/aws"/, 'aws', 'Amazon Web Services'],
      [/provider\s+"google"|source\s*=\s*"hashicorp\/google"/, 'gcp', 'Google Cloud'],
      [/provider\s+"azurerm"|source\s*=\s*"hashicorp\/azurerm"/, 'azure', 'Microsoft Azure'],
    ];
    for (const [re, skillId, name] of providers) {
      const f = tf.find((x) => x.content && re.test(x.content));
      if (!f?.content) continue;
      const m = re.exec(f.content);
      const line = m ? lineOfIndex(f.content, m.index) : null;
      out.add(
        skillFinding(
          'cloud',
          skillId,
          name,
          'inferred',
          'medium',
          `Terraform configures the ${name} provider in ${f.path}.`,
          [ev(f.path, line, lineText(f.content, line), 'Terraform provider')],
        ),
      );
    }
  }
  const nginx = files.find((f) => /(^|\/)nginx[^/]*\.conf$/i.test(f.path));
  if (nginx) {
    out.add(
      skillFinding(
        'infrastructure',
        'nginx',
        'Nginx',
        'observed',
        'medium',
        `Nginx configuration in ${nginx.path}.`,
        [ev(nginx.path, null, null, 'Nginx configuration')],
      ),
    );
  }
  const ansible = files.find((f) => /(^|\/)ansible\.cfg$|(^|\/)playbooks?\//i.test(f.path));
  if (ansible) {
    out.add(
      skillFinding(
        'infrastructure',
        'ansible',
        'Ansible',
        'observed',
        'medium',
        `Ansible files such as ${ansible.path}.`,
        [ev(ansible.path, null, null, 'Ansible configuration')],
      ),
    );
  }
}

const TEST_COMMAND =
  /\b((npm|pnpm|yarn|bun)\s+(run\s+)?test|vitest|jest|pytest|go\s+test|mvn\b[^\n]*\b(test|verify)\b|gradlew?\b[^\n]*\btest|dotnet\s+test|cargo\s+test|phpunit|rspec|flutter\s+test|npm\s+run\s+check)\b/;
const DEPLOY_COMMAND =
  /\b(docker\s+push|kubectl\s+(apply|rollout|set)|helm\s+(upgrade|install)|terraform\s+apply|vercel\s+(deploy|--prod)|netlify\s+deploy|flyctl\s+deploy|fly\s+deploy|gcloud\s+(run|app)\s+deploy|aws\s+(ecs|s3|lambda|deploy)|serverless\s+deploy|npm\s+publish|docker\/build-push-action)\b/;

function analyzeCi(files: readonly ScannedFile[], out: FindingSet) {
  const gha = files.filter((f) => /^\.github\/workflows\/[^/]+\.ya?ml$/i.test(f.path));
  const others = files.filter((f) =>
    /^(\.gitlab-ci\.yml|Jenkinsfile|\.circleci\/config\.yml|azure-pipelines\.yml|bitbucket-pipelines\.yml|\.travis\.yml|\.drone\.yml)$/i.test(
      f.path,
    ),
  );
  const ci = [...gha, ...others];
  if (!ci.length) return;
  if (gha.length) {
    out.add(
      skillFinding(
        'ci_cd',
        'github-actions',
        'GitHub Actions',
        'observed',
        'high',
        `${gha.length} GitHub Actions workflow${gha.length === 1 ? '' : 's'}.`,
        gha.slice(0, 3).map((f) => ev(f.path, null, null, 'workflow')),
      ),
    );
  }
  out.add(
    practice(
      'practice:ci',
      'ci_cd',
      'Continuous integration',
      'ci-cd',
      'observed',
      'high',
      `CI pipeline configuration: ${ci
        .slice(0, 3)
        .map((f) => f.path)
        .join(', ')}.`,
      ci.slice(0, 3).map((f) => ev(f.path, null, null, 'CI configuration')),
    ),
  );
  for (const f of ci) {
    if (!f.content) continue;
    const m = TEST_COMMAND.exec(f.content);
    if (m) {
      const line = lineOfIndex(f.content, m.index);
      out.add(
        practice(
          'practice:ci-tests',
          'testing',
          'Tests run in CI',
          'testing',
          'observed',
          'high',
          `The CI pipeline runs tests (${m[0]}) in ${f.path}.`,
          [ev(f.path, line, lineText(f.content, line), 'CI test step')],
        ),
      );
      break;
    }
  }
  for (const f of ci) {
    if (!f.content) continue;
    const m = DEPLOY_COMMAND.exec(f.content);
    if (m) {
      const line = lineOfIndex(f.content, m.index);
      out.add(
        practice(
          'practice:cd',
          'deployment',
          'Automated deployment or release',
          'ci-cd',
          'inferred',
          'medium',
          `The pipeline in ${f.path} contains a release or deployment step (${m[0]}); whether it runs in production is not visible in the code.`,
          [ev(f.path, line, lineText(f.content, line), 'CI deployment step')],
        ),
      );
      break;
    }
  }
}

const DEPLOY_CONFIGS: [RegExp, string, string][] = [
  [/^vercel\.json$/, 'custom:vercel', 'Vercel'],
  [/^netlify\.toml$/, 'custom:netlify', 'Netlify'],
  [/^fly\.toml$/, 'custom:fly-io', 'Fly.io'],
  [/^Procfile$/, 'custom:heroku', 'Heroku'],
  [/^render\.yaml$/, 'custom:render', 'Render'],
  [/^serverless\.ya?ml$/, 'custom:serverless-framework', 'Serverless Framework'],
  [/^app\.ya?ml$/, 'gcp', 'Google App Engine'],
];

function analyzeDeployment(files: readonly ScannedFile[], out: FindingSet) {
  for (const [re, skillId, name] of DEPLOY_CONFIGS) {
    const f = files.find((x) => re.test(x.path));
    if (!f) continue;
    out.add(
      practice(
        `deploy:${skillId}`,
        'deployment',
        name,
        skillId,
        'observed',
        'medium',
        `Deployment configuration for ${name} (${f.path}).`,
        [ev(f.path, null, null, 'deployment configuration')],
      ),
    );
  }
}

function analyzeTesting(files: readonly ScannedFile[], out: FindingSet): number {
  const tests = files.filter((f) => languageOf(f.path) && isTestFile(f.path));
  if (tests.length) {
    out.add(
      practice(
        'practice:testing',
        'testing',
        'Automated testing',
        'testing',
        'observed',
        tests.length >= 5 ? 'high' : 'medium',
        `${tests.length} automated test file${tests.length === 1 ? '' : 's'}.`,
        tests.slice(0, 3).map((f) => ev(f.path, null, null, 'test file')),
      ),
    );
  }
  return tests.length;
}

function analyzeArchitecture(
  files: readonly ScannedFile[],
  packageJsons: PackageJsonInfo[],
  out: FindingSet,
) {
  const paths = files.map((f) => f.path);
  const monorepoMarkers = files.filter((f) =>
    /^(pnpm-workspace\.yaml|lerna\.json|nx\.json|turbo\.json|go\.work|rush\.json)$/.test(f.path),
  );
  const rootPkg = packageJsons.find((p) => p.path === 'package.json');
  const cargoWorkspace = files.find(
    (f) => f.path === 'Cargo.toml' && f.content?.includes('[workspace]'),
  );
  if (monorepoMarkers.length || rootPkg?.workspaces || cargoWorkspace) {
    const manifests =
      packageJsons.length +
      files.filter((f) => /(^|\/)(go\.mod|Cargo\.toml|pyproject\.toml)$/.test(f.path)).length;
    const evidence = [
      ...monorepoMarkers.map((f) => ev(f.path, null, null, 'workspace configuration')),
    ];
    if (rootPkg?.workspaces)
      evidence.unshift(
        ev(
          'package.json',
          lineOf(files.find((f) => f.path === 'package.json')?.content ?? '', '"workspaces"'),
          null,
          'package.json workspaces',
        ),
      );
    if (cargoWorkspace)
      evidence.push(ev(cargoWorkspace.path, null, '[workspace]', 'Cargo workspace'));
    out.add(
      practice(
        'arch:monorepo',
        'architecture',
        'Monorepo',
        'custom:monorepo',
        'observed',
        'high',
        `Workspace (monorepo) layout with ${manifests} package manifests.`,
        evidence,
      ),
    );
  }
  const dirs = new Set(
    paths.flatMap((p) =>
      p
        .split('/')
        .slice(0, -1)
        .map((d) => d.toLowerCase()),
    ),
  );
  const layered = [
    'controllers',
    'services',
    'repositories',
    'models',
    'routes',
    'handlers',
    'middleware',
    'middlewares',
    'dto',
    'views',
  ].filter((d) => dirs.has(d));
  if (layered.length >= 3) {
    out.add(
      practice(
        'arch:layered',
        'architecture',
        'Layered architecture',
        null,
        'inferred',
        'medium',
        `Folders named ${layered.join(', ')} suggest a layered (controller/service/data) structure.`,
        layered
          .slice(0, 3)
          .map((d) =>
            ev(
              paths.find((p) => p.toLowerCase().split('/').includes(d)) ?? d,
              null,
              null,
              `${d}/ folder`,
            ),
          ),
      ),
    );
  }
  const hex = [
    'domain',
    'application',
    'infrastructure',
    'infra',
    'adapters',
    'ports',
    'usecases',
    'use-cases',
    'entities',
  ].filter((d) => dirs.has(d));
  if (hex.length >= 3) {
    out.add(
      practice(
        'arch:clean',
        'architecture',
        'Clean or hexagonal architecture',
        null,
        'inferred',
        'medium',
        `Folders named ${hex.join(', ')} suggest a clean/hexagonal structure.`,
        hex
          .slice(0, 3)
          .map((d) =>
            ev(
              paths.find((p) => p.toLowerCase().split('/').includes(d)) ?? d,
              null,
              null,
              `${d}/ folder`,
            ),
          ),
      ),
    );
  }

  // API definitions.
  const openapi = files.filter(
    (f) =>
      /(^|\/)(openapi|swagger)[^/]*\.(ya?ml|json)$/i.test(f.path) &&
      f.content !== null &&
      /["']?(openapi|swagger)["']?\s*:/.test(f.content),
  );
  if (openapi.length) {
    const f = openapi[0];
    const pathCount = f?.content
      ? (f.content.match(/^ {2}["']?\/[^\s:]*["']?:\s*$/gm) ?? []).length
      : 0;
    out.add(
      skillFinding(
        'api',
        'rest-api',
        'REST APIs',
        'observed',
        'high',
        `OpenAPI specification ${f?.path ?? ''}${pathCount ? ` with ${pathCount} paths` : ''}.`,
        openapi.slice(0, 2).map((x) => ev(x.path, null, null, 'OpenAPI specification')),
      ),
    );
  }
  const graphqlSchemas = files.filter((f) => /\.(graphql|gql)$/i.test(f.path));
  if (graphqlSchemas.length) {
    out.add(
      skillFinding(
        'api',
        'graphql',
        'GraphQL',
        'observed',
        'high',
        `${graphqlSchemas.length} GraphQL schema or query file${graphqlSchemas.length === 1 ? '' : 's'}.`,
        graphqlSchemas.slice(0, 3).map((f) => ev(f.path, null, null, 'GraphQL file')),
      ),
    );
  }
  const protos = files.filter(
    (f) =>
      /\.proto$/i.test(f.path) && f.content !== null && /^\s*service\s+\w+\s*\{/m.test(f.content),
  );
  if (protos.length) {
    out.add(
      skillFinding(
        'api',
        'grpc',
        'gRPC',
        'observed',
        'high',
        `${protos.length} Protocol Buffers file${protos.length === 1 ? '' : 's'} defining services.`,
        protos.slice(0, 3).map((f) => {
          const line = f.content ? lineOf(f.content, 'service ') : null;
          return ev(f.path, line, lineText(f.content ?? '', line), 'gRPC service definition');
        }),
      ),
    );
  }
  // Route handlers in code.
  const ROUTES: [RegExp, string][] = [
    [
      /\b(app|router|server|api)\.(get|post|put|patch|delete)\(\s*['"`]\//g,
      'Express/Fastify-style route',
    ],
    [/@(app|router|api)\.(get|post|put|patch|delete|route)\(\s*['"]\//g, 'Python route decorator'],
    [/@(Get|Post|Put|Patch|Delete|Request)Mapping\b/g, 'Spring request mapping'],
    [/@(Get|Post|Put|Patch|Delete)\(\s*['"]?/g, 'decorated route handler'],
    [/\b(HandleFunc|Handle)\(\s*"\//g, 'Go HTTP handler'],
    [/\b(r|e|g|router|app)\.(GET|POST|PUT|PATCH|DELETE)\(\s*"\//g, 'Go router handler'],
  ];
  let routeCount = 0;
  const routeEvidence: FindingEvidence[] = [];
  for (const f of files) {
    if (!f.content || !languageOf(f.path) || isTestFile(f.path) || PERIPHERAL.test(f.path))
      continue;
    for (const [re, label] of ROUTES) {
      for (const m of f.content.matchAll(re)) {
        routeCount++;
        if (routeEvidence.length < 3) {
          const line = lineOfIndex(f.content, m.index);
          routeEvidence.push(ev(f.path, line, lineText(f.content, line), label));
        }
      }
    }
  }
  if (routeCount >= 2) {
    out.add(
      skillFinding(
        'api',
        'rest-api',
        'REST APIs',
        'observed',
        routeCount >= 5 ? 'high' : 'medium',
        `${routeCount} HTTP route handlers defined in source code.`,
        routeEvidence,
      ),
    );
  }
  // Database schema work.
  const migrationFiles = files.filter(
    (f) =>
      /(^|\/)(migrations|migrate|alembic\/versions|db\/migrate)\//i.test(f.path) &&
      !PERIPHERAL.test(f.path),
  );
  if (migrationFiles.length) {
    out.add(
      practice(
        'practice:migrations',
        'database',
        'Database schema migrations',
        'sql',
        'observed',
        migrationFiles.length >= 2 ? 'high' : 'medium',
        `${migrationFiles.length} database migration file${migrationFiles.length === 1 ? '' : 's'}.`,
        migrationFiles.slice(0, 3).map((f) => ev(f.path, null, null, 'migration')),
      ),
    );
  }
  const sqlDdl = files.find(
    (f) =>
      /\.sql$/i.test(f.path) &&
      f.content !== null &&
      /\bCREATE\s+TABLE\b/i.test(f.content) &&
      !PERIPHERAL.test(f.path),
  );
  if (sqlDdl?.content) {
    const line =
      lineOf(sqlDdl.content, 'CREATE TABLE') ??
      lineOf(sqlDdl.content.toUpperCase(), 'CREATE TABLE');
    out.add(
      skillFinding(
        'database',
        'sql',
        'SQL',
        'observed',
        'high',
        `Hand-written SQL schema in ${sqlDdl.path}.`,
        [ev(sqlDdl.path, line, lineText(sqlDdl.content, line), 'SQL DDL')],
      ),
    );
  }
  // Command-line tools.
  const cli = packageJsons.find((p) => p.bin && !PERIPHERAL.test(p.path));
  const goCmd = paths.find((p) => /^cmd\/[^/]+\/main\.go$/.test(p));
  if (cli || goCmd) {
    out.add(
      practice(
        'func:cli',
        'functionality',
        'Command-line tool',
        null,
        'observed',
        'medium',
        cli
          ? `${cli.path} declares a "bin" entry, so the project ships a command-line tool${cli.name ? ` (${cli.name})` : ''}.`
          : `Go command entry point ${goCmd ?? ''}.`,
        [ev(cli?.path ?? goCmd ?? '', null, null, cli ? 'package.json bin' : 'Go main package')],
      ),
    );
  }
}

function readmeOf(files: readonly ScannedFile[]): ScannedFile | undefined {
  return files.find((f) => /^readme(\.(md|markdown|rst|txt))?$/i.test(f.path));
}

/** First heading and first prose paragraph of a README. Untrusted text, returned as an excerpt. */
export function readmeSummary(content: string): {
  title: string | null;
  paragraph: string | null;
  line: number | null;
} {
  const lines = content.split(/\r?\n/);
  let title: string | null = null;
  let paragraph: string | null = null;
  let line: number | null = null;
  let inCode = false;
  for (let i = 0; i < lines.length && i < 200; i++) {
    const raw = lines[i] ?? '';
    if (/^\s*```/.test(raw)) {
      inCode = !inCode;
      continue;
    }
    if (inCode) continue;
    const t = raw.trim();
    const h = /^#{1,2}\s+(.+)$/.exec(t);
    if (h?.[1] && !title) {
      title = h[1].replace(/[#*_`]/g, '').trim();
      continue;
    }
    if (
      !t ||
      t.startsWith('#') ||
      t.startsWith('<') ||
      t.startsWith('[![') ||
      t.startsWith('![') ||
      t.startsWith('|') ||
      /^[-=*_]{3,}$/.test(t)
    ) {
      if (paragraph) break;
      continue;
    }
    const text = t.replace(/[*_`]/g, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');
    if (!paragraph) line = i + 1;
    paragraph = paragraph ? `${paragraph} ${text}` : text;
    if (paragraph.length > 300) break;
  }
  return { title, paragraph: clip(paragraph, 300), line };
}

function analyzeFunctionality(
  files: readonly ScannedFile[],
  packageJsons: PackageJsonInfo[],
  out: FindingSet,
) {
  const readme = readmeOf(files);
  if (readme?.content) {
    const { title, paragraph, line } = readmeSummary(readme.content);
    if (paragraph) {
      out.add(
        practice(
          'func:readme',
          'functionality',
          // Name and summary carry no README text: at the "summary" sharing level, hosts must
          // not receive file contents. The title and paragraph live only in the excerpt.
          'Project purpose (README)',
          null,
          'inferred',
          'medium',
          "The README describes what the project does. This is the project's own description, not verified behaviour.",
          [ev(readme.path, line, title ? `${title}: ${paragraph}` : paragraph, 'README')],
        ),
      );
    }
  }
  const root = packageJsons.find((p) => p.path === 'package.json');
  if (root?.description) {
    out.add(
      practice(
        'func:package-description',
        'functionality',
        root.name ?? 'Package description',
        null,
        'inferred',
        'medium',
        "The package manifest describes the project. This is the project's own description, not verified behaviour.",
        [
          ev(
            'package.json',
            lineOf(files.find((f) => f.path === 'package.json')?.content ?? '', '"description"'),
            root.description,
            'package.json description',
          ),
        ],
      ),
    );
  }
}

function analyzeMentions(
  files: readonly ScannedFile[],
  out: FindingSet,
): { name: string; path: string }[] {
  const docs = files.filter(
    (f) =>
      /\.(md|markdown|rst|txt)$/i.test(f.path) &&
      (f.path.split('/').length === 1 || /^docs?\//i.test(f.path)),
  );
  const result: { name: string; path: string }[] = [];
  for (const { skillId, pattern } of DOC_MENTION_NAMES) {
    if (out.hasSkill(skillId)) continue;
    const f = docs.find((d) => d.content && pattern.test(d.content));
    if (f) result.push({ name: resolveSkill(skillId).nameEn, path: f.path });
  }
  return result;
}

function analyzeGit(git: GitSummary | null, out: FindingSet, warnings: string[]) {
  if (!git) return;
  if (!git.available) {
    if (git.note) warnings.push(`Git metadata: ${git.note}`);
    return;
  }
  if (git.userCommits > 0) {
    const range =
      git.userFirstCommitAt && git.userLastCommitAt
        ? ` between ${git.userFirstCommitAt.slice(0, 10)} and ${git.userLastCommitAt.slice(0, 10)}`
        : '';
    out.add(
      practice(
        'git:contribution',
        'contribution',
        'Your commits in this repository',
        'git',
        'observed',
        'high',
        `Git history shows ${git.userCommits} of ${git.commitsCounted}${git.truncated ? '+' : ''} commits authored with your email address${range}.`,
        [
          {
            path: '.git',
            line: null,
            excerpt: null,
            reference: `git log (HEAD ${git.headCommit?.slice(0, 12) ?? 'unknown'})`,
          },
        ],
      ),
    );
  } else if (git.commitsCounted > 0) {
    warnings.push(
      'No commits matched your author email addresses, so CareerPilot cannot show which work is yours. Add your git email with --author-email.',
    );
  }
}

/** Analyses scanned files. Pure and deterministic. */
export function analyzeProject(input: AnalyzeInput): ProjectAnalysis {
  const files = input.files;
  const out = new FindingSet();
  const warnings: string[] = [];
  const languages = analyzeLanguages(files, out);
  const { deps, packageJsons } = declaredDependencies(files);
  const imports = collectImports(files);
  const testFiles = analyzeTesting(files, out);
  analyzeDependencies(files, deps, imports, testFiles, out);
  analyzeInfrastructure(files, out);
  analyzeCi(files, out);
  analyzeDeployment(files, out);
  analyzeArchitecture(files, packageJsons, out);
  analyzeFunctionality(files, packageJsons, out);
  analyzeGit(input.git, out, warnings);
  const mentionsWithoutEvidence = analyzeMentions(files, out);
  const counts = new Map<Ecosystem, { ecosystem: Ecosystem; runtime: number; dev: number }>();
  for (const d of deps) {
    const c = counts.get(d.ecosystem) ?? { ecosystem: d.ecosystem, runtime: 0, dev: 0 };
    if (d.dev) c.dev++;
    else c.runtime++;
    counts.set(d.ecosystem, c);
  }
  if (deps.length > MAX_DEPENDENCIES_LISTED) {
    warnings.push(
      `Only the first ${MAX_DEPENDENCIES_LISTED} of ${deps.length} declared dependencies are listed.`,
    );
  }
  if (files.length === 0) warnings.push('No files were included in the scan.');
  return {
    languages,
    dependencies: deps.slice(0, MAX_DEPENDENCIES_LISTED),
    dependencyCounts: [...counts.values()],
    findings: out.list(),
    mentionsWithoutEvidence,
    git: input.git,
    warnings,
  };
}
