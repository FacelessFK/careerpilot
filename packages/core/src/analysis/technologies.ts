import type { Ecosystem, FindingCategory } from './types.js';

/**
 * Known packages that indicate a technology. A package is matched by exact name or by prefix
 * (names ending in "*"). `modules` are the import names to look for in source files; when a
 * declared package is also imported, the finding is directly observed.
 */
export interface KnownPackage {
  ecosystem: Ecosystem;
  names: readonly string[];
  /** Catalog skill id, or a custom:<slug> id for technologies outside the catalog. */
  skillId: string;
  name: string;
  category: FindingCategory;
  /** Import roots (npm, pypi) or module path prefixes (go). Defaults to the package names. */
  modules?: readonly string[];
  /** For ecosystems without import parsing: a pattern that shows the package is used in code. */
  codePattern?: RegExp;
}

const k = (
  ecosystem: Ecosystem,
  names: string[],
  skillId: string,
  name: string,
  category: FindingCategory,
  extra: Partial<Pick<KnownPackage, 'modules' | 'codePattern'>> = {},
): KnownPackage => ({ ecosystem, names, skillId, name, category, ...extra });

export const KNOWN_PACKAGES: readonly KnownPackage[] = [
  // npm
  k('npm', ['react', 'react-dom'], 'react', 'React', 'framework'),
  k('npm', ['next'], 'nextjs', 'Next.js', 'framework'),
  k('npm', ['vue'], 'vue', 'Vue.js', 'framework'),
  k('npm', ['nuxt'], 'custom:nuxt', 'Nuxt', 'framework'),
  k('npm', ['@angular/core'], 'angular', 'Angular', 'framework'),
  k('npm', ['svelte', '@sveltejs/kit'], 'svelte', 'Svelte', 'framework'),
  k('npm', ['react-native'], 'react-native', 'React Native', 'framework'),
  k('npm', ['express'], 'express', 'Express', 'framework'),
  k('npm', ['@nestjs/core'], 'nestjs', 'NestJS', 'framework'),
  k('npm', ['fastify'], 'fastify', 'Fastify', 'framework'),
  k('npm', ['koa'], 'custom:koa', 'Koa', 'framework'),
  k('npm', ['hono'], 'custom:hono', 'Hono', 'framework'),
  k('npm', ['electron'], 'custom:electron', 'Electron', 'framework'),
  k(
    'npm',
    ['graphql', '@apollo/server', 'apollo-server', '@apollo/client'],
    'graphql',
    'GraphQL',
    'api',
  ),
  k('npm', ['@grpc/grpc-js'], 'grpc', 'gRPC', 'api'),
  k('npm', ['pg', 'postgres', 'pg-promise'], 'postgresql', 'PostgreSQL', 'database'),
  k('npm', ['mysql', 'mysql2', 'mariadb'], 'mysql', 'MySQL', 'database'),
  k('npm', ['mongodb', 'mongoose'], 'mongodb', 'MongoDB', 'database'),
  k('npm', ['redis', 'ioredis'], 'redis', 'Redis', 'database'),
  k('npm', ['better-sqlite3', 'sqlite3', 'sqlite'], 'sqlite', 'SQLite', 'database'),
  k('npm', ['@elastic/elasticsearch'], 'elasticsearch', 'Elasticsearch', 'database'),
  k('npm', ['prisma', '@prisma/client'], 'custom:prisma', 'Prisma', 'library', {
    modules: ['@prisma/client'],
  }),
  k('npm', ['typeorm'], 'custom:typeorm', 'TypeORM', 'library'),
  k('npm', ['sequelize'], 'custom:sequelize', 'Sequelize', 'library'),
  k('npm', ['drizzle-orm'], 'custom:drizzle-orm', 'Drizzle ORM', 'library'),
  k('npm', ['kafkajs'], 'kafka', 'Apache Kafka', 'messaging'),
  k('npm', ['amqplib'], 'rabbitmq', 'RabbitMQ', 'messaging'),
  k('npm', ['@aws-sdk/*', 'aws-sdk'], 'aws', 'Amazon Web Services', 'cloud'),
  k('npm', ['@google-cloud/*'], 'gcp', 'Google Cloud', 'cloud'),
  k('npm', ['@azure/*'], 'azure', 'Microsoft Azure', 'cloud'),
  k('npm', ['@modelcontextprotocol/sdk'], 'mcp', 'Model Context Protocol', 'api'),
  k('npm', ['jest'], 'custom:jest', 'Jest', 'testing'),
  k('npm', ['vitest'], 'custom:vitest', 'Vitest', 'testing'),
  k('npm', ['mocha'], 'custom:mocha', 'Mocha', 'testing'),
  k('npm', ['@playwright/test', 'playwright'], 'custom:playwright', 'Playwright', 'testing'),
  k('npm', ['cypress'], 'custom:cypress', 'Cypress', 'testing'),
  // PyPI
  k('pypi', ['django'], 'django', 'Django', 'framework'),
  k('pypi', ['flask'], 'flask', 'Flask', 'framework'),
  k('pypi', ['fastapi'], 'fastapi', 'FastAPI', 'framework'),
  k(
    'pypi',
    ['psycopg2', 'psycopg2-binary', 'psycopg', 'asyncpg'],
    'postgresql',
    'PostgreSQL',
    'database',
    {
      modules: ['psycopg2', 'psycopg', 'asyncpg'],
    },
  ),
  k('pypi', ['pymysql', 'mysqlclient', 'mysql-connector-python'], 'mysql', 'MySQL', 'database', {
    modules: ['pymysql', 'MySQLdb', 'mysql'],
  }),
  k('pypi', ['pymongo', 'motor'], 'mongodb', 'MongoDB', 'database'),
  k('pypi', ['redis'], 'redis', 'Redis', 'database'),
  k('pypi', ['sqlalchemy'], 'custom:sqlalchemy', 'SQLAlchemy', 'library'),
  k('pypi', ['celery'], 'custom:celery', 'Celery', 'messaging'),
  k('pypi', ['boto3', 'botocore'], 'aws', 'Amazon Web Services', 'cloud'),
  k('pypi', ['grpcio'], 'grpc', 'gRPC', 'api', { modules: ['grpc'] }),
  k('pypi', ['kafka-python', 'confluent-kafka'], 'kafka', 'Apache Kafka', 'messaging', {
    modules: ['kafka', 'confluent_kafka'],
  }),
  k('pypi', ['pika'], 'rabbitmq', 'RabbitMQ', 'messaging'),
  k('pypi', ['pytest'], 'custom:pytest', 'pytest', 'testing'),
  k('pypi', ['numpy'], 'custom:numpy', 'NumPy', 'library'),
  k('pypi', ['pandas'], 'custom:pandas', 'pandas', 'library'),
  k('pypi', ['torch'], 'custom:pytorch', 'PyTorch', 'library'),
  k('pypi', ['tensorflow'], 'custom:tensorflow', 'TensorFlow', 'library'),
  k('pypi', ['scikit-learn'], 'custom:scikit-learn', 'scikit-learn', 'library', {
    modules: ['sklearn'],
  }),
  // Go
  k('go', ['github.com/gin-gonic/gin'], 'custom:gin', 'Gin', 'framework'),
  k('go', ['github.com/labstack/echo*'], 'custom:echo', 'Echo', 'framework'),
  k('go', ['github.com/gofiber/fiber*'], 'custom:fiber', 'Fiber', 'framework'),
  k('go', ['github.com/lib/pq', 'github.com/jackc/pgx*'], 'postgresql', 'PostgreSQL', 'database'),
  k('go', ['github.com/go-sql-driver/mysql'], 'mysql', 'MySQL', 'database'),
  k(
    'go',
    ['github.com/redis/go-redis*', 'github.com/go-redis/redis*'],
    'redis',
    'Redis',
    'database',
  ),
  k('go', ['go.mongodb.org/mongo-driver*'], 'mongodb', 'MongoDB', 'database'),
  k('go', ['gorm.io/gorm'], 'custom:gorm', 'GORM', 'library'),
  k('go', ['google.golang.org/grpc'], 'grpc', 'gRPC', 'api'),
  k(
    'go',
    ['github.com/segmentio/kafka-go', 'github.com/IBM/sarama', 'github.com/Shopify/sarama'],
    'kafka',
    'Apache Kafka',
    'messaging',
  ),
  k('go', ['github.com/aws/aws-sdk-go*'], 'aws', 'Amazon Web Services', 'cloud'),
  // JVM
  k(
    'maven',
    ['org.springframework.boot:*', 'org.springframework:*'],
    'spring',
    'Spring',
    'framework',
    {
      codePattern: /import\s+org\.springframework\./,
    },
  ),
  k(
    'gradle',
    ['org.springframework.boot:*', 'org.springframework:*'],
    'spring',
    'Spring',
    'framework',
    {
      codePattern: /import\s+org\.springframework\./,
    },
  ),
  k('maven', ['org.postgresql:postgresql'], 'postgresql', 'PostgreSQL', 'database'),
  k('gradle', ['org.postgresql:postgresql'], 'postgresql', 'PostgreSQL', 'database'),
  k(
    'maven',
    ['com.mysql:mysql-connector-j', 'mysql:mysql-connector-java'],
    'mysql',
    'MySQL',
    'database',
  ),
  k('maven', ['org.apache.kafka:*'], 'kafka', 'Apache Kafka', 'messaging', {
    codePattern: /import\s+org\.apache\.kafka\./,
  }),
  k('gradle', ['org.apache.kafka:*'], 'kafka', 'Apache Kafka', 'messaging', {
    codePattern: /import\s+org\.apache\.kafka\./,
  }),
  k('maven', ['org.junit.jupiter:*', 'junit:junit'], 'custom:junit', 'JUnit', 'testing'),
  k('gradle', ['org.junit.jupiter:*', 'junit:junit'], 'custom:junit', 'JUnit', 'testing'),
  // PHP, Ruby, .NET, Dart
  k('composer', ['laravel/framework'], 'laravel', 'Laravel', 'framework', {
    codePattern: /use\s+Illuminate\\/,
  }),
  k('composer', ['symfony/framework-bundle'], 'custom:symfony', 'Symfony', 'framework'),
  k('composer', ['phpunit/phpunit'], 'custom:phpunit', 'PHPUnit', 'testing'),
  k('rubygems', ['rails'], 'rails', 'Ruby on Rails', 'framework'),
  k('rubygems', ['pg'], 'postgresql', 'PostgreSQL', 'database'),
  k('rubygems', ['rspec', 'rspec-rails'], 'custom:rspec', 'RSpec', 'testing'),
  k('nuget', ['Microsoft.AspNetCore.*'], 'aspnet', 'ASP.NET', 'framework', {
    codePattern: /using\s+Microsoft\.AspNetCore/,
  }),
  k(
    'nuget',
    ['Microsoft.EntityFrameworkCore*'],
    'custom:entity-framework',
    'Entity Framework',
    'library',
  ),
  k('nuget', ['Npgsql*'], 'postgresql', 'PostgreSQL', 'database'),
  k(
    'nuget',
    ['xunit*', 'NUnit*', 'MSTest.*'],
    'custom:dotnet-testing',
    '.NET unit testing',
    'testing',
  ),
  k('pub', ['flutter'], 'flutter', 'Flutter', 'framework', {
    codePattern: /import\s+['"]package:flutter\//,
  }),
];

export function packageMatches(pattern: string, name: string): boolean {
  if (pattern.endsWith('*')) return name.startsWith(pattern.slice(0, -1));
  return pattern === name;
}

export function knownPackageFor(ecosystem: Ecosystem, name: string): KnownPackage | undefined {
  return KNOWN_PACKAGES.find(
    (p) => p.ecosystem === ecosystem && p.names.some((n) => packageMatches(n, name)),
  );
}

/** Docker image names (without registry or tag) that indicate a backing service. */
export const KNOWN_IMAGES: readonly {
  pattern: RegExp;
  skillId: string;
  name: string;
  category: FindingCategory;
}[] = [
  {
    pattern: /(^|\/)(postgres|postgis\/postgis|bitnami\/postgresql)$/,
    skillId: 'postgresql',
    name: 'PostgreSQL',
    category: 'database',
  },
  {
    pattern: /(^|\/)(mysql|mariadb|bitnami\/mysql)$/,
    skillId: 'mysql',
    name: 'MySQL',
    category: 'database',
  },
  {
    pattern: /(^|\/)(mongo|bitnami\/mongodb)$/,
    skillId: 'mongodb',
    name: 'MongoDB',
    category: 'database',
  },
  {
    pattern: /(^|\/)(redis|bitnami\/redis|valkey\/valkey)$/,
    skillId: 'redis',
    name: 'Redis',
    category: 'database',
  },
  {
    pattern: /(^|\/)(elasticsearch|elasticsearch\/elasticsearch|opensearchproject\/opensearch)$/,
    skillId: 'elasticsearch',
    name: 'Elasticsearch',
    category: 'database',
  },
  { pattern: /(^|\/)(rabbitmq)$/, skillId: 'rabbitmq', name: 'RabbitMQ', category: 'messaging' },
  {
    pattern: /(^|\/)(kafka|confluentinc\/cp-kafka|bitnami\/kafka|apache\/kafka)$/,
    skillId: 'kafka',
    name: 'Apache Kafka',
    category: 'messaging',
  },
  { pattern: /(^|\/)(nginx)$/, skillId: 'nginx', name: 'Nginx', category: 'infrastructure' },
];

/** Technology names looked for in documentation, to report mentions that lack evidence. */
export const DOC_MENTION_NAMES: readonly { skillId: string; pattern: RegExp }[] = [
  { skillId: 'kubernetes', pattern: /\bkubernetes\b|\bk8s\b/i },
  { skillId: 'docker', pattern: /\bdocker\b/i },
  { skillId: 'terraform', pattern: /\bterraform\b/i },
  { skillId: 'aws', pattern: /\baws\b|amazon web services/i },
  { skillId: 'postgresql', pattern: /\bpostgres(ql)?\b/i },
  { skillId: 'mongodb', pattern: /\bmongo(db)?\b/i },
  { skillId: 'redis', pattern: /\bredis\b/i },
  { skillId: 'kafka', pattern: /\bkafka\b/i },
  { skillId: 'graphql', pattern: /\bgraphql\b/i },
  { skillId: 'react', pattern: /\breact\b/i },
  { skillId: 'microservices', pattern: /\bmicroservices?\b/i },
];
