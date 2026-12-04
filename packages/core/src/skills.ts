import { normalizeText } from './i18n.js';

/**
 * Canonical skill catalog. Skills are stored by canonical id with English and Persian display
 * names, so matching works on job ads written in either language. Users may also add custom
 * skills (`custom:<slug>`) that are not in the catalog.
 */
export interface CatalogSkill {
  readonly id: string;
  readonly en: string;
  readonly fa: string;
  readonly aliases: readonly string[];
  readonly category: SkillCategory;
}

export type SkillCategory =
  'language' | 'runtime' | 'framework' | 'database' | 'cloud' | 'devops' | 'practice' | 'tool';

const s = (
  id: string,
  en: string,
  fa: string,
  category: SkillCategory,
  aliases: string[] = [],
): CatalogSkill => ({ id, en, fa, category, aliases });

export const SKILL_CATALOG: readonly CatalogSkill[] = [
  s('typescript', 'TypeScript', 'تایپ‌اسکریپت', 'language', ['ts']),
  s('javascript', 'JavaScript', 'جاوااسکریپت', 'language', ['js', 'ecmascript']),
  s('python', 'Python', 'پایتون', 'language', ['py']),
  s('go', 'Go', 'گو', 'language', ['golang']),
  s('java', 'Java', 'جاوا', 'language'),
  s('kotlin', 'Kotlin', 'کاتلین', 'language'),
  s('csharp', 'C#', 'سی‌شارپ', 'language', ['c sharp', 'csharp']),
  s('cpp', 'C++', 'سی‌پلاس‌پلاس', 'language', ['cpp', 'c plus plus']),
  s('c', 'C', 'سی', 'language'),
  s('rust', 'Rust', 'راست', 'language'),
  s('php', 'PHP', 'پی‌اچ‌پی', 'language'),
  s('ruby', 'Ruby', 'روبی', 'language'),
  s('swift', 'Swift', 'سوئیفت', 'language'),
  s('dart', 'Dart', 'دارت', 'language'),
  s('sql', 'SQL', 'اس‌کیو‌ال', 'language'),
  s('bash', 'Bash', 'بش', 'language', ['shell', 'shell scripting']),
  s('nodejs', 'Node.js', 'نود جی‌اس', 'runtime', ['node', 'node.js', 'nodejs']),
  s('deno', 'Deno', 'دنو', 'runtime'),
  s('bun', 'Bun', 'بان', 'runtime'),
  s('dotnet', '.NET', 'دات‌نت', 'runtime', ['.net', 'dotnet', '.net core']),
  s('react', 'React', 'ری‌اکت', 'framework', ['react.js', 'reactjs']),
  s('nextjs', 'Next.js', 'نکست جی‌اس', 'framework', ['next', 'next.js']),
  s('vue', 'Vue.js', 'ویو', 'framework', ['vue', 'vuejs', 'vue.js']),
  s('angular', 'Angular', 'انگولار', 'framework'),
  s('svelte', 'Svelte', 'اسولت', 'framework'),
  s('express', 'Express', 'اکسپرس', 'framework', ['express.js', 'expressjs']),
  s('nestjs', 'NestJS', 'نست جی‌اس', 'framework', ['nest', 'nest.js']),
  s('fastify', 'Fastify', 'فستیفای', 'framework'),
  s('django', 'Django', 'جنگو', 'framework'),
  s('flask', 'Flask', 'فلسک', 'framework'),
  s('fastapi', 'FastAPI', 'فست‌ای‌پی‌آی', 'framework'),
  s('spring', 'Spring', 'اسپرینگ', 'framework', ['spring boot', 'springboot']),
  s('laravel', 'Laravel', 'لاراول', 'framework'),
  s('rails', 'Ruby on Rails', 'روبی آن ریلز', 'framework', ['rails', 'ror']),
  s('aspnet', 'ASP.NET', 'ای‌اس‌پی دات‌نت', 'framework', ['asp.net', 'asp.net core']),
  s('flutter', 'Flutter', 'فلاتر', 'framework'),
  s('react-native', 'React Native', 'ری‌اکت نیتیو', 'framework', ['react native', 'rn']),
  s('graphql', 'GraphQL', 'گراف‌کیو‌ال', 'framework'),
  s('postgresql', 'PostgreSQL', 'پستگرس', 'database', ['postgres', 'postgresql', 'pg']),
  s('mysql', 'MySQL', 'مای‌اس‌کیو‌ال', 'database', ['mariadb']),
  s('sqlite', 'SQLite', 'اس‌کیولایت', 'database'),
  s('mongodb', 'MongoDB', 'مونگودی‌بی', 'database', ['mongo']),
  s('redis', 'Redis', 'ردیس', 'database'),
  s('elasticsearch', 'Elasticsearch', 'الستیک‌سرچ', 'database', ['elastic', 'opensearch']),
  s('kafka', 'Apache Kafka', 'کافکا', 'tool', ['kafka']),
  s('rabbitmq', 'RabbitMQ', 'ربیت‌ام‌کیو', 'tool'),
  s('aws', 'Amazon Web Services', 'آمازون وب سرویس', 'cloud', ['aws', 'amazon web services']),
  s('gcp', 'Google Cloud', 'گوگل کلاد', 'cloud', ['gcp', 'google cloud platform']),
  s('azure', 'Microsoft Azure', 'آژور', 'cloud', ['azure']),
  s('docker', 'Docker', 'داکر', 'devops'),
  s('kubernetes', 'Kubernetes', 'کوبرنتیز', 'devops', ['k8s']),
  s('terraform', 'Terraform', 'ترافرم', 'devops'),
  s('ansible', 'Ansible', 'انسیبل', 'devops'),
  s('ci-cd', 'CI/CD', 'سی‌آی/سی‌دی', 'devops', ['ci/cd', 'cicd', 'continuous integration']),
  s('github-actions', 'GitHub Actions', 'گیت‌هاب اکشنز', 'devops', ['github actions']),
  s('linux', 'Linux', 'لینوکس', 'tool'),
  s('git', 'Git', 'گیت', 'tool'),
  s('nginx', 'Nginx', 'انجین‌ایکس', 'tool'),
  s('rest-api', 'REST APIs', 'ای‌پی‌آی REST', 'practice', ['rest', 'restful', 'rest api']),
  s('grpc', 'gRPC', 'جی‌آر‌پی‌سی', 'practice'),
  s('microservices', 'Microservices', 'میکروسرویس', 'practice', ['microservice']),
  s('testing', 'Automated testing', 'تست خودکار', 'practice', ['unit testing', 'tdd']),
  s('system-design', 'System design', 'طراحی سیستم', 'practice', ['distributed systems']),
  s('security', 'Application security', 'امنیت نرم‌افزار', 'practice', ['appsec']),
  s('observability', 'Observability', 'مشاهده‌پذیری', 'practice', ['monitoring', 'logging']),
  s('mcp', 'Model Context Protocol', 'پروتکل MCP', 'practice', ['mcp']),
];

