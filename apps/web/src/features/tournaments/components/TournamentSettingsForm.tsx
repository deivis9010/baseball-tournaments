import {
  GAME_TIEBREAK_METHODS,
  type GameTiebreakMethod,
  SETTINGS_CHANGE_REASON_MAX_LENGTH,
  SETTINGS_LIMITS,
  type TournamentSettings,
  type UpdateTournamentSettingsRequest,
} from '@baseball-tournaments/contracts/baseball';
import { useEffect, useId, useRef, useState } from 'react';
import type { RefObject, SubmitEvent } from 'react';
import Button from 'react-bootstrap/Button';
import Form from 'react-bootstrap/Form';

import type { TranslationKey } from '../../../core/i18n/types';
import { useTranslation } from '../../../core/i18n/use-translation';
import { ErrorAlert } from '../../../core/ui/ErrorAlert';
import {
  checkSettingsValues,
  firstSettingsProblemField,
  NUMBER_FIELD_LIMITS,
  type NumberField,
  reasonProblemOf,
  type SettingsField,
  type SettingsFormProblems,
  type SettingsFormValues,
  settingsFormValuesOf,
  settingsProblemsOf,
  settingsProblemText,
  toUpdateSettingsRequest,
  usesExtraInnings,
} from '../tournament-settings-form';
import { SETTING_GROUP_TEXTS, SETTING_NAME_TEXTS, TIEBREAK_METHOD_TEXTS } from '../tournament-settings-labels';

export interface TournamentSettingsFormProps {
  /** The current settings: the starting values and what the changes are compared with. */
  settings: TournamentSettings;
  /**
   * Sends the changed settings and the reason. A rejection is shown: rules the API reports on a field
   * next to it, anything else (for example `TOURNAMENT_CLOSED`) above the form.
   */
  onSubmit: (body: UpdateTournamentSettingsRequest) => Promise<void>;
}

const NO_PROBLEMS: SettingsFormProblems = {};

const METHODS: readonly GameTiebreakMethod[] = Object.values(GAME_TIEBREAK_METHODS);

/** Help text of each number field; the optional ones say they may stay empty. */
const NUMBER_HELP_TEXTS: Readonly<Record<NumberField, TranslationKey>> = {
  minAppearances: 'tournaments.settings.form.minAppearancesHelp',
  transfersPerPlayer: 'tournaments.settings.form.transfersPerPlayerHelp',
  rosterDeadlineDays: 'tournaments.settings.form.rosterDeadlineDaysHelp',
  innings: 'tournaments.settings.form.optionalHelp',
  rainMinInnings: 'tournaments.settings.form.optionalHelp',
  maxExtraInnings: 'tournaments.settings.form.maxExtraInningsHelp',
  forfeitRuns: 'tournaments.settings.form.forfeitRunsHelp',
};

/** Label of each number field. */
const NUMBER_LABEL_TEXTS: Readonly<Record<NumberField, TranslationKey>> = {
  minAppearances: SETTING_NAME_TEXTS.minAppearances,
  transfersPerPlayer: SETTING_NAME_TEXTS.transfersPerPlayer,
  rosterDeadlineDays: 'tournaments.settings.form.rosterDeadlineDays',
  innings: SETTING_NAME_TEXTS.innings,
  rainMinInnings: SETTING_NAME_TEXTS.rainMinInnings,
  maxExtraInnings: 'tournaments.settings.form.maxExtraInnings',
  forfeitRuns: SETTING_NAME_TEXTS.forfeitRuns,
};

/**
 * Form to change the settings of a tournament, grouped in fieldsets (players and rosters, games,
 * forfeits, standings). Number fields carry the `min`/`max` of `SETTINGS_LIMITS`; `innings` and
 * `rainMinInnings` may stay empty (not decided); the cap of extra innings shows only for a method that
 * plays them; the standings tie-breakers are an ordered list of texts. A reason is required. Only the
 * changed settings are sent; with no change nothing is sent and a message says so. A problem is shown
 * next to its field, which receives the focus.
 */
