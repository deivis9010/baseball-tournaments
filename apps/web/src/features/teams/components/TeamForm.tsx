import { TEAM_LIMITS } from '@baseball-tournaments/contracts/baseball';
import { useEffect, useId, useRef, useState } from 'react';
import type { RefObject, SubmitEvent } from 'react';
import Form from 'react-bootstrap/Form';
import InputGroup from 'react-bootstrap/InputGroup';

import { finishSlugInput, toSlugInput } from '../../../core/forms/slug-input';
import type { TranslationKey } from '../../../core/i18n/types';
import { useTranslation } from '../../../core/i18n/use-translation';
import { ActionButton } from '../../../core/ui/ActionButton';
import { ErrorAlert } from '../../../core/ui/ErrorAlert';
import {
  checkTeamForm,
  type ColorField,
  firstTeamProblemField,
  hexColorOf,
  type TeamField,
  type TeamFormProblems,
  type TeamFormValues,
  teamProblemsOf,
  teamProblemText,
} from '../team-form';

export interface TeamFormProps {
  /** `create` for a new team, `edit` for an existing one: only the heading changes. */
  mode: 'create' | 'edit';
  initialValues: TeamFormValues;
  /**
   * Sends the checked values. A rejection is shown: rules the API reports on a field next to it,
   * anything else (for example `TEAM_SLUG_TAKEN`) above the form.
   */
  onSubmit: (values: TeamFormValues) => Promise<void>;
  onCancel: () => void;
}

const NO_PROBLEMS: TeamFormProblems = {};

/** What the color picker shows while the typed text is not a valid color (it needs a valid one). */
const PICKER_FALLBACK: Readonly<Record<ColorField, string>> = { primary: '#000000', secondary: '#ffffff' };

const COLOR_TEXTS: Readonly<
  Record<ColorField, { label: TranslationKey; picker: TranslationKey; help: TranslationKey }>
> = {
  primary: { label: 'teams.form.primary', picker: 'teams.form.primaryPicker', help: 'teams.form.colorHelp' },
  secondary: {
    label: 'teams.form.secondary',
    picker: 'teams.form.secondaryPicker',
    help: 'teams.form.secondaryHelp',
  },
};

/** Props that link a field with its help and, when it has one, its problem. */
interface FieldA11y {
  readonly text: string | undefined;
  readonly invalid: boolean;
  readonly describedBy: string;
  readonly helpId: string;
  readonly errorId: string;
}

interface ColorInputProps {
  field: ColorField;
  baseId: string;
  value: string;
  a11y: FieldA11y;
  inputRef: RefObject<HTMLInputElement | null>;
  onChange: (value: string) => void;
}

/**
 * A color as a picker and a hex text field kept in sync: the picker writes the text, and the picker
 * shows the text only when it is a valid color (`hexColorOf`), so it never receives a raw value.
 */
function ColorInput({ field, baseId, value, a11y, inputRef, onChange }: ColorInputProps) {
  const { t } = useTranslation();
  const texts = COLOR_TEXTS[field];
  return (
    <Form.Group className="mb-3" controlId={`${baseId}-${field}`}>
      <Form.Label>{t(texts.label)}</Form.Label>
      <InputGroup hasValidation>
        <Form.Control
          id={`${baseId}-${field}-picker`}
          type="color"
          size="lg"
          className="form-control-color flex-grow-0"
          aria-label={t(texts.picker)}
          value={hexColorOf(value) ?? PICKER_FALLBACK[field]}
          onChange={(event) => {
            onChange(event.target.value);
          }}
        />
        <Form.Control
          ref={inputRef}
          name={field}
          size="lg"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          value={value}
          onChange={(event) => {
            onChange(event.target.value);
          }}
          isInvalid={a11y.invalid}
          aria-invalid={a11y.invalid}
          aria-describedby={a11y.describedBy}
        />
        <Form.Control.Feedback type="invalid" id={a11y.errorId}>
          {a11y.text}
        </Form.Control.Feedback>
      </InputGroup>
      <Form.Text id={a11y.helpId}>{t(texts.help)}</Form.Text>
    </Form.Group>
  );
}

/**
 * Create or edit form of a team: name, slug, primary color and optional secondary color. The rules of
 * the contracts are checked before sending and shown as help text linked to each field; a problem is
 * shown in text next to its field, which receives the focus. Its heading receives the focus when it
 * opens.
 */
