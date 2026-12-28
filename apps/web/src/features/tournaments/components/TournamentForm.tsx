import {
  type CategoryResponse,
  type SeasonResponse,
  TOURNAMENT_LIMITS,
  tournamentDateBounds,
} from '@baseball-tournaments/contracts/baseball';
import { useEffect, useId, useRef, useState } from 'react';
import type { SubmitEvent } from 'react';
import Form from 'react-bootstrap/Form';

import { formatCalendarDate } from '../../../core/dates/calendar-date';
import { finishSlugInput, toSlugInput } from '../../../core/forms/slug-input';
import { useTranslation } from '../../../core/i18n/use-translation';
import { ActionButton } from '../../../core/ui/ActionButton';
import { ErrorAlert } from '../../../core/ui/ErrorAlert';
import { seasonLabel } from '../../seasons/season-labels';
import {
  checkTournamentForm,
  firstTournamentProblemField,
  type TournamentField,
  type TournamentFormProblems,
  type TournamentFormValues,
  tournamentProblemsOf,
  tournamentProblemText,
} from '../tournament-form';

export interface TournamentFormProps {
  /** `create` lets the season be chosen; `edit` shows it fixed: a tournament never changes season. */
  mode: 'create' | 'edit';
  initialValues: TournamentFormValues;
  /**
   * On create, the seasons offered (only the open ones); on edit, any list that holds the tournament's
   * season, to show it and check the dates against its year.
   */
  seasons: readonly SeasonResponse[];
  /** The league's categories. Only active ones are offered, plus the current one on edit. */
  categories: readonly CategoryResponse[];
  /**
   * Sends the checked values. A rejection is shown: rules the API reports on a field next to it,
   * anything else (for example `TOURNAMENT_NAME_TAKEN` or `SEASON_FINISHED`) above the form.
   */
  onSubmit: (values: TournamentFormValues) => Promise<void>;
  onCancel: () => void;
}

const NO_PROBLEMS: TournamentFormProblems = {};

/**
 * Create or edit form of a tournament: season (create only), active category, name, slug and the
 * start and end dates. The date fields show the range the season's year allows (start inside the
 * year, end up to `tournamentDateBounds`) as help and as their `min`/`max`, and the dates are checked
 * with `validateTournamentDates` before sending, as the API does. A problem is shown next to its
 * field, which receives the focus. Its heading receives the focus when it opens.
 */
