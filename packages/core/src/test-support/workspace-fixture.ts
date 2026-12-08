import { EvidenceService, type EvidenceProposal } from '../evidence/service.js';
import type { ApprovalCheck } from '../evidence/model.js';
import { WorkspaceService } from '../workspace/service.js';
import { memoryEvidenceStore } from './memory-evidence-store.js';
import { fakeClock, memoryService, sequentialIds, testHasher } from './memory-store.js';
import { memoryWorkspaceStore } from './memory-workspace-store.js';

export const HUMAN: ApprovalCheck = {
  stdinIsTty: true,
  stdoutIsTty: true,
  hostMarkers: [],
  codeConfirmed: true,
};

export const JOB_EN = `Senior Backend Engineer

About us
We build payment infrastructure for small shops.

Requirements:
- 5+ years of experience with Node.js and TypeScript
- Experience with PostgreSQL and Redis
- Familiarity with Kubernetes
- Strong communication skills

Nice to have:
- Experience with Kafka
- GraphQL is a plus

What you'll do:
- Design REST APIs used by thousands of merchants

This is a full-time, remote role.`;

export const JOB_FA = `توسعه‌دهنده ارشد بک‌اند

شرایط احراز:
- حداقل ۳ سال سابقه کار با Go یا Node.js
- تسلط به PostgreSQL
- آشنایی با داکر و کوبرنتیز

امتیاز محسوب می‌شود:
- آشنایی با Kafka

همکاری به صورت تمام وقت و حضوری در تهران است.`;

