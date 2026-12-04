import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ProfileService } from '../../../core/src/profile-service.js';
import { describeProfileService } from '../../../core/src/test-support/service-contract.js';
import {
  fakeClock,
  sequentialIds,
  testHasher,
} from '../../../core/src/test-support/memory-store.js';
import { tempDir, testDrivers } from '../test-support/tmp.js';
import { migrate } from './migrations.js';
import { openDriver } from './open.js';
import { createSqlStore } from './repositories.js';

for (const driver of testDrivers()) {
  describeProfileService(`SQLite (${driver})`, () => {
    const tmp = tempDir();
    const db = openDriver(driver, join(tmp.dir, 'store.db'));
    migrate(db);
    const service = new ProfileService({
      store: createSqlStore(db),
      clock: fakeClock(),
      ids: sequentialIds(),
      hasher: testHasher,
    });
    return {
      service,
      cleanup: () => {
        db.close();
        tmp.cleanup();
      },
    };
  });

  describe(`SQLite store specifics (${driver})`, () => {
    it('rolls back a service operation that fails half-way', () => {
      const tmp = tempDir();
      const db = openDriver(driver, join(tmp.dir, 'store.db'));
      try {
        migrate(db);
        const service = new ProfileService({
          store: createSqlStore(db),
          clock: fakeClock(),
          ids: sequentialIds(),
          hasher: testHasher,
        });
        service.updateProfile({ fullName: 'A' });
        // achievement text fails validation after the achievement row was inserted
        expect(() => service.addAchievement({}, { locale: 'en', text: '' })).toThrow();
        expect(service.listAchievements()).toHaveLength(0);
        expect(service.getProfile()?.version).toBe(1);
      } finally {
        db.close();
        tmp.cleanup();
      }
    });

    it('persists across reopen', () => {
      const tmp = tempDir();
      const file = join(tmp.dir, 'store.db');
      try {
        let db = openDriver(driver, file);
        migrate(db);
        new ProfileService({
          store: createSqlStore(db),
          clock: fakeClock(),
          ids: sequentialIds(),
          hasher: testHasher,
        }).updateEligibility({
          workFromCountry: 'IR',
          needsSponsorship: false,
        });
        db.close();
        db = openDriver(driver, file);
        expect(createSqlStore(db).eligibility.get()).toMatchObject({
          workFromCountry: 'IR',
          needsSponsorship: false,
          relocationWilling: null,
        });
        db.close();
      } finally {
        tmp.cleanup();
      }
    });
  });
}