export function TournamentForm({ mode, initialValues, seasons, categories, onSubmit, onCancel }: TournamentFormProps) {
  const { t, locale } = useTranslation();
  const [values, setValues] = useState(initialValues);
  const [problems, setProblems] = useState(NO_PROBLEMS);
  const [error, setError] = useState<unknown>(null);
  const [submitting, setSubmitting] = useState(false);

  const id = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  const seasonRef = useRef<HTMLSelectElement>(null);
  const categoryRef = useRef<HTMLSelectElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const slugRef = useRef<HTMLInputElement>(null);
  const startsOnRef = useRef<HTMLInputElement>(null);
  const endsOnRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  useEffect(() => {
    if (error !== null) {
      errorRef.current?.focus();
    }
  }, [error]);

  const season = seasons.find(({ id: seasonId }) => seasonId === values.seasonId);
  const seasonYear = season?.year;
  const bounds = seasonYear === undefined ? undefined : tournamentDateBounds(seasonYear);
  const formatDate = (date: string) => formatCalendarDate(date, locale);
  // Active categories, plus the current one on edit: keeping an inactive category is allowed.
  const categoryOptions = categories.filter(
    (category) => category.active || (mode === 'edit' && category.id === initialValues.categoryId),
  );

  function focusField(field: TournamentField) {
    const refs = {
      seasonId: seasonRef,
      categoryId: categoryRef,
      name: nameRef,
      slug: slugRef,
      startsOn: startsOnRef,
      endsOn: endsOnRef,
    };
    refs[field].current?.focus();
  }

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) {
      return;
    }
    // The slug keeps a hyphen typed at the end; it is removed here, before the check and the send.
    const finished = { ...values, slug: finishSlugInput(values.slug) };
    setValues(finished);
    const checked = checkTournamentForm(finished, seasonYear);
    setProblems(checked);
    const first = firstTournamentProblemField(checked);
    if (first !== undefined) {
      focusField(first);
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      await onSubmit(finished);
    } catch (caught: unknown) {
      const reported = tournamentProblemsOf(caught);
      const field = reported === undefined ? undefined : firstTournamentProblemField(reported);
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

  function update(field: TournamentField, value: string) {
    setValues((current) => ({ ...current, [field]: value }));
  }

  /** Props that link a field with its help and, when it has one, its problem. */
  function fieldA11y(field: TournamentField) {
    const helpId = `${id}-${field}-help`;
    const errorId = `${id}-${field}-error`;
    const text = tournamentProblemText(field, problems, seasonYear, t, formatDate);
    const invalid = text !== undefined;
    return {
      text,
      isInvalid: invalid,
      'aria-invalid': invalid,
      'aria-describedby': invalid ? `${errorId} ${helpId}` : helpId,
      helpId,
      errorId,
    };
  }

  const seasonField = fieldA11y('seasonId');
  const category = fieldA11y('categoryId');
  const name = fieldA11y('name');
  const slug = fieldA11y('slug');
  const startsOn = fieldA11y('startsOn');
  const endsOn = fieldA11y('endsOn');

  return (
    <section aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} ref={headingRef} tabIndex={-1}>
        {mode === 'create' ? t('tournaments.form.createTitle') : t('tournaments.form.editTitle')}
      </h2>
      {/* The summary receives the focus after a failed save; -1 keeps it out of the Tab order. */}
      <div ref={errorRef} tabIndex={-1}>
        {error !== null ? <ErrorAlert error={error} /> : null}
      </div>
      <Form noValidate onSubmit={(event) => void handleSubmit(event)}>
        {mode === 'create' ? (
          <Form.Group className="mb-3" controlId={`${id}-season`}>
            <Form.Label>{t('tournaments.form.season')}</Form.Label>
            <Form.Select
              ref={seasonRef}
              name="seasonId"
              size="lg"
              value={values.seasonId}
              onChange={(event) => {
                update('seasonId', event.target.value);
              }}
              isInvalid={seasonField.isInvalid}
              aria-invalid={seasonField['aria-invalid']}
              aria-describedby={seasonField['aria-describedby']}
            >
              <option value="">{t('tournaments.form.chooseSeason')}</option>
              {seasons.map((option) => (
                <option key={option.id} value={option.id}>
                  {seasonLabel(option, t)}
                </option>
              ))}
            </Form.Select>
            <Form.Text id={seasonField.helpId}>{t('tournaments.form.seasonHelp')}</Form.Text>
            <Form.Control.Feedback type="invalid" id={seasonField.errorId}>
              {seasonField.text}
            </Form.Control.Feedback>
          </Form.Group>
        ) : (
          <p className="mb-3">
            {t('tournaments.form.fixedSeason', { season: season === undefined ? '…' : seasonLabel(season, t) })}
          </p>
        )}
        <Form.Group className="mb-3" controlId={`${id}-category`}>
          <Form.Label>{t('tournaments.form.category')}</Form.Label>
          <Form.Select
            ref={categoryRef}
            name="categoryId"
            size="lg"
            value={values.categoryId}
            onChange={(event) => {
              update('categoryId', event.target.value);
            }}
            isInvalid={category.isInvalid}
            aria-invalid={category['aria-invalid']}
            aria-describedby={category['aria-describedby']}
          >
            <option value="">{t('tournaments.form.chooseCategory')}</option>
            {categoryOptions.map((option) => (
              <option key={option.id} value={option.id}>
                {option.active ? option.name : t('tournaments.inactiveCategory', { name: option.name })}
              </option>
            ))}
          </Form.Select>
          <Form.Text id={category.helpId}>{t('tournaments.form.categoryHelp')}</Form.Text>
          <Form.Control.Feedback type="invalid" id={category.errorId}>
            {category.text}
          </Form.Control.Feedback>
        </Form.Group>
        <Form.Group className="mb-3" controlId={`${id}-name`}>
          <Form.Label>{t('tournaments.form.name')}</Form.Label>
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
            {t('tournaments.form.nameHelp', { max: TOURNAMENT_LIMITS.name.maxLength })}
          </Form.Text>
          <Form.Control.Feedback type="invalid" id={name.errorId}>
            {name.text}
          </Form.Control.Feedback>
        </Form.Group>
        <Form.Group className="mb-3" controlId={`${id}-slug`}>
          <Form.Label>{t('tournaments.form.slug')}</Form.Label>
          <Form.Control
            ref={slugRef}
            name="slug"
            size="lg"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            value={values.slug}
            onChange={(event) => {
              update('slug', toSlugInput(event.target.value));
            }}
            isInvalid={slug.isInvalid}
            aria-invalid={slug['aria-invalid']}
            aria-describedby={slug['aria-describedby']}
          />
          <Form.Text id={slug.helpId}>{t('tournaments.form.slugHelp')}</Form.Text>
          <Form.Control.Feedback type="invalid" id={slug.errorId}>
            {slug.text}
          </Form.Control.Feedback>
        </Form.Group>
        <Form.Group className="mb-3" controlId={`${id}-startsOn`}>
          <Form.Label>{t('tournaments.form.startsOn')}</Form.Label>
          <Form.Control
            ref={startsOnRef}
            name="startsOn"
            type="date"
            size="lg"
            min={bounds?.startsFrom}
            max={bounds?.startsUntil}
            value={values.startsOn}
            onChange={(event) => {
              update('startsOn', event.target.value);
            }}
            isInvalid={startsOn.isInvalid}
            aria-invalid={startsOn['aria-invalid']}
            aria-describedby={startsOn['aria-describedby']}
          />
          <Form.Text id={startsOn.helpId}>
            {bounds === undefined
              ? t('tournaments.form.datesNeedSeason')
              : t('tournaments.form.startsOnHelp', {
                  from: formatDate(bounds.startsFrom),
                  until: formatDate(bounds.startsUntil),
                })}
          </Form.Text>
          <Form.Control.Feedback type="invalid" id={startsOn.errorId}>
            {startsOn.text}
          </Form.Control.Feedback>
        </Form.Group>
        <Form.Group className="mb-3" controlId={`${id}-endsOn`}>
          <Form.Label>{t('tournaments.form.endsOn')}</Form.Label>
          <Form.Control
            ref={endsOnRef}
            name="endsOn"
            type="date"
            size="lg"
            min={values.startsOn === '' ? bounds?.startsFrom : values.startsOn}
            max={bounds?.endsUntil}
            value={values.endsOn}
            onChange={(event) => {
              update('endsOn', event.target.value);
            }}
            isInvalid={endsOn.isInvalid}
            aria-invalid={endsOn['aria-invalid']}
            aria-describedby={endsOn['aria-describedby']}
          />
          <Form.Text id={endsOn.helpId}>
            {bounds === undefined
              ? t('tournaments.form.datesNeedSeason')
              : t('tournaments.form.endsOnHelp', { until: formatDate(bounds.endsUntil) })}
          </Form.Text>
          <Form.Control.Feedback type="invalid" id={endsOn.errorId}>
            {endsOn.text}
          </Form.Control.Feedback>
        </Form.Group>
        <div className="action-group">
          <ActionButton type="submit" variant="primary" icon="check" disabled={submitting}>
            {submitting ? t('tournaments.form.saving') : t('tournaments.form.save')}
          </ActionButton>
          <ActionButton icon="close" type="button" onClick={onCancel} disabled={submitting}>
            {t('tournaments.form.cancel')}
          </ActionButton>
        </div>
      </Form>
    </section>
  );
}
