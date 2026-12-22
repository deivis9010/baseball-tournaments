import '../players.css';

import { CURP_LENGTH, leagueToday, type SetPlayerIdentityRequest } from '@baseball-tournaments/contracts/baseball';
import { useEffect, useId, useRef, useState } from 'react';
import type { SubmitEvent } from 'react';
import Form from 'react-bootstrap/Form';

import { useTranslation } from '../../../core/i18n/use-translation';
import { ActionButton } from '../../../core/ui/ActionButton';
import { ErrorAlert } from '../../../core/ui/ErrorAlert';
import { checkCurpForm, type CurpFormProblems, EMPTY_CURP_FORM, toSetPlayerIdentityRequest } from '../curp-form';

export interface CurpFormProps {
  /** `add` for the first CURP; `correct` replaces the stored one (sends `replace: true`). */
  mode: 'add' | 'correct';
  /** Sends the checked CURP. A rejection is shown above the form and the typed values stay. */
  onSubmit: (body: SetPlayerIdentityRequest) => Promise<void>;
  onCancel: () => void;
}

const NO_PROBLEMS: CurpFormProblems = {};

/**
 * The CURP of a player and the acceptance of the privacy notice, required every time. It starts empty and
 * the typed CURP lives only in its state: closing the form forgets it. The input has no `name`, so no
 * native submit could ever put it in the address. A problem is shown next to its field, which receives the
 * focus; the heading receives it when the form opens.
 */
export function CurpForm({ mode, onSubmit, onCancel }: CurpFormProps) {
  const { t } = useTranslation();
  const [values, setValues] = useState(EMPTY_CURP_FORM);
  const [problems, setProblems] = useState(NO_PROBLEMS);
  const [error, setError] = useState<unknown>(null);
  const [submitting, setSubmitting] = useState(false);
  // State updates only show on the next render; the ref stops a second fast click at once.
  const submittingRef = useRef(false);

  const id = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  const curpRef = useRef<HTMLInputElement>(null);
  const noticeRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  useEffect(() => {
    if (error !== null) {
      errorRef.current?.focus();
    }
  }, [error]);

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submittingRef.current) {
      return;
    }
    const checked = checkCurpForm(values, leagueToday(new Date()));
    setProblems(checked);
    setError(null);
    if (checked.curp !== undefined || checked.notice !== undefined) {
      (checked.curp === undefined ? noticeRef : curpRef).current?.focus();
      return;
    }
    submittingRef.current = true;
    setSubmitting(true);
    try {
      await onSubmit(toSetPlayerIdentityRequest(values, mode === 'correct'));
    } catch (caught: unknown) {
      setError(caught);
      // Only on failure: on success the parent closes the form.
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  const curpInvalid = problems.curp !== undefined;
  const noticeInvalid = problems.notice !== undefined;

  return (
    <section aria-labelledby={`${id}-title`}>
      <h3 id={`${id}-title`} ref={headingRef} tabIndex={-1}>
        {mode === 'add' ? t('players.identity.form.addTitle') : t('players.identity.form.correctTitle')}
      </h3>
      {mode === 'correct' ? <p>{t('players.identity.form.correctHelp')}</p> : null}
      {/* The summary receives the focus after a failed save; -1 keeps it out of the Tab order. */}
      <div ref={errorRef} tabIndex={-1}>
        {error !== null ? <ErrorAlert error={error} /> : null}
      </div>
      <Form noValidate onSubmit={(event) => void handleSubmit(event)}>
        <Form.Group className="mb-3" controlId={`${id}-curp`}>
          <Form.Label>{t('players.identity.form.curp')}</Form.Label>
          {/* Uppercase only to the eye: changing the value while typing would move the caret. */}
          <Form.Control
            ref={curpRef}
            className="text-uppercase"
            size="lg"
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="characters"
            spellCheck={false}
            value={values.curp}
            onChange={(event) => {
              const curp = event.target.value;
              setValues((current) => ({ ...current, curp }));
            }}
            isInvalid={curpInvalid}
            aria-invalid={curpInvalid}
            aria-describedby={curpInvalid ? `${id}-curp-error ${id}-curp-help` : `${id}-curp-help`}
          />
          <Form.Text id={`${id}-curp-help`}>{t('players.identity.form.curpHelp', { length: CURP_LENGTH })}</Form.Text>
          <Form.Control.Feedback type="invalid" id={`${id}-curp-error`}>
            {problems.curp === undefined ? null : t(problems.curp)}
          </Form.Control.Feedback>
        </Form.Group>
        <h4 className="h6">{t('players.identity.notice.title')}</h4>
        <p id={`${id}-notice`}>{t('players.identity.notice.text')}</p>
        <Form.Group className="mb-3">
          <Form.Check className="curp-notice-check" id={`${id}-accept`}>
            <Form.Check.Input
              ref={noticeRef}
              type="checkbox"
              required
              checked={values.noticeAccepted}
              onChange={(event) => {
                const noticeAccepted = event.target.checked;
                setValues((current) => ({ ...current, noticeAccepted }));
              }}
              isInvalid={noticeInvalid}
              aria-invalid={noticeInvalid}
              aria-describedby={noticeInvalid ? `${id}-accept-error ${id}-notice` : `${id}-notice`}
            />
            <Form.Check.Label>{t('players.identity.notice.accept')}</Form.Check.Label>
          </Form.Check>
          <Form.Control.Feedback type="invalid" id={`${id}-accept-error`} className={noticeInvalid ? 'd-block' : ''}>
            {problems.notice === undefined ? null : t(problems.notice)}
          </Form.Control.Feedback>
        </Form.Group>
        <div className="action-group">
          <ActionButton type="submit" variant="primary" icon="check" disabled={submitting}>
            {submitting ? t('players.form.saving') : t('players.identity.form.save')}
          </ActionButton>
          <ActionButton icon="close" type="button" onClick={onCancel} disabled={submitting}>
            {t('players.form.cancel')}
          </ActionButton>
        </div>
      </Form>
    </section>
  );
}
