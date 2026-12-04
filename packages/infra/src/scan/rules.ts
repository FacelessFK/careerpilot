import type { ExclusionReason, FileCategory } from './types.js';

/**
 * Built-in exclusion rules. They always win: no .gitignore negation or user setting can
 * re-include a secret file or credential folder.
 */

/** Folders never entered, by exact name (case-insensitive). */
const SENSITIVE_DIRS = new Set([
  '.ssh',
  '.gnupg',
  '.gpg',
  '.aws',
  '.azure',
  '.gcloud',
  '.kube',
  '.docker',
  '.password-store',
  '.pki',
  '.vault',
  'keychains',
  '.mozilla',
  '.thunderbird',
  'google-chrome',
  'chromium',
  'brave-browser',
  'bravesoftware',
  '.secrets',
  'secrets',
  '.terraform',
  '.vercel',
  '.netlify',
  '.firebase',
]);

const VCS_DIRS = new Set(['.git', '.hg', '.svn', '.bzr', '_darcs', '.jj']);

const DEPENDENCY_DIRS = new Set([
  'node_modules',
  'bower_components',
  'jspm_packages',
  'vendor',
  'dist',
  'build',
  'out',
  'target',
  '.next',
  '.nuxt',
  '.svelte-kit',
  '.output',
  '.turbo',
  '.parcel-cache',
  '.cache',
  'coverage',
  '.nyc_output',
  '__pycache__',
  '.venv',
  'venv',
  '.tox',
  '.nox',
  '.mypy_cache',
  '.pytest_cache',
  '.ruff_cache',
  '.gradle',
  '.idea',
  '.vs',
  'pods',
  'deriveddata',
  '.dart_tool',
  '.pub-cache',
  '.angular',
  '.expo',
  'storybook-static',
  'tmp',
  '.tmp',
  'site-packages',
  'eggs',
  '.eggs',
]);

/** Browser profile folders contain cookies and saved passwords. */
const BROWSER_PROFILE_MARKERS = new Set([
  'login data',
  'cookies',
  'web data',
  'key4.db',
  'logins.json',
]);

const SECRET_FILE_PATTERNS: RegExp[] = [
  /^\.env$/i,
  /^\.env\..+$/i,
  /\.env$/i,
  /^\.envrc$/i,
  /\.(pem|key|p12|pfx|jks|keystore|ppk|asc|gpg|pgp|crt|cer|der|csr|p7b|p7c|kdbx|kdb|keychain|ovpn|mobileprovision)$/i,
  /^id_(rsa|dsa|ecdsa|ed25519)(\.pub)?$/i,
  /^(known_hosts|authorized_keys)$/i,
  /^\.(npmrc|yarnrc|yarnrc\.yml|pypirc|netrc|git-credentials|pgpass|my\.cnf|s3cfg|boto|htpasswd|vault-token|dockercfg)$/i,
  /^_netrc$/i,
  /^credentials(\.[a-z]+)?$/i,
  /credentials?[^/]*\.(json|ya?ml|xml|ini|toml|txt)$/i,
  /^secrets?(\.[a-z]+)+$/i,
  /\.secrets?$/i,
  /^service[-_]?account[^/]*\.json$/i,
  /^google-services\.json$/i,
  /^GoogleService-Info\.plist$/i,
  /\.tfstate(\.backup)?$/i,
  /\.tfvars(\.json)?$/i,
  /^kubeconfig$/i,
  /^wp-config\.php$/i,
  /^master\.key$/i,
  /^local\.properties$/i,
  /^firebase-adminsdk[^/]*\.json$/i,
  /^token(s)?(\.[a-z]+)?$/i,
  /^\.?auth\.json$/i,
  /\.(sqlite|sqlite3|db|db3|mdb|accdb)$/i,
  /^login data$/i,
  /^cookies(\.sqlite)?$/i,
];

const BINARY_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.bmp',
  '.ico',
  '.icns',
  '.webp',
  '.avif',
  '.tif',
  '.tiff',
  '.psd',
  '.mp3',
  '.mp4',
  '.wav',
  '.ogg',
  '.flac',
  '.mov',
  '.avi',
  '.mkv',
  '.webm',
  '.m4a',
  '.zip',
  '.gz',
  '.tgz',
  '.bz2',
  '.xz',
  '.7z',
  '.rar',
  '.tar',
  '.zst',
  '.jar',
  '.war',
  '.ear',
  '.apk',
  '.aab',
  '.ipa',
  '.dmg',
  '.iso',
  '.img',
  '.exe',
  '.dll',
  '.so',
  '.dylib',
  '.a',
  '.o',
  '.obj',
  '.lib',
  '.bin',
  '.class',
  '.pyc',
  '.pyo',
  '.wasm',
  '.node',
  '.pdf',
  '.doc',
  '.docx',
  '.xls',
  '.xlsx',
  '.ppt',
  '.pptx',
  '.odt',
  '.ods',
  '.key',
  '.pages',
  '.numbers',
  '.ttf',
  '.otf',
  '.woff',
  '.woff2',
  '.eot',
  '.lock',
  '.lockb',
  '.map',
  '.parquet',
  '.pkl',
  '.pickle',
  '.h5',
  '.onnx',
  '.pt',
  '.ckpt',
  '.npy',
  '.npz',
]);

