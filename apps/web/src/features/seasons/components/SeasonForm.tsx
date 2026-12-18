import { SEASON_LIMITS, SEASON_YEAR_LIMITS } from '@baseball-tournaments/contracts/baseball';
import { useEffect, useId, useRef, useState } from 'react';
import type { SubmitEvent } from 'react';
import Form from 'react-bootstrap/Form';

import { useTranslation } from '../../../core/i18n/use-translation';
import { ActionButton } from '../../../core/ui/ActionButton';
import { ErrorAlert } from '../../../core/ui/ErrorAlert';
import {
  checkSeasonForm,
  firstSeasonProblemField,
  type SeasonField,
  type SeasonFormProblems,
  type SeasonFormValues,
  seasonNameProblemText,
  seasonProblemsOf,
  yearProblemText,
} from '../season-form';

export interface SeasonFormProps {
  /** `create` asks for the year and the name; `edit` only renames: the year is fixed once created. */
  mode: 'create' | 'edit';
  initialValues: SeasonFormValues;
  /**
   * Sends the checked values. A rejection is shown: rules the API reports on a field next to it,
   * anything else (for example `SEASON_YEAR_TAKEN`) above the form.
   */
  onSubmit: (values: SeasonFormValues) => Promise<void>;
  onCancel: () => void;
}

const NO_PROBLEMS: SeasonFormProblems = {};

/**
 * Create or rename form of a season: the year (create only, inside `SEASON_YEAR_LIMITS`) and an
 * optional name. Without a name the season shows "Temporada <year>". The limits are checked before
 * sending and shown as help text linked to each field; a problem is shown next to its field, which
 * receives the focus. Its heading receives the focus when it opens.
 */
export function SeasonForm({ mode, initialValues, onSubmit, onCancel }: SeasonFormProps) {
  const { t } = useTranslation();
  const [values, setValues] = useState(initialValues);
  const [problems, setProblems] = useState(NO_PROBLEMS);
  const [error, setError] = useState<unknown>(null);
  const [submitting, setSubmitting] = useState(false);

  const id = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  const yearRef = useRef<HTMLInputElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  useEffect(() => {
    if (error !== null) {
      errorRef.current?.focus();
    }
  }, [error]);

  function focusField(field: SeasonField) {
    const refs = { year: yearRef, name: nameRef };
    refs[field].current?.focus();
  }

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) {
      return;
    }
    const checked = checkSeasonForm(values, mode === 'create');
    setProblems(checked);
    const first = firstSeasonProblemField(checked);
    if (first !== undefined) {
      focusField(first);
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      await onSubmit(values);
    } catch (caught: unknown) {
      const reported = seasonProblemsOf(caught);
      const field = reported === undefined ? undefined : firstSeasonProblemField(reported);
      if (reported === undefined || field === undefined) {
        setError(caught);
      } else {
        setProblems(reported);
        focusField(field);
      }
      // Only on failure: on success the parent closes the form.
      setSubmitting(false);
    }
  }

  function update(field: SeasonField, value: string) {
    setValues((current) => ({ ...current, [field]: value }));
  }

  const texts: Record<SeasonField, string | undefined> = {
    year: problems.year === undefined ? undefined : yearProblemText(problems.year, t),
    name: problems.name === undefined ? undefined : seasonNameProblemText(problems.name, t),
  };

  /** Props that link a field with its help and, when it has one, its problem. */
  function fieldA11y(field: SeasonField) {
    const helpId = `${id}-${field}-help`;
    const errorId = `${id}-${field}-error`;
    const invalid = texts[field] !== undefined;
    return {
      isInvalid: invalid,
      'aria-invalid': invalid,
      'aria-describedby': invalid ? `${errorId} ${helpId}` : helpId,
      helpId,
      errorId,
    };
  }

  const year = fieldA11y('year');
  const name = fieldA11y('name');
  const typedYear = values.year.trim() === '' ? '…' : values.year.trim();

  return (
    <section aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} ref={headingRef} tabIndex={-1}>
        {mode === 'create' ? t('seasons.form.createTitle') : t('seasons.form.editTitle')}
      </h2>
      {/* The summary receives the focus after a failed save; -1 keeps it out of the Tab order. */}
      <div ref={errorRef} tabIndex={-1}>
        {error !== null ? <ErrorAlert error={error} /> : null}
      </div>
      <Form noValidate onSubmit={(event) => void handleSubmit(event)}>
        {mode === 'create' ? (
          <Form.Group className="mb-3" controlId={`${id}-year`}>
            <Form.Label>{t('seasons.form.year')}</Form.Label>
            <Form.Control
              ref={yearRef}
              name="year"
              type="number"
              inputMode="numeric"
              min={SEASON_YEAR_LIMITS.min}
              max={SEASON_YEAR_LIMITS.max}
              step={1}
              size="lg"
              value={values.year}
              onChange={(event) => {
                update('year', event.target.value);
              }}
              isInvalid={year.isInvalid}
              aria-invalid={year['aria-invalid']}
              aria-describedby={year['aria-describedby']}
            />
            <Form.Text id={year.helpId}>
              {t('seasons.form.yearHelp', { min: SEASON_YEAR_LIMITS.min, max: SEASON_YEAR_LIMITS.max })}
            </Form.Text>
            <Form.Control.Feedback type="invalid" id={year.errorId}>
              {texts.year}
            </Form.Control.Feedback>
          </Form.Group>
        ) : (
          <p className="mb-3">{t('seasons.form.fixedYear', { year: values.year })}</p>
        )}
        <Form.Group className="mb-3" controlId={`${id}-name`}>
          <Form.Label>{t('seasons.form.name')}</Form.Label>
          <Form.Control
            ref={nameRef}
            name="name"
            size="lg"
            autoComplete="off"
            value={values.name}
            onChange={(event) => {
              update('name', event.target.value);
            }}
            isInvalid={name.isInvalid}
            aria-invalid={name['aria-invalid']}
            aria-describedby={name['aria-describedby']}
          />
          <Form.Text id={name.helpId}>
            {t('seasons.form.nameHelp', {
              max: SEASON_LIMITS.name.maxLength,
              label: t('seasons.defaultName', { year: typedYear }),
            })}
          </Form.Text>
          <Form.Control.Feedback type="invalid" id={name.errorId}>
            {texts.name}
          </Form.Control.Feedback>
        </Form.Group>
        <div className="action-group">
          <ActionButton type="submit" variant="primary" icon="check" disabled={submitting}>
            {submitting ? t('seasons.form.saving') : t('seasons.form.save')}
          </ActionButton>
          <ActionButton icon="close" type="button" onClick={onCancel} disabled={submitting}>
            {t('seasons.form.cancel')}
          </ActionButton>
        </div>
      </Form>
    </section>
  );
}