export function TeamForm({ mode, initialValues, onSubmit, onCancel }: TeamFormProps) {
  const { t } = useTranslation();
  const [values, setValues] = useState(initialValues);
  const [problems, setProblems] = useState(NO_PROBLEMS);
  const [error, setError] = useState<unknown>(null);
  const [submitting, setSubmitting] = useState(false);
  // State updates only show on the next render; the ref stops a second fast click at once.
  const submittingRef = useRef(false);

  const id = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const slugRef = useRef<HTMLInputElement>(null);
  const primaryRef = useRef<HTMLInputElement>(null);
  const secondaryRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  useEffect(() => {
    if (error !== null) {
      errorRef.current?.focus();
    }
  }, [error]);

  function focusField(field: TeamField) {
    const refs = { name: nameRef, slug: slugRef, primary: primaryRef, secondary: secondaryRef };
    refs[field].current?.focus();
  }

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submittingRef.current) {
      return;
    }
    // The slug keeps a hyphen typed at the end; it is removed here, before the check and the send.
    const finished = { ...values, slug: finishSlugInput(values.slug) };
    setValues(finished);
    const checked = checkTeamForm(finished);
    setProblems(checked);
    const first = firstTeamProblemField(checked);
    if (first !== undefined) {
      focusField(first);
      return;
    }
    setError(null);
    submittingRef.current = true;
    setSubmitting(true);
    try {
      await onSubmit(finished);
    } catch (caught: unknown) {
      const reported = teamProblemsOf(caught);
      const field = reported === undefined ? undefined : firstTeamProblemField(reported);
      if (reported === undefined || field === undefined) {
        setError(caught);
      } else {
        setProblems(reported);
        focusField(field);
      }
      // Only on failure: on success the parent closes the form.
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  function update(field: TeamField, value: string) {
    setValues((current) => ({ ...current, [field]: value }));
  }

  function fieldA11y(field: TeamField): FieldA11y {
    const helpId = `${id}-${field}-help`;
    const errorId = `${id}-${field}-error`;
    const text = teamProblemText(field, problems, t);
    const invalid = text !== undefined;
    return { text, invalid, describedBy: invalid ? `${errorId} ${helpId}` : helpId, helpId, errorId };
  }

  const name = fieldA11y('name');
  const slug = fieldA11y('slug');

  return (
    <section aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} ref={headingRef} tabIndex={-1}>
        {mode === 'create' ? t('teams.form.createTitle') : t('teams.form.editTitle')}
      </h2>
      {/* The summary receives the focus after a failed save; -1 keeps it out of the Tab order. */}
      <div ref={errorRef} tabIndex={-1}>
        {error !== null ? <ErrorAlert error={error} /> : null}
      </div>
      <Form noValidate onSubmit={(event) => void handleSubmit(event)}>
        <Form.Group className="mb-3" controlId={`${id}-name`}>
          <Form.Label>{t('teams.form.name')}</Form.Label>
          <Form.Control
            ref={nameRef}
            name="name"
            size="lg"
            autoComplete="off"
            value={values.name}
            onChange={(event) => {
              update('name', event.target.value);
            }}
            isInvalid={name.invalid}
            aria-invalid={name.invalid}
            aria-describedby={name.describedBy}
          />
          <Form.Text id={name.helpId}>{t('teams.form.nameHelp', { max: TEAM_LIMITS.name.maxLength })}</Form.Text>
          <Form.Control.Feedback type="invalid" id={name.errorId}>
            {name.text}
          </Form.Control.Feedback>
        </Form.Group>
        <Form.Group className="mb-3" controlId={`${id}-slug`}>
          <Form.Label>{t('teams.form.slug')}</Form.Label>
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
            isInvalid={slug.invalid}
            aria-invalid={slug.invalid}
            aria-describedby={slug.describedBy}
          />
          <Form.Text id={slug.helpId}>{t('teams.form.slugHelp')}</Form.Text>
          <Form.Control.Feedback type="invalid" id={slug.errorId}>
            {slug.text}
          </Form.Control.Feedback>
        </Form.Group>
        <ColorInput
          field="primary"
          baseId={id}
          value={values.primary}
          a11y={fieldA11y('primary')}
          inputRef={primaryRef}
          onChange={(value) => {
            update('primary', value);
          }}
        />
        <ColorInput
          field="secondary"
          baseId={id}
          value={values.secondary}
          a11y={fieldA11y('secondary')}
          inputRef={secondaryRef}
          onChange={(value) => {
            update('secondary', value);
          }}
        />
        <div className="action-group">
          <ActionButton type="submit" variant="primary" icon="check" disabled={submitting}>
            {submitting ? t('teams.form.saving') : t('teams.form.save')}
          </ActionButton>
          <ActionButton icon="close" type="button" onClick={onCancel} disabled={submitting}>
            {t('teams.form.cancel')}
          </ActionButton>
        </div>
      </Form>
    </section>
  );
}