/** Lockfiles are large and generated; their contents add nothing to project understanding. */
const GENERATED_FILES = new Set([
  'package-lock.json',
  'npm-shrinkwrap.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  'bun.lockb',
  'composer.lock',
  'gemfile.lock',
  'poetry.lock',
  'pipfile.lock',
  'cargo.lock',
  'go.sum',
  'packages.lock.json',
  'pubspec.lock',
]);

export function directoryExclusion(name: string): ExclusionReason | null {
  const lower = name.toLowerCase();
  if (VCS_DIRS.has(lower)) return 'vcs';
  if (SENSITIVE_DIRS.has(lower)) return 'sensitive_directory';
  if (DEPENDENCY_DIRS.has(lower)) return 'dependency_or_build';
  if (lower.endsWith('.egg-info')) return 'dependency_or_build';
  return null;
}

export function looksLikeBrowserProfile(entryNames: readonly string[]): boolean {
  return entryNames.filter((n) => BROWSER_PROFILE_MARKERS.has(n.toLowerCase())).length >= 2;
}

export function fileExclusion(name: string): ExclusionReason | null {
  if (SECRET_FILE_PATTERNS.some((re) => re.test(name))) return 'secret';
  const lower = name.toLowerCase();
  if (GENERATED_FILES.has(lower)) return 'dependency_or_build';
  const dot = lower.lastIndexOf('.');
  if (dot > 0 && BINARY_EXTENSIONS.has(lower.slice(dot))) return 'binary';
  if (/\.min\.(js|css)$/.test(lower)) return 'dependency_or_build';
  return null;
}

/**
 * Content patterns that indicate a credential. A match excludes the whole file; the secret
 * itself is never stored, logged or shown.
 */
const SECRET_CONTENT: RegExp[] = [
  /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY(?: BLOCK)?-----/,
  /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/,
  /\bgh[pousr]_[A-Za-z0-9]{36,}\b/,
  /\bgithub_pat_[A-Za-z0-9_]{50,}\b/,
  /\bglpat-[A-Za-z0-9_-]{20,}\b/,
  /\bxox[abposr]-[A-Za-z0-9-]{10,}\b/,
  /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{24,}\b/,
  /\bAIza[0-9A-Za-z_-]{35}\b/,
  /\b(?:sk|rk)_live_[0-9a-zA-Z]{20,}\b/,
  /\bnpm_[A-Za-z0-9]{36}\b/,
  /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/,
  /\b[a-z][a-z0-9+.-]*:\/\/[^\s:@/'"]+:[^\s@/'"$<{]{4,}@[^\s/'"]+/i,
  /\b(?:password|passwd|pwd|secret|api[_-]?key|access[_-]?key|auth[_-]?token|access[_-]?token|client[_-]?secret|private[_-]?key)\b["']?\s*[:=]\s*["'][^"'\s$<{]{12,}["']/i,
];

export function containsSecret(text: string): boolean {
  return SECRET_CONTENT.some((re) => re.test(text));
}

const CONFIG_NAMES =
  /^(package\.json|tsconfig.*\.json|pyproject\.toml|setup\.(py|cfg)|requirements.*\.txt|pipfile|go\.mod|go\.work|cargo\.toml|pom\.xml|build\.gradle(\.kts)?|settings\.gradle(\.kts)?|composer\.json|gemfile|pubspec\.yaml|.*\.csproj|.*\.fsproj|.*\.sln|dockerfile.*|containerfile|.*compose.*\.ya?ml|makefile|procfile|.*\.tf|.*\.toml|.*\.ya?ml|.*\.json|\.gitignore|\.editorconfig|jenkinsfile|.*\.conf|.*\.ini|.*\.xml|.*\.properties|.*\.proto|.*\.graphql|.*\.gql)$/i;

export function categorize(
  path: string,
  isTest: (p: string) => boolean,
  isCode: (p: string) => boolean,
): FileCategory {
  const name = path.slice(path.lastIndexOf('/') + 1);
  if (isCode(path)) return isTest(path) ? 'test' : 'source';
  if (/\.(md|markdown|rst|txt|adoc)$/i.test(name)) return 'docs';
  if (CONFIG_NAMES.test(name) || path.startsWith('.github/')) return 'config';
  return 'other';
}
