import { CareerPilotError } from '../errors.js';
import { normalizeText } from '../i18n.js';
import type { ProfileService } from '../profile-service.js';
import { resolveSkill } from '../skills.js';
import type { EvidenceItem, ProfileUpdate } from './model.js';

export interface ApplyResult {
  applied: boolean;
  summary: string;
  entityId: string | null;
}

/**
 * Applies an approved profile update to the candidate profile. The caller must only pass items
 * the user just approved in the interactive review. Duplicates are skipped, never merged
 * silently.
 */
export function applyProfileUpdate(profile: ProfileService, item: EvidenceItem): ApplyResult {
  if (item.status !== 'approved' || item.approvedHash !== item.contentHash) {
    throw new CareerPilotError('INVALID_STATE', 'Only approved, unchanged items can be applied');
  }
  const update: ProfileUpdate | null = item.profileUpdate;
  if (!update) throw new CareerPilotError('VALIDATION', 'This item has no profile update');
  const same = (a: string | null | undefined, b: string | null | undefined) =>
    normalizeText(a ?? '').toLowerCase() === normalizeText(b ?? '').toLowerCase();
  switch (update.target) {
    case 'contact': {
      const patch: Record<string, unknown> = {};
      if (update.fullName) patch['fullName'] = update.fullName;
      if (update.email) patch['email'] = update.email;
      if (update.phone) patch['phone'] = update.phone;
      if (update.links?.length) {
        const existing = profile.getProfile()?.links ?? [];
        const urls = new Set(existing.map((l) => l.url));
        patch['links'] = [...existing, ...update.links.filter((l) => !urls.has(l.url))].slice(
          0,
          20,
        );
      }
      if (!profile.getProfile() && !patch['fullName']) {
        throw new CareerPilotError('VALIDATION', 'Create your profile with a name first');
      }
      profile.updateProfile(patch);
      return { applied: true, summary: 'Updated contact details', entityId: 'profile' };
    }
    case 'experience': {
      if (!update.startDate) {
        throw new CareerPilotError(
          'VALIDATION',
          'Edit this item to add a start date (YYYY or YYYY-MM) before applying it',
        );
      }
      const dup = profile
        .listExperiences()
        .find(
          (e) =>
            same(e.employerName, update.employerName) &&
            same(e.title, update.title) &&
            e.startDate === update.startDate,
        );
      if (dup) return { applied: false, summary: 'Already in your profile', entityId: dup.id };
      const created = profile.addExperience({
        employerName: update.employerName,
        title: update.title,
        startDate: update.startDate,
        endDate: update.current ? null : update.endDate,
        current: update.current,
      });
      return {
        applied: true,
        summary: `Added experience ${created.title} at ${created.employerName}`,
        entityId: created.id,
      };
    }
    case 'education': {
      const dup = profile
        .listEducation()
        .find((e) => same(e.institution, update.institution) && same(e.degree, update.degree));
      if (dup) return { applied: false, summary: 'Already in your profile', entityId: dup.id };
      const created = profile.addEducation({
        institution: update.institution,
        degree: update.degree,
        fieldOfStudy: update.fieldOfStudy,
        startDate: update.startDate,
        endDate: update.endDate,
      });
      return {
        applied: true,
        summary: `Added education at ${created.institution}`,
        entityId: created.id,
      };
    }
    case 'language': {
      if (!update.proficiency) {
        throw new CareerPilotError(
          'VALIDATION',
          'Edit this item to set a proficiency (native, c2, c1, b2, b1, a2 or a1) first',
        );
      }
      const lang = profile.setLanguage({
        languageCode: update.languageCode,
        proficiency: update.proficiency,
      });
      return { applied: true, summary: `Set language ${lang.languageCode}`, entityId: lang.id };
    }
  }
}

/** Adds the skill of an approved skill item to the profile skills, if it is not there yet. */
export function addApprovedSkill(profile: ProfileService, item: EvidenceItem): ApplyResult {
  if (
    item.kind !== 'skill' ||
    item.status !== 'approved' ||
    item.approvedHash !== item.contentHash
  ) {
    throw new CareerPilotError('INVALID_STATE', 'Only approved skill evidence can be added');
  }
  const resolved = resolveSkill(item.subject);
  const existing = profile
    .listSkills()
    .find((s) => s.skillId === (item.skillId ?? resolved.skillId));
  if (existing) return { applied: false, summary: 'Already in your skills', entityId: existing.id };
  const skill = profile.setSkill({ name: item.subject });
  return { applied: true, summary: `Added skill ${skill.nameEn}`, entityId: skill.id };
}