const INDEX: ReadonlyMap<string, CatalogSkill> = (() => {
  const map = new Map<string, CatalogSkill>();
  for (const skill of SKILL_CATALOG) {
    for (const key of [skill.id, skill.en, skill.fa, ...skill.aliases]) {
      map.set(skillKey(key), skill);
    }
  }
  return map;
})();

function skillKey(text: string): string {
  return normalizeText(text).toLowerCase().replace(/‌/g, '');
}

export function findCatalogSkill(input: string): CatalogSkill | undefined {
  return INDEX.get(skillKey(input));
}

export function slugify(text: string): string {
  return normalizeText(text)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}+#.]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

export interface ResolvedSkill {
  skillId: string;
  nameEn: string;
  nameFa: string | null;
  inCatalog: boolean;
}

/** Resolves user input ("Postgres", "پایتون") to a canonical skill, or a custom skill id. */
export function resolveSkill(input: string): ResolvedSkill {
  const trimmed = input.trim();
  const found = findCatalogSkill(trimmed);
  if (found) return { skillId: found.id, nameEn: found.en, nameFa: found.fa, inCatalog: true };
  const slug = slugify(trimmed);
  if (!slug) throw new TypeError('Skill name is empty');
  const persianScript = /[\u0600-\u06FF]/.test(trimmed);
  return {
    skillId: `custom:${slug}`,
    nameEn: trimmed,
    nameFa: persianScript ? trimmed : null,
    inCatalog: false,
  };
}
