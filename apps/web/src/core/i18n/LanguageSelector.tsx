import './language-selector.css';

import { useId } from 'react';
import type { ChangeEvent } from 'react';
import Form from 'react-bootstrap/Form';

import { isLocale, SUPPORTED_LOCALES } from './types';
import { useTranslation } from './use-translation';

/**
 * Native select to change the UI language. Each language name is written and announced in its
 * own language. The provider stores the choice and updates `<html lang>`.
 */
export function LanguageSelector() {
  const { locale, setLocale, t } = useTranslation();
  const id = useId();

  function handleChange(event: ChangeEvent<HTMLSelectElement>) {
    const { value } = event.target;
    if (isLocale(value)) {
      setLocale(value);
    }
  }

  return (
    <Form.Group controlId={id}>
      <Form.Label visuallyHidden>{t('language.label')}</Form.Label>
      <Form.Select className="language-selector" value={locale} onChange={handleChange}>
        {SUPPORTED_LOCALES.map((option) => (
          <option key={option} value={option} lang={option}>
            {t(`language.names.${option}`)}
          </option>
        ))}
      </Form.Select>
    </Form.Group>
  );
}
