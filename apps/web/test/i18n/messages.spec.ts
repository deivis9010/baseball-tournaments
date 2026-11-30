import { describe, expect, it } from 'vitest';

import { coreEn } from '../../src/core/i18n/locales/en';
import { coreEs } from '../../src/core/i18n/locales/es';
import { en } from '../../src/i18n/en';
import { es } from '../../src/i18n/es';
import { collectKeyPaths } from '../helpers/key-paths';

describe('app messages', () => {
  it('es and en have the same keys', () => {
    const esKeys = collectKeyPaths(es);

    const enKeys = collectKeyPaths(en);

    expect(enKeys).toEqual(esKeys);
  });

  // `mergeMessages` merges shallowly; its type already rejects an app namespace with a core name.
  // This runtime check is the safety net if that type is ever bypassed.
  it('keeps every core text in Spanish', () => {
    const appMessages = es;

    const coreMessages = coreEs;

    expect(appMessages).toMatchObject(coreMessages);
  });

  it('keeps every core text in English', () => {
    const appMessages = en;

    const coreMessages = coreEn;

    expect(appMessages).toMatchObject(coreMessages);
  });
});
