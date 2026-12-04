import { describe, expect, it } from 'vitest';
import { analyzeProject, readmeSummary } from './analyze.js';
import { declaredDependencies, parsePyproject } from './manifests.js';
import { proposalsFromAnalysis } from './proposals.js';
import type { ScannedFile } from './types.js';

const f = (path: string, content: string | null): ScannedFile => ({
  path,
  size: content?.length ?? 100,
  content,
});

const project: ScannedFile[] = [
  f(
    'package.json',
    JSON.stringify(
      {
        name: 'shop-api',
        description: 'Online shop backend',
        workspaces: ['packages/*'],
        dependencies: { express: '^5.0.0', pg: '^8.0.0', ioredis: '^5.0.0', mongoose: '^8' },
        devDependencies: { vitest: '^5.0.0' },
      },
      null,
      2,
    ),
  ),
  f(
    'src/server.ts',
    "import express from 'express';\nconst app = express();\napp.get('/orders', h);\napp.post('/orders', h);\n",
  ),
  f('src/db.ts', "import { Pool } from 'pg';\nexport const pool = new Pool();\n"),
  f('src/cache.ts', "const Redis = require('ioredis');\n"),
  f('src/orders.test.ts', "import { it } from 'vitest';\n"),
  f(
    'docker-compose.yml',
    'services:\n  api:\n    build: .\n  db:\n    image: postgres:16\n  queue:\n    image: docker.io/library/rabbitmq:3-management\n',
  ),
  f('Dockerfile', 'FROM node:24-alpine\nCOPY . .\n'),
  f(
    '.github/workflows/ci.yml',
    'jobs:\n  test:\n    steps:\n      - run: npm test\n      - run: docker push example/api\n',
  ),
  f('migrations/0001_init.sql', 'CREATE TABLE orders (id int);\n'),
  f(
    'README.md',
    '# Shop API\n\n[![ci](x)](y)\n\nA REST API for **online orders**, built with Kubernetes in mind.\n',
  ),
  f('docs/notes.md', 'We might move to Kafka someday.'),
];

describe('analyzeProject', () => {
  const analysis = analyzeProject({ files: project, git: null });
  const byKey = new Map(analysis.findings.map((x) => [x.key, x]));

  it('treats declared and imported packages as observed', () => {
    expect(byKey.get('tech:express')).toMatchObject({ basis: 'observed', confidence: 'high' });
    expect(byKey.get('tech:postgresql')?.basis).toBe('observed');
    expect(byKey.get('tech:redis')?.basis).toBe('observed');
    const express = byKey.get('tech:express')!;
    expect(express.evidence.some((e) => e.path === 'src/server.ts' && e.line === 1)).toBe(true);
  });

  it('marks declared-but-unused packages as inferred, not observed', () => {
    expect(byKey.get('tech:mongodb')).toMatchObject({ basis: 'inferred' });
    expect(byKey.get('tech:mongodb')?.summary).toMatch(/no import/);
  });

  it('never infers technology from documentation mentions alone', () => {
    expect(byKey.has('tech:kubernetes')).toBe(false);
    expect(byKey.has('tech:kafka')).toBe(false);
    expect(analysis.mentionsWithoutEvidence.map((m) => m.name)).toContain('Kubernetes');
  });

  it('detects infrastructure, CI, tests, deployment and architecture', () => {
    expect(byKey.get('tech:docker')?.basis).toBe('observed');
    expect(byKey.get('tech:rabbitmq')).toMatchObject({ basis: 'inferred', category: 'messaging' });
    expect(byKey.get('tech:github-actions')?.basis).toBe('observed');
    expect(byKey.get('practice:ci-tests')?.basis).toBe('observed');
    expect(byKey.get('practice:cd')?.basis).toBe('inferred');
    expect(byKey.get('practice:testing')?.basis).toBe('observed');
    expect(byKey.get('tech:custom:vitest')?.basis).toBe('observed');
    expect(byKey.get('arch:monorepo')?.basis).toBe('observed');
    expect(byKey.get('tech:rest-api')?.summary).toMatch(/2 HTTP route handlers/);
    expect(byKey.get('practice:migrations')?.basis).toBe('observed');
    expect(byKey.get('tech:sql')?.basis).toBe('observed');
  });

  it('labels README text as the project description, an inference', () => {
    const readme = byKey.get('func:readme');
    expect(readme?.basis).toBe('inferred');
    expect(readme?.evidence[0]?.excerpt).toContain('A REST API for online orders');
  });

  it('reports languages by bytes', () => {
    expect(analysis.languages[0]?.language).toBe('TypeScript');
  });

  it('lowers confidence for packages only declared in example folders', () => {
    const a = analyzeProject({
      files: [f('examples/demo/package.json', JSON.stringify({ dependencies: { react: '1' } }))],
      git: null,
    });
    expect(a.findings.find((x) => x.key === 'tech:react')).toMatchObject({
      basis: 'inferred',
      confidence: 'low',
    });
  });

  it('turns findings into proposals with stable keys and sources', () => {
    const proposals = proposalsFromAnalysis(analysis, { id: 'p1', name: 'shop' }, 's1');
    const express = proposals.find((p) => p.dedupeKey === 'scan:p1:tech:express');
    expect(express).toMatchObject({ kind: 'skill', skillId: 'express', basis: 'observed' });
    expect(express?.source).toMatchObject({ projectId: 'p1', scanId: 's1', path: 'package.json' });
    expect(express?.description).toMatch(/^Project "shop": /);
  });

  it('adds a git contribution finding only for the user commits', () => {
    const git = {
      available: true,
      note: null,
      branch: 'main',
      headCommit: 'abc',
      commitsCounted: 10,
      truncated: false,
      firstCommitAt: '2024-01-01T00:00:00Z',
      lastCommitAt: '2025-01-01T00:00:00Z',
      authorCount: 2,
      userCommits: 7,
      userFirstCommitAt: '2024-02-01T00:00:00Z',
      userLastCommitAt: '2024-12-01T00:00:00Z',
      remotes: [],
    };
    const a = analyzeProject({ files: [], git });
    expect(a.findings.find((x) => x.key === 'git:contribution')?.summary).toMatch(
      /7 of 10 commits/,
    );
    const none = analyzeProject({ files: [], git: { ...git, userCommits: 0 } });
    expect(none.findings.some((x) => x.key === 'git:contribution')).toBe(false);
    expect(none.warnings.join(' ')).toMatch(/author email/);
  });
});

