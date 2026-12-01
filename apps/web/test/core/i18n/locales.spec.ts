import { describe, expect, it } from 'vitest';

import { coreEn } from '../../../src/core/i18n/locales/en';
import { coreEs } from '../../../src/core/i18n/locales/es';
import { collectKeyPaths } from '../../helpers/key-paths';

describe('core messages', () => {
  it('es and en have the same keys', () => {
    const esKeys = collectKeyPaths(coreEs);

    const enKeys = collectKeyPaths(coreEn);

    expect(enKeys).toEqual(esKeys);
  });
});
