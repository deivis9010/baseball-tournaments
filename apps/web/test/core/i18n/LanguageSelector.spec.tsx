import { fireEvent, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';

import { LanguageSelector } from '../../../src/core/i18n/LanguageSelector';
import { LOCALE_STORAGE_KEY } from '../../../src/core/i18n/locale-storage';
import { renderWithProviders } from '../../helpers/render-with-providers';

describe('LanguageSelector', () => {
  afterEach(() => {
    window.localStorage.clear();
    document.documentElement.lang = '';
  });

  it('is labelled in Spanish', () => {
    renderWithProviders(<LanguageSelector />, { locale: 'es' });

    const select = screen.getByRole('combobox', { name: 'Idioma' });

    expect(select).toBeInTheDocument();
  });

  it('is labelled in English', () => {
    renderWithProviders(<LanguageSelector />, { locale: 'en' });

    const select = screen.getByRole('combobox', { name: 'Language' });

    expect(select).toBeInTheDocument();
  });

  it('selects the current locale', () => {
    renderWithProviders(<LanguageSelector />, { locale: 'en' });

    const option = screen.getByRole('option', { name: 'English' });

    expect(option).toHaveProperty('selected', true);
  });

  it('names each language in its own language', () => {
    renderWithProviders(<LanguageSelector />, { locale: 'es' });

    const spanish = screen.getByRole('option', { name: 'Español' });
    const english = screen.getByRole('option', { name: 'English' });

    expect(spanish).toHaveAttribute('lang', 'es');
    expect(english).toHaveAttribute('lang', 'en');
  });

  it('switches the page language when English is chosen', async () => {
    const user = userEvent.setup();
    renderWithProviders(<LanguageSelector />, { locale: 'es' });

    await user.selectOptions(screen.getByRole('combobox', { name: 'Idioma' }), 'en');

    expect(screen.getByRole('combobox', { name: 'Language' })).toHaveValue('en');
    expect(document.documentElement.lang).toBe('en');
  });

  it('remembers the chosen language', async () => {
    const user = userEvent.setup();
    renderWithProviders(<LanguageSelector />, { locale: 'es' });

    await user.selectOptions(screen.getByRole('combobox', { name: 'Idioma' }), 'en');

    expect(window.localStorage.getItem(LOCALE_STORAGE_KEY)).toBe('en');
  });

  it('ignores a value that is not a supported language', () => {
    renderWithProviders(<LanguageSelector />, { locale: 'es' });
    const select = screen.getByRole('combobox', { name: 'Idioma' });

    fireEvent.change(select, { target: { value: 'fr' } });

    expect(screen.getByRole('combobox', { name: 'Idioma' })).toHaveValue('es');
    expect(window.localStorage.getItem(LOCALE_STORAGE_KEY)).toBeNull();
  });

  it('has a touch-sized style class and no inline style', () => {
    renderWithProviders(<LanguageSelector />, { locale: 'es' });

    const select = screen.getByRole('combobox', { name: 'Idioma' });

    expect(select).toHaveClass('language-selector');
    expect(select).not.toHaveAttribute('style');
  });
});
