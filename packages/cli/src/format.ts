import { countryName, formatPartialDate, type Locale, type ProfileView } from '@careerpilot/core';

export function json(value: unknown): string {
  return JSON.stringify(value, null, 2);
}

export function bytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export function shortId(id: string): string {
  return id.slice(0, 8);
}

function range(start: string | null, end: string | null, current: boolean, locale: Locale): string {
  const f = (d: string | null) => (d ? formatPartialDate(d, locale) : '?');
  if (!start && !end) return '';
  const tail = current ? (locale === 'fa' ? 'اکنون' : 'present') : f(end);
  return `${f(start)} – ${tail}`;
}

/** Plain-text rendering of the profile for the terminal. */
export function renderProfile(view: ProfileView): string {
  const l = view.locale;
  const lines: string[] = [];
  const note = (v: {
    stale: boolean;
    fallback: boolean;
    locale: Locale | null;
    status: string | null;
  }) =>
    [
      v.fallback && v.locale ? `[${v.locale}]` : '',
      v.stale ? '[translation outdated]' : '',
      v.status === 'draft' ? '[draft]' : '',
    ]
      .filter(Boolean)
      .join(' ');
  if (!view.profile) {
    return 'No profile yet. Create one with: careerpilot profile set --name "Your Name"';
  }
  const p = view.profile;
  lines.push(p.fullName);
  if (p.headline.text) lines.push(`${p.headline.text} ${note(p.headline)}`.trim());
  const contact = [
    p.email,
    p.phone,
    [p.city, p.countryCode ? countryName(p.countryCode, l) : null].filter(Boolean).join(', '),
  ]
    .filter(Boolean)
    .join(' · ');
  if (contact) lines.push(contact);
  for (const link of p.links) lines.push(`${link.label}: ${link.url}`);
  if (p.summary.text) lines.push('', `${p.summary.text} ${note(p.summary)}`.trim());

  if (view.experiences.length) {
    lines.push('', l === 'fa' ? 'سوابق کاری' : 'Experience');
    for (const e of view.experiences) {
      lines.push(
        `  [${shortId(e.id)}] ${e.title} — ${e.employerName} (${range(e.startDate, e.endDate, e.current, l)})`,
      );
      if (e.description.text)
        lines.push(`      ${e.description.text} ${note(e.description)}`.trimEnd());
      for (const a of e.achievements)
        lines.push(`      • ${a.text.text ?? ''} ${note(a.text)}`.trimEnd());
    }
  }
  if (view.otherAchievements.length) {
    lines.push('', l === 'fa' ? 'دستاوردها' : 'Achievements');
    for (const a of view.otherAchievements)
      lines.push(`  • [${shortId(a.id)}] ${a.text.text ?? ''} ${note(a.text)}`.trimEnd());
  }
  if (view.education.length) {
    lines.push('', l === 'fa' ? 'تحصیلات' : 'Education');
    for (const e of view.education) {
      const what = [e.degree, e.fieldOfStudy].filter(Boolean).join(', ');
      lines.push(
        `  [${shortId(e.id)}] ${e.institution}${what ? ` — ${what}` : ''} ${range(e.startDate, e.endDate, false, l)}`.trimEnd(),
      );
    }
  }
  if (view.skills.length) {
    lines.push('', l === 'fa' ? 'مهارت‌ها' : 'Skills');
    lines.push(
      '  ' + view.skills.map((s) => s.displayName + (s.level ? ` (${s.level})` : '')).join(', '),
    );
  }
  if (view.languages.length) {
    lines.push('', l === 'fa' ? 'زبان‌ها' : 'Languages');
    lines.push('  ' + view.languages.map((x) => `${x.languageCode} ${x.proficiency}`).join(', '));
  }
  if (view.staleTranslations > 0) {
    lines.push(
      '',
      `${view.staleTranslations} translation(s) are out of date. See: careerpilot text list --stale`,
    );
  }
  return lines.join('\n');
}
