import { describe, expect, it } from 'vitest';

import { mergeMessages } from '../../../src/core/i18n/merge-messages';

describe('mergeMessages', () => {
  it('keeps the core groups and adds the app groups', () => {
    const core = { language: { label: 'Idioma' } };
    const app = { app: { name: 'Pokbol' } };

    const merged = mergeMessages(core, app);

    expect(merged).toEqual({ language: { label: 'Idioma' }, app: { name: 'Pokbol' } });
  });

  it('does not change the core messages', () => {
    const core = { language: { label: 'Idioma' } };
    const app = { app: { name: 'Pokbol' } };

    mergeMessages(core, app);

    expect(core).toEqual({ language: { label: 'Idioma' } });
  });
});