describe('manifest parsers', () => {
  it('parses python, go, cargo, maven, gradle, composer, gemfile, csproj and pubspec', () => {
    const { deps } = declaredDependencies([
      f('requirements.txt', 'Django==5.0\n# comment\npsycopg2-binary>=2.9\n-r other.txt\n'),
      f(
        'go.mod',
        'module x\nrequire (\n\tgithub.com/gin-gonic/gin v1.9.0\n)\nrequire github.com/lib/pq v1.0.0\n',
      ),
      f(
        'Cargo.toml',
        '[dependencies]\nserde = "1"\n[dev-dependencies]\ntokio = { version = "1" }\n',
      ),
      f(
        'pom.xml',
        '<dependency><groupId>org.springframework.boot</groupId><artifactId>spring-boot-starter-web</artifactId></dependency>',
      ),
      f(
        'build.gradle',
        'implementation \'org.postgresql:postgresql:42.0\'\ntestImplementation "junit:junit:4.13"\n',
      ),
      f('composer.json', JSON.stringify({ require: { php: '8', 'laravel/framework': '^11' } })),
      f('Gemfile', "gem 'rails', '7.1'\ngroup :test do\n  gem 'rspec'\nend\n"),
      f('App.csproj', '<PackageReference Include="Npgsql" Version="8.0" />'),
      f(
        'pubspec.yaml',
        'dependencies:\n  flutter:\n    sdk: flutter\n  http: ^1.0\ndev_dependencies:\n  test: any\n',
      ),
    ]);
    const names = deps.map((d) => `${d.ecosystem}:${d.name}${d.dev ? ':dev' : ''}`);
    expect(names).toEqual(
      expect.arrayContaining([
        'pypi:django',
        'pypi:psycopg2-binary',
        'go:github.com/gin-gonic/gin',
        'go:github.com/lib/pq',
        'cargo:serde',
        'cargo:tokio:dev',
        'maven:org.springframework.boot:spring-boot-starter-web',
        'gradle:org.postgresql:postgresql',
        'gradle:junit:junit:dev',
        'composer:laravel/framework',
        'rubygems:rails',
        'rubygems:rspec:dev',
        'nuget:Npgsql',
        'pub:flutter',
        'pub:test:dev',
      ]),
    );
    expect(names).not.toContain('composer:php');
  });

  it('parses pyproject dependencies across lines and poetry tables', () => {
    const deps = parsePyproject(
      f(
        'pyproject.toml',
        '[project]\nname = "x"\ndependencies = [\n  "fastapi>=0.110",\n  "sqlalchemy[asyncio]",\n]\n[project.optional-dependencies]\ndev = ["pytest"]\n[tool.poetry.dependencies]\npython = "^3.12"\nredis = "^5"\n',
      ),
    );
    expect(deps.map((d) => `${d.name}${d.dev ? ':dev' : ''}`)).toEqual([
      'fastapi',
      'sqlalchemy',
      'pytest:dev',
      'redis',
    ]);
  });

  it('survives malformed manifests', () => {
    expect(() =>
      declaredDependencies([
        f('package.json', '{not json'),
        f('composer.json', '[]'),
        f('pom.xml', '<dependency>'),
      ]),
    ).not.toThrow();
  });

  it('extracts README summaries without code blocks or badges', () => {
    const s = readmeSummary(
      '# Tool\n\n```sh\nrm -rf /\n```\n\n![badge](x)\n\nDoes **useful** things.\n',
    );
    expect(s).toMatchObject({ title: 'Tool', paragraph: 'Does useful things.' });
  });
});
