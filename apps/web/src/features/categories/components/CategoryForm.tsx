import { CATEGORY_LIMITS } from '@baseball-tournaments/contracts/baseball';
import { useEffect, useId, useRef, useState } from 'react';
import type { SubmitEvent } from 'react';
import Form from 'react-bootstrap/Form';

import { finishSlugInput, toSlugInput } from '../../../core/forms/slug-input';
import { useTranslation } from '../../../core/i18n/use-translation';
import { ActionButton } from '../../../core/ui/ActionButton';
import { ErrorAlert } from '../../../core/ui/ErrorAlert';
import {
  type CategoryField,
  type CategoryFormProblems,
  type CategoryFormValues,
  categoryProblemsOf,
  checkCategoryForm,
  descriptionProblemText,
  firstProblemField,
  nameProblemText,
  slugProblemText,
} from '../category-form';

export interface CategoryFormProps {
  /** `create` for a new category, `edit` for an existing one: only the heading changes. */
  mode: 'create' | 'edit';
  initialValues: CategoryFormValues;
  /**
   * Sends the checked values. A rejection is shown: rules the API reports on a field next to it,
   * anything else (for example `CATEGORY_NAME_TAKEN`) above the form.
   */
  onSubmit: (values: CategoryFormValues) => Promise<void>;
  onCancel: () => void;
}

const NO_PROBLEMS: CategoryFormProblems = {};

/**
 * Create or edit form of a category: name, optional slug and optional description. The limits of the
 * contracts are checked before sending and shown as help text linked to each field; a problem is shown
 * in text next to its field, which receives the focus. Its heading receives the focus when it opens.
 */
export function CategoryForm({ mode, initialValues, onSubmit, onCancel }: CategoryFormProps) {
  const { t } = useTranslation();
  const [values, setValues] = useState(initialValues);
  const [problems, setProblems] = useState(NO_PROBLEMS);
  const [error, setError] = useState<unknown>(null);
  const [submitting, setSubmitting] = useState(false);

  const id = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const slugRef = useRef<HTMLInputElement>(null);
  const descriptionRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  useEffect(() => {
    if (error !== null) {
      errorRef.current?.focus();
    }
  }, [error]);

  function focusField(field: CategoryField) {
    const refs = { name: nameRef, slug: slugRef, description: descriptionRef };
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
    const checked = checkCategoryForm(finished);
    setProblems(checked);
    const first = firstProblemField(checked);
    if (first !== undefined) {
      focusField(first);
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      await onSubmit(finished);
    } catch (caught: unknown) {
      const reported = categoryProblemsOf(caught);
      const field = reported === undefined ? undefined : firstProblemField(reported);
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

  function update(field: CategoryField, value: string) {
    setValues((current) => ({ ...current, [field]: value }));
  }

  const texts: Record<CategoryField, string | undefined> = {
    name: problems.name === undefined ? undefined : nameProblemText(problems.name, t),
    slug: problems.slug === undefined ? undefined : slugProblemText(problems.slug, t),
    description: problems.description === undefined ? undefined : descriptionProblemText(problems.description, t),
  };

  /** Props that link a field with its help and, when it has one, its problem. */
  function fieldA11y(field: CategoryField) {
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

  const name = fieldA11y('name');
  const slug = fieldA11y('slug');
  const description = fieldA11y('description');

  return (
    <section aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} ref={headingRef} tabIndex={-1}>
        {mode === 'create' ? t('categories.form.createTitle') : t('categories.form.editTitle')}
      </h2>
      {/* The summary receives the focus after a failed save; -1 keeps it out of the Tab order. */}
      <div ref={errorRef} tabIndex={-1}>
        {error !== null ? <ErrorAlert error={error} /> : null}
      </div>
      <Form noValidate onSubmit={(event) => void handleSubmit(event)}>
        <Form.Group className="mb-3" controlId={`${id}-name`}>
          <Form.Label>{t('categories.form.name')}</Form.Label>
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
            {t('categories.form.nameHelp', { max: CATEGORY_LIMITS.name.maxLength })}
          </Form.Text>
          <Form.Control.Feedback type="invalid" id={name.errorId}>
            {texts.name}
          </Form.Control.Feedback>
        </Form.Group>
        <Form.Group className="mb-3" controlId={`${id}-slug`}>
          <Form.Label>{t('categories.form.slug')}</Form.Label>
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
          <Form.Text id={slug.helpId}>{t('categories.form.slugHelp')}</Form.Text>
          <Form.Control.Feedback type="invalid" id={slug.errorId}>
            {texts.slug}
          </Form.Control.Feedback>
        </Form.Group>
        <Form.Group className="mb-3" controlId={`${id}-description`}>
          <Form.Label>{t('categories.form.description')}</Form.Label>
          <Form.Control
            ref={descriptionRef}
            as="textarea"
            rows={3}
            name="description"
            size="lg"
            value={values.description}
            onChange={(event) => {
              update('description', event.target.value);
            }}
            isInvalid={description.isInvalid}
            aria-invalid={description['aria-invalid']}
            aria-describedby={description['aria-describedby']}
          />
          <Form.Text id={description.helpId}>
            {t('categories.form.descriptionHelp', { max: CATEGORY_LIMITS.description.maxLength })}
          </Form.Text>
          <Form.Control.Feedback type="invalid" id={description.errorId}>
            {texts.description}
          </Form.Control.Feedback>
        </Form.Group>
        <div className="action-group">
          <ActionButton type="submit" variant="primary" icon="check" disabled={submitting}>
            {submitting ? t('categories.form.saving') : t('categories.form.save')}
          </ActionButton>
          <ActionButton icon="close" type="button" onClick={onCancel} disabled={submitting}>
            {t('categories.form.cancel')}
          </ActionButton>
        </div>
      </Form>
    </section>
  );
}
