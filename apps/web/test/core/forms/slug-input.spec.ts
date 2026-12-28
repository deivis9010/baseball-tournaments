import { describe, expect, it } from 'vitest';

import { finishSlugInput, toSlugInput } from '../../../src/core/forms/slug-input';

describe('toSlugInput', () => {
  it('lowercases what is typed', () => {
    expect(toSlugInput('FAKE-League')).toBe('fake-league');
  });

  it('turns spaces and underscores into a single hyphen', () => {
    expect(toSlugInput('fake  league_two')).toBe('fake-league-two');
  });

  it('removes accents and other characters the pattern does not allow', () => {
    expect(toSlugInput('Categoría Ñandú!')).toBe('categoria-nandu');
  });

  it('keeps a hyphen typed at the end, so the user can keep typing after it', () => {
    expect(toSlugInput('fake-')).toBe('fake-');
  });

  it('drops a hyphen typed first and collapses repeated hyphens', () => {
    expect(toSlugInput('--fake---league')).toBe('fake-league');
  });

  it('leaves a valid slug as it is', () => {
    expect(toSlugInput('fake-league-2026')).toBe('fake-league-2026');
  });
});

describe('finishSlugInput', () => {
  it('removes the hyphens and spaces at the end', () => {
    expect(finishSlugInput(' fake-league-- ')).toBe('fake-league');
  });

  it('keeps a slug that does not end in a hyphen', () => {
    expect(finishSlugInput('fake-league')).toBe('fake-league');
  });
});