export function TournamentSettingsForm({ settings, onSubmit }: TournamentSettingsFormProps) {
  const { t } = useTranslation();
  const [values, setValues] = useState(() => settingsFormValuesOf(settings));
  const [problems, setProblems] = useState(NO_PROBLEMS);
  const [error, setError] = useState<unknown>(null);
  const [unchanged, setUnchanged] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  // State updates only show on the next render; the ref stops a second fast click at once.
  const submittingRef = useRef(false);

  const id = useId();
  const errorRef = useRef<HTMLDivElement>(null);
  const unchangedRef = useRef<HTMLDivElement>(null);
  const reasonRef = useRef<HTMLTextAreaElement>(null);
  const timeRef = useRef<HTMLInputElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const criterionRefs = useRef<(HTMLInputElement | null)[]>([]);
  const numberRefs = {
    minAppearances: useRef<HTMLInputElement>(null),
    transfersPerPlayer: useRef<HTMLInputElement>(null),
    rosterDeadlineDays: useRef<HTMLInputElement>(null),
    innings: useRef<HTMLInputElement>(null),
    rainMinInnings: useRef<HTMLInputElement>(null),
    maxExtraInnings: useRef<HTMLInputElement>(null),
    forfeitRuns: useRef<HTMLInputElement>(null),
  } satisfies Record<NumberField, RefObject<HTMLInputElement | null>>;
  /** Index of the criterion input to focus once the changed list is rendered (`-1`: the add button). */
  const pendingCriterionFocus = useRef<number | null>(null);

  useEffect(() => {
    if (error !== null) {
      errorRef.current?.focus();
    }
  }, [error]);

  useEffect(() => {
    if (unchanged) {
      unchangedRef.current?.focus();
    }
  }, [unchanged]);

  // After every render: the list a criterion action changed is on screen now.
  useEffect(() => {
    const index = pendingCriterionFocus.current;
    if (index !== null) {
      pendingCriterionFocus.current = null;
      (criterionRefs.current[index] ?? addRef.current)?.focus();
    }
  });

  function focusField(field: SettingsField) {
    switch (field) {
      case 'rosterDeadlineTime':
        timeRef.current?.focus();
        return;
      case 'reason':
        reasonRef.current?.focus();
        return;
      case 'standingsTiebreakers': {
        const empty = values.standingsTiebreakers.findIndex((item) => item.trim() === '');
        (criterionRefs.current[Math.max(empty, 0)] ?? addRef.current)?.focus();
        return;
      }
      default:
        numberRefs[field].current?.focus();
    }
  }

  function showProblems(found: SettingsFormProblems): boolean {
    setProblems(found);
    const first = firstSettingsProblemField(found);
    if (first === undefined) {
      return false;
    }
    focusField(first);
    return true;
  }

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submittingRef.current) {
      return;
    }
    setError(null);
    setUnchanged(false);
    if (showProblems(checkSettingsValues(values))) {
      return;
    }
    const body = toUpdateSettingsRequest(settings, values);
    if (body === undefined) {
      setUnchanged(true);
      return;
    }
    const reason = reasonProblemOf(values.reason);
    if (reason !== undefined && showProblems({ reason })) {
      return;
    }
    submittingRef.current = true;
    setSubmitting(true);
    try {
      await onSubmit(body);
    } catch (caught: unknown) {
      const reported = settingsProblemsOf(caught);
      if (reported === undefined || !showProblems(reported)) {
        setError(caught);
      }
      // Only on failure: on success the page shows the new settings in a new form.
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  function update(change: Partial<SettingsFormValues>) {
    setUnchanged(false);
    setValues((current) => ({ ...current, ...change }));
  }

  function updateCriteria(next: readonly string[], focus: number | null = null) {
    update({ standingsTiebreakers: next });
    pendingCriterionFocus.current = focus;
  }

  /** Props that link a field with its help and, when it has one, its problem. */
  function fieldA11y(field: SettingsField) {
    const helpId = `${id}-${field}-help`;
    const errorId = `${id}-${field}-error`;
    const text = settingsProblemText(field, problems, t);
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

  function numberField(field: NumberField) {
    const a11y = fieldA11y(field);
    const { min, max } = NUMBER_FIELD_LIMITS[field];
    return (
      <Form.Group className="mb-3" controlId={`${id}-${field}`}>
        <Form.Label>{t(NUMBER_LABEL_TEXTS[field])}</Form.Label>
        <Form.Control
          ref={numberRefs[field]}
          name={field}
          type="number"
          inputMode="numeric"
          size="lg"
          min={min}
          max={max}
          step={1}
          value={values[field]}
          onChange={(event) => {
            update({ [field]: event.target.value });
          }}
          isInvalid={a11y.isInvalid}
          aria-invalid={a11y['aria-invalid']}
          aria-describedby={a11y['aria-describedby']}
        />
        <Form.Text id={a11y.helpId}>{t(NUMBER_HELP_TEXTS[field], { min, max })}</Form.Text>
        <Form.Control.Feedback type="invalid" id={a11y.errorId}>
          {a11y.text}
        </Form.Control.Feedback>
      </Form.Group>
    );
  }

  function switchField(field: 'oneCategoryPerSeason' | 'forfeitCredit', help: TranslationKey) {
    const helpId = `${id}-${field}-help`;
    return (
      <Form.Group className="mb-3" controlId={`${id}-${field}`}>
        <Form.Check
          type="switch"
          name={field}
          label={t(SETTING_NAME_TEXTS[field])}
          checked={values[field]}
          onChange={(event) => {
            update({ [field]: event.target.checked });
          }}
          aria-describedby={helpId}
        />
        <Form.Text id={helpId}>{t(help)}</Form.Text>
      </Form.Group>
    );
  }

  const time = fieldA11y('rosterDeadlineTime');
  const criteria = fieldA11y('standingsTiebreakers');
  const reason = fieldA11y('reason');
  const items = values.standingsTiebreakers;
  const { maxItems, maxLength } = SETTINGS_LIMITS.standingsTiebreakers;

  return (
    <section aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`}>{t('tournaments.settings.form.title')}</h2>
      <p>{t('tournaments.settings.form.help')}</p>
      {/* The summary receives the focus after a failed save; -1 keeps it out of the Tab order. */}
      <div ref={errorRef} tabIndex={-1}>
        {error !== null ? <ErrorAlert error={error} /> : null}
      </div>
      <Form noValidate onSubmit={(event) => void handleSubmit(event)}>
        <fieldset className="mb-4">
          <legend className="h5">{t(SETTING_GROUP_TEXTS.roster)}</legend>
          {numberField('minAppearances')}
          {switchField('oneCategoryPerSeason', 'tournaments.settings.form.oneCategoryPerSeasonHelp')}
          {numberField('transfersPerPlayer')}
          {numberField('rosterDeadlineDays')}
          <Form.Group className="mb-3" controlId={`${id}-rosterDeadlineTime`}>
            <Form.Label>{t('tournaments.settings.form.rosterDeadlineTime')}</Form.Label>
            <Form.Control
              ref={timeRef}
              name="rosterDeadlineTime"
              type="time"
              size="lg"
              value={values.rosterDeadlineTime}
              onChange={(event) => {
                update({ rosterDeadlineTime: event.target.value });
              }}
              isInvalid={time.isInvalid}
              aria-invalid={time['aria-invalid']}
              aria-describedby={time['aria-describedby']}
            />
            <Form.Text id={time.helpId}>{t('tournaments.settings.form.rosterDeadlineTimeHelp')}</Form.Text>
            <Form.Control.Feedback type="invalid" id={time.errorId}>
              {time.text}
            </Form.Control.Feedback>
          </Form.Group>
        </fieldset>
        <fieldset className="mb-4">
          <legend className="h5">{t(SETTING_GROUP_TEXTS.games)}</legend>
          {numberField('innings')}
          {numberField('rainMinInnings')}
          <Form.Group className="mb-3" controlId={`${id}-tiebreakMethod`}>
            <Form.Label>{t('tournaments.settings.form.tiebreakMethod')}</Form.Label>
            <Form.Select
              name="tiebreakMethod"
              size="lg"
              value={values.tiebreakMethod}
              onChange={(event) => {
                const method = METHODS.find((option) => option === event.target.value);
                if (method !== undefined) {
                  update({ tiebreakMethod: method });
                }
              }}
              aria-describedby={`${id}-tiebreakMethod-help`}
            >
              {METHODS.map((method) => (
                <option key={method} value={method}>
                  {t(TIEBREAK_METHOD_TEXTS[method])}
                </option>
              ))}
            </Form.Select>
            <Form.Text id={`${id}-tiebreakMethod-help`}>{t('tournaments.settings.form.tiebreakMethodHelp')}</Form.Text>
          </Form.Group>
          {usesExtraInnings(values.tiebreakMethod) ? numberField('maxExtraInnings') : null}
        </fieldset>
        <fieldset className="mb-4">
          <legend className="h5">{t(SETTING_GROUP_TEXTS.forfeits)}</legend>
          {numberField('forfeitRuns')}
          {switchField('forfeitCredit', 'tournaments.settings.form.forfeitCreditHelp')}
        </fieldset>
        <fieldset className="mb-4" aria-describedby={criteria['aria-describedby']}>
          <legend className="h5">{t(SETTING_NAME_TEXTS.standingsTiebreakers)}</legend>
          <p id={criteria.helpId} className="form-text mt-0">
            {t('tournaments.settings.form.standingsTiebreakersHelp', { maxItems, maxLength })}
          </p>
          {items.length === 0 ? <p>{t('tournaments.settings.values.notDecided')}</p> : null}
          <ol className="list-unstyled">
            {items.map((item, index) => {
              const n = index + 1;
              return (
                <li key={index} className="mb-3">
                  <Form.Group controlId={`${id}-criterion-${String(index)}`}>
                    <Form.Label>{t('tournaments.settings.form.criterion', { n })}</Form.Label>
                    <Form.Control
                      ref={(element: HTMLInputElement | null) => {
                        criterionRefs.current[index] = element;
                      }}
                      size="lg"
                      autoComplete="off"
                      value={item}
                      onChange={(event) => {
                        updateCriteria(items.map((current, at) => (at === index ? event.target.value : current)));
                      }}
                      isInvalid={criteria.isInvalid}
                      aria-invalid={criteria['aria-invalid']}
                    />
                  </Form.Group>
                  <div className="d-flex flex-wrap gap-2 mt-2">
                    <Button
                      variant="outline-secondary"
                      size="lg"
                      disabled={index === 0}
                      aria-label={t('tournaments.settings.form.moveUpLabel', { n })}
                      onClick={() => {
                        updateCriteria(swap(items, index, index - 1), index - 1);
                      }}
                    >
                      {t('tournaments.settings.form.moveUp')}
                    </Button>
                    <Button
                      variant="outline-secondary"
                      size="lg"
                      disabled={index === items.length - 1}
                      aria-label={t('tournaments.settings.form.moveDownLabel', { n })}
                      onClick={() => {
                        updateCriteria(swap(items, index, index + 1), index + 1);
                      }}
                    >
                      {t('tournaments.settings.form.moveDown')}
                    </Button>
                    <Button
                      variant="outline-danger"
                      size="lg"
                      aria-label={t('tournaments.settings.form.removeLabel', { n })}
                      onClick={() => {
                        updateCriteria(
                          items.filter((_, at) => at !== index),
                          index > 0 ? index - 1 : items.length > 1 ? 0 : -1,
                        );
                      }}
                    >
                      {t('tournaments.settings.form.remove')}
                    </Button>
                  </div>
                </li>
              );
            })}
          </ol>
          {criteria.text === undefined ? null : (
            <p id={criteria.errorId} className="text-danger">
              {criteria.text}
            </p>
          )}
          <Button
            ref={addRef}
            variant="outline-primary"
            size="lg"
            disabled={items.length >= maxItems}
            onClick={() => {
              updateCriteria([...items, ''], items.length);
            }}
          >
            {t('tournaments.settings.form.addCriterion')}
          </Button>
        </fieldset>
        <Form.Group className="mb-3" controlId={`${id}-reason`}>
          <Form.Label>{t('tournaments.settings.form.reason')}</Form.Label>
          <Form.Control
            ref={reasonRef}
            as="textarea"
            rows={3}
            name="reason"
            size="lg"
            value={values.reason}
            onChange={(event) => {
              update({ reason: event.target.value });
            }}
            isInvalid={reason.isInvalid}
            aria-invalid={reason['aria-invalid']}
            aria-describedby={reason['aria-describedby']}
          />
          <Form.Text id={reason.helpId}>
            {t('tournaments.settings.form.reasonHelp', { max: SETTINGS_CHANGE_REASON_MAX_LENGTH })}{' '}
            <strong>{t('tournaments.settings.form.personalData')}</strong>
          </Form.Text>
          <Form.Control.Feedback type="invalid" id={reason.errorId}>
            {reason.text}
          </Form.Control.Feedback>
        </Form.Group>
        <div ref={unchangedRef} tabIndex={-1} role="status">
          {unchanged ? <div className="alert alert-info">{t('tournaments.settings.form.nothingChanged')}</div> : null}
        </div>
        <Button type="submit" size="lg" className="w-100" disabled={submitting}>
          {submitting ? t('tournaments.settings.form.saving') : t('tournaments.settings.form.save')}
        </Button>
      </Form>
    </section>
  );
}

/** A copy of `items` with the entries at `from` and `to` swapped. */
function swap(items: readonly string[], from: number, to: number): string[] {
  const next = [...items];
  const moved = next[from];
  const other = next[to];
  if (moved === undefined || other === undefined) {
    return next;
  }
  next[from] = other;
  next[to] = moved;
  return next;
}
