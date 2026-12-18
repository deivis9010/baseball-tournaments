import { VENUE_LIMITS } from '@baseball-tournaments/contracts/baseball';
import { useEffect, useId, useRef, useState } from 'react';
import type { SubmitEvent } from 'react';
import Form from 'react-bootstrap/Form';

import { useTranslation } from '../../../core/i18n/use-translation';
import { ActionButton } from '../../../core/ui/ActionButton';
import { ErrorAlert } from '../../../core/ui/ErrorAlert';
import {
  checkVenueForm,
  firstVenueProblemField,
  type VenueField,
  type VenueFormProblems,
  type VenueFormValues,
  venueProblemsOf,
  venueProblemText,
} from '../venue-form';

export interface VenueFormProps {
  /** `create` for a new venue, `edit` for an existing one: only the heading changes. */
  mode: 'create' | 'edit';
  initialValues: VenueFormValues;
  /**
   * Sends the checked values. A rejection is shown: rules the API reports on a field next to it,
   * anything else (for example `VENUE_NAME_TAKEN`) above the form.
   */
  onSubmit: (values: VenueFormValues) => Promise<void>;
  onCancel: () => void;
}

const NO_PROBLEMS: VenueFormProblems = {};

/**
 * Create or edit form of a venue: name, optional address and an optional location (latitude and
 * longitude together). The limits of the contracts are checked before sending and shown as help text
 * linked to each field; a problem is shown in text next to its field, which receives the focus. Its
 * heading receives the focus when it opens.
 */
export function VenueForm({ mode, initialValues, onSubmit, onCancel }: VenueFormProps) {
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
  const addressRef = useRef<HTMLInputElement>(null);
  const latitudeRef = useRef<HTMLInputElement>(null);
  const longitudeRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  useEffect(() => {
    if (error !== null) {
      errorRef.current?.focus();
    }
  }, [error]);

  function focusField(field: VenueField) {
    const refs = { name: nameRef, address: addressRef, latitude: latitudeRef, longitude: longitudeRef };
    refs[field].current?.focus();
  }

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submittingRef.current) {
      return;
    }
    const checked = checkVenueForm(values);
    setProblems(checked);
    const first = firstVenueProblemField(checked);
    if (first !== undefined) {
      focusField(first);
      return;
    }
    setError(null);
    submittingRef.current = true;
    setSubmitting(true);
    try {
      await onSubmit(values);
    } catch (caught: unknown) {
      const reported = venueProblemsOf(caught);
      const field = reported === undefined ? undefined : firstVenueProblemField(reported);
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

  function update(field: VenueField, value: string) {
    setValues((current) => ({ ...current, [field]: value }));
  }

  /** Props that link a field with its help and, when it has one, its problem. */
  function fieldA11y(field: VenueField) {
    const helpId = `${id}-${field}-help`;
    const errorId = `${id}-${field}-error`;
    const text = venueProblemText(field, problems, t);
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

  const name = fieldA11y('name');
  const address = fieldA11y('address');
  const latitude = fieldA11y('latitude');
  const longitude = fieldA11y('longitude');

  return (
    <section aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} ref={headingRef} tabIndex={-1}>
        {mode === 'create' ? t('venues.form.createTitle') : t('venues.form.editTitle')}
      </h2>
      {/* The summary receives the focus after a failed save; -1 keeps it out of the Tab order. */}
      <div ref={errorRef} tabIndex={-1}>
        {error !== null ? <ErrorAlert error={error} /> : null}
      </div>
      <Form noValidate onSubmit={(event) => void handleSubmit(event)}>
        <Form.Group className="mb-3" controlId={`${id}-name`}>
          <Form.Label>{t('venues.form.name')}</Form.Label>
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
          <Form.Text id={name.helpId}>{t('venues.form.nameHelp', { max: VENUE_LIMITS.name.maxLength })}</Form.Text>
          <Form.Control.Feedback type="invalid" id={name.errorId}>
            {name.text}
          </Form.Control.Feedback>
        </Form.Group>
        <Form.Group className="mb-3" controlId={`${id}-address`}>
          <Form.Label>{t('venues.form.address')}</Form.Label>
          <Form.Control
            ref={addressRef}
            name="address"
            size="lg"
            autoComplete="off"
            value={values.address}
            onChange={(event) => {
              update('address', event.target.value);
            }}
            isInvalid={address.isInvalid}
            aria-invalid={address['aria-invalid']}
            aria-describedby={address['aria-describedby']}
          />
          <Form.Text id={address.helpId}>
            {t('venues.form.addressHelp', { max: VENUE_LIMITS.address.maxLength })}
          </Form.Text>
          <Form.Control.Feedback type="invalid" id={address.errorId}>
            {address.text}
          </Form.Control.Feedback>
        </Form.Group>
        <fieldset className="mb-3" aria-describedby={`${id}-location-help`}>
          <legend className="fs-6 fw-semibold">{t('venues.form.locationLegend')}</legend>
          <p id={`${id}-location-help`} className="form-text mt-0">
            {t('venues.form.locationHelp')}
          </p>
          <div className="row g-3">
            <Form.Group className="col-12 col-sm-6" controlId={`${id}-latitude`}>
              <Form.Label>{t('venues.form.latitude')}</Form.Label>
              <Form.Control
                ref={latitudeRef}
                name="latitude"
                size="lg"
                inputMode="decimal"
                autoComplete="off"
                value={values.latitude}
                onChange={(event) => {
                  update('latitude', event.target.value);
                }}
                isInvalid={latitude.isInvalid}
                aria-invalid={latitude['aria-invalid']}
                aria-describedby={latitude['aria-describedby']}
              />
              <Form.Text id={latitude.helpId}>{t('venues.form.latitudeHelp', VENUE_LIMITS.latitude)}</Form.Text>
              <Form.Control.Feedback type="invalid" id={latitude.errorId}>
                {latitude.text}
              </Form.Control.Feedback>
            </Form.Group>
            <Form.Group className="col-12 col-sm-6" controlId={`${id}-longitude`}>
              <Form.Label>{t('venues.form.longitude')}</Form.Label>
              <Form.Control
                ref={longitudeRef}
                name="longitude"
                size="lg"
                inputMode="decimal"
                autoComplete="off"
                value={values.longitude}
                onChange={(event) => {
                  update('longitude', event.target.value);
                }}
                isInvalid={longitude.isInvalid}
                aria-invalid={longitude['aria-invalid']}
                aria-describedby={longitude['aria-describedby']}
              />
              <Form.Text id={longitude.helpId}>{t('venues.form.longitudeHelp', VENUE_LIMITS.longitude)}</Form.Text>
              <Form.Control.Feedback type="invalid" id={longitude.errorId}>
                {longitude.text}
              </Form.Control.Feedback>
            </Form.Group>
          </div>
        </fieldset>
        <div className="action-group">
          <ActionButton type="submit" variant="primary" icon="check" disabled={submitting}>
            {submitting ? t('venues.form.saving') : t('venues.form.save')}
          </ActionButton>
          <ActionButton icon="close" type="button" onClick={onCancel} disabled={submitting}>
            {t('venues.form.cancel')}
          </ActionButton>
        </div>
      </Form>
    </section>
  );
}
