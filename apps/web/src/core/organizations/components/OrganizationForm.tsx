import { ORGANIZATION_LIMITS } from '@baseball-tournaments/contracts/core';
import { useEffect, useId, useRef, useState } from 'react';
import type { SubmitEvent } from 'react';
import Form from 'react-bootstrap/Form';

import { finishSlugInput, toSlugInput } from '../../forms/slug-input';
import { useTranslation } from '../../i18n/use-translation';
import { ActionButton } from '../../ui/ActionButton';
import { ErrorAlert } from '../../ui/ErrorAlert';
import {
  checkOrganizationForm,
  firstOrganizationProblemField,
  type OrganizationField,
  type OrganizationFormProblems,
  type OrganizationFormValues,
  organizationProblemsOf,
  organizationProblemText,
} from '../organization-form';

export interface OrganizationFormProps {
  /** `create` for a new organization, `edit` for an existing one. */
  mode: 'create' | 'edit';
  initialValues: OrganizationFormValues;
  /**
   * Sends the checked values. A rejection is shown: `ORGANIZATION_SLUG_TAKEN` and the rules the API
   * reports on a field next to that field, anything else above the form.
   */
  onSubmit: (values: OrganizationFormValues) => Promise<void>;
  onCancel: () => void;
}

const NO_PROBLEMS: OrganizationFormProblems = {};

/**
 * Create or edit form of an organization: its name and its slug (identifier). The slug field turns what
 * is typed into a valid slug at once (`toSlugInput`: lowercase, no accents, hyphens), so a capital letter
 * can never be sent; a hyphen typed at the end is removed on submit (`finishSlugInput`). In edit mode a
 * changed slug shows a warning under it: the slug is part of the organization's addresses.
 *
 * Its heading receives the focus when it opens; a problem focuses its field, any other rejection focuses
 * the message above the form, which keeps the values so they can be fixed. A second fast click does not
 * send twice (`submittingRef`, released in `finally`).
 */
export function OrganizationForm({ mode, initialValues, onSubmit, onCancel }: OrganizationFormProps) {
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

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  useEffect(() => {
    if (error !== null) {
      errorRef.current?.focus();
    }
  }, [error]);

  function focusField(field: OrganizationField) {
    (field === 'name' ? nameRef : slugRef).current?.focus();
  }

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submittingRef.current) {
      return;
    }
    // The slug keeps a hyphen typed at the end; it is removed here, before the check and the send.
    const finished = { ...values, slug: finishSlugInput(values.slug) };
    setValues(finished);
    const checked = checkOrganizationForm(finished);
    setProblems(checked);
    const first = firstOrganizationProblemField(checked);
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
      const reported = organizationProblemsOf(caught);
      const field = reported === undefined ? undefined : firstOrganizationProblemField(reported);
      if (reported === undefined || field === undefined) {
        setError(caught);
      } else {
        setProblems(reported);
        focusField(field);
      }
    } finally {
      // On success the parent closes the form; on failure the form can be sent again.
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  function update(field: OrganizationField, value: string) {
    setValues((current) => ({ ...current, [field]: value }));
    setProblems((current) => ({ ...current, [field]: undefined }));
  }

  /** Props that link a field with its problem, its help and (the slug) its warning. */
  function fieldA11y(field: OrganizationField, warningId?: string) {
    const helpId = `${id}-${field}-help`;
    const errorId = `${id}-${field}-error`;
    const text = organizationProblemText(field, problems, t);
    const invalid = text !== undefined;
    const describedBy = [invalid ? errorId : undefined, helpId, warningId].filter((part) => part !== undefined);
    return { text, invalid, describedBy: describedBy.join(' '), helpId, errorId };
  }

  const slugChanged = mode === 'edit' && finishSlugInput(values.slug) !== initialValues.slug;
  const warningId = `${id}-slug-warning`;
  const name = fieldA11y('name');
  const slug = fieldA11y('slug', slugChanged ? warningId : undefined);

  return (
    <section aria-labelledby={`${id}-title`} className="mb-4">
      <h2 id={`${id}-title`} ref={headingRef} tabIndex={-1}>
        {mode === 'create' ? t('organizations.form.createTitle') : t('organizations.form.editTitle')}
      </h2>
      {/* The message receives the focus after a failed save; -1 keeps it out of the Tab order. */}
      <div ref={errorRef} tabIndex={-1}>
        {error !== null ? <ErrorAlert error={error} /> : null}
      </div>
      <Form noValidate onSubmit={(event) => void handleSubmit(event)}>
        <Form.Group className="mb-3" controlId={`${id}-name`}>
          <Form.Label>{t('organizations.form.name')}</Form.Label>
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
          <Form.Control.Feedback type="invalid" id={name.errorId}>
            {name.text}
          </Form.Control.Feedback>
          <Form.Text id={name.helpId}>
            {t('organizations.form.nameHelp', { max: ORGANIZATION_LIMITS.name.maxLength })}
          </Form.Text>
        </Form.Group>
        <Form.Group className="mb-3" controlId={`${id}-slug`}>
          <Form.Label>{t('organizations.form.slug')}</Form.Label>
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
          <Form.Control.Feedback type="invalid" id={slug.errorId}>
            {slug.text}
          </Form.Control.Feedback>
          <Form.Text id={slug.helpId}>
            {t('organizations.form.slugHelp', {
              min: ORGANIZATION_LIMITS.slug.minLength,
              max: ORGANIZATION_LIMITS.slug.maxLength,
            })}
          </Form.Text>
          {slugChanged ? (
            <p id={warningId} className="small text-warning-emphasis fw-semibold mt-2 mb-0">
              {t('organizations.form.slugChangeWarning')}
            </p>
          ) : null}
        </Form.Group>
        {/* One per row, so the main action is full width on a phone. */}
        <div className="action-stack">
          <ActionButton type="submit" variant="primary" icon="check" disabled={submitting}>
            {mode === 'create'
              ? submitting
                ? t('organizations.form.creating')
                : t('organizations.form.create')
              : submitting
                ? t('organizations.form.saving')
                : t('organizations.form.save')}
          </ActionButton>
          <ActionButton icon="close" type="button" onClick={onCancel} disabled={submitting}>
            {t('organizations.form.cancel')}
          </ActionButton>
        </div>
      </Form>
    </section>
  );
}