/** A bilingual profile with positions, achievements, skills and approved evidence. */
export function workspaceFixture() {
  const { service: profile } = memoryService();
  const evidenceStore = memoryEvidenceStore();
  let n = 0;
  const evidence = new EvidenceService({
    store: evidenceStore,
    clock: fakeClock(),
    ids: { newId: () => `ev-${++n}` },
    hasher: testHasher,
  });
  const workspace = new WorkspaceService({
    store: memoryWorkspaceStore(),
    clock: fakeClock(Date.UTC(2026, 11, 8, 9, 0, 0)),
    ids: sequentialIds(),
    hasher: testHasher,
    profile,
    evidence,
  });
  profile.updateProfile({
    fullName: 'Sara Ahmadi',
    email: 'sara@example.com',
    city: 'Tehran',
    countryCode: 'IR',
    defaultLocale: 'en',
  });
  profile.updatePreferences({ resumeLocales: ['en', 'fa'] });
  const text = (
    entityType: 'profile' | 'experience' | 'achievement' | 'education',
    entityId: string,
    field: string,
    en: string,
    fa?: string,
  ) => {
    profile.setText({ entityType, entityId, field, locale: 'en', text: en });
    if (fa) {
      profile.setText({
        entityType,
        entityId,
        field,
        locale: 'fa',
        text: fa,
        translationOf: ['en'],
      });
    }
  };
  text('profile', 'profile', 'headline', 'Backend developer', 'توسعه‌دهنده بک‌اند');
  text(
    'profile',
    'profile',
    'summary',
    'Backend developer with 5 years of experience building APIs in Node.js and PostgreSQL.',
    'توسعه‌دهنده بک‌اند با ۵ سال سابقه ساخت API با Node.js و PostgreSQL.',
  );
  const current = profile.addExperience({
    employerName: 'Digikala',
    title: 'Senior Backend Developer',
    employmentType: 'full_time',
    startDate: '2021-03',
    current: true,
    city: 'Tehran',
    countryCode: 'IR',
  });
  text(
    'experience',
    current.id,
    'description',
    'Built order services in Node.js and TypeScript.',
    'ساخت سرویس‌های سفارش با Node.js و TypeScript.',
  );
  const old = profile.addExperience({
    employerName: 'Snapp',
    title: 'Backend Developer',
    employmentType: 'full_time',
    startDate: '2019-01',
    endDate: '2021-02',
    city: 'Tehran',
    countryCode: 'IR',
  });
  text(
    'experience',
    old.id,
    'description',
    'Maintained PHP services and MySQL databases.',
    'نگهداری سرویس‌های PHP و پایگاه‌داده MySQL.',
  );
  const fast = profile.addAchievement(
    { experienceId: current.id, metricValue: 40, metricUnit: '%' },
    { locale: 'en', text: 'Cut API response time by 40% with Redis caching.' },
  );
  profile.setText({
    entityType: 'achievement',
    entityId: fast.id,
    field: 'text',
    locale: 'fa',
    text: 'کاهش ۴۰٪ زمان پاسخ API با کش Redis.',
    translationOf: ['en'],
  });
  const team = profile.addAchievement(
    { experienceId: current.id, metricValue: 4, metricUnit: 'engineers' },
    { locale: 'en', text: 'Mentored 4 engineers.' },
  );
  profile.setText({
    entityType: 'achievement',
    entityId: team.id,
    field: 'text',
    locale: 'fa',
    text: 'راهنمایی ۴ مهندس.',
    translationOf: ['en'],
  });
  const edu = profile.addEducation({
    institution: 'University of Tehran',
    degree: 'BSc',
    fieldOfStudy: 'Computer Engineering',
    startDate: '2014',
    endDate: '2018',
  });
  for (const s of ['TypeScript', 'Node.js', 'PostgreSQL', 'Redis', 'PHP', 'MySQL']) {
    profile.setSkill({ name: s });
  }
  profile.setLanguage({ languageCode: 'en', proficiency: 'c1' });
  profile.setLanguage({ languageCode: 'fa', proficiency: 'native' });

  const projectProposal = (over: Partial<EvidenceProposal>): EvidenceProposal => ({
    kind: 'skill',
    skillId: 'docker',
    subject: 'Docker',
    description: 'Project "shop-api" has a Dockerfile and docker-compose.yml.',
    basis: 'observed',
    confidence: 'high',
    source: {
      type: 'project_file',
      projectId: 'p-shared',
      scanId: 's1',
      importId: null,
      path: 'Dockerfile',
      line: 1,
      excerpt: 'FROM node:24',
      reference: null,
    },
    dedupeKey: 'scan:p-shared:docker',
    ...over,
  });
  const { items } = evidence.propose(
    [
      projectProposal({}),
      projectProposal({
        skillId: 'kafka',
        subject: 'Apache Kafka',
        description: 'Project "private-tool" consumes Kafka topics.',
        source: {
          type: 'project_file',
          projectId: 'p-private',
          scanId: 's2',
          importId: null,
          path: 'src/consumer.ts',
          line: 3,
          excerpt: "import { Kafka } from 'kafkajs'",
          reference: null,
        },
        dedupeKey: 'scan:p-private:kafka',
      }),
      projectProposal({
        skillId: 'graphql',
        subject: 'GraphQL',
        description: 'Proposed only, never approved.',
        dedupeKey: 'scan:p-shared:graphql',
      }),
    ],
    'scanner',
  );
  for (const item of items.slice(0, 2)) evidence.approve(item.id, item.contentHash, HUMAN);
  // Projects: one shared with AI hosts, one not. Registered through the store directly because
  // registration validates real folders.
  const store = (profile as unknown as { store: { projectFolders: { insert(p: unknown): void } } })
    .store;
  const now = '2026-12-01T00:00:00.000Z';
  store.projectFolders.insert({
    id: 'p-shared',
    name: 'shop-api',
    path: '/x/shop-api',
    realPath: '/x/shop-api',
    lastScannedAt: now,
    aiSharing: 'summary',
    createdAt: now,
    updatedAt: now,
  });
  store.projectFolders.insert({
    id: 'p-private',
    name: 'private-tool',
    path: '/x/private',
    realPath: '/x/private',
    lastScannedAt: now,
    aiSharing: 'none',
    createdAt: now,
    updatedAt: now,
  });

  return {
    profile,
    evidence,
    workspace,
    ids: { current: current.id, old: old.id, fast: fast.id, team: team.id, edu: edu.id },
    evidenceIds: {
      docker: items[0]?.id ?? '',
      kafka: items[1]?.id ?? '',
      graphql: items[2]?.id ?? '',
    },
  };
}
