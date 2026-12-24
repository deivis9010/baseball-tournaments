import type { TeamResponse } from '@baseball-tournaments/contracts/baseball';
import { useEffect, useId, useRef, useState } from 'react';
import type { SubmitEvent } from 'react';
import Form from 'react-bootstrap/Form';

import { useTranslation } from '../../../core/i18n/use-translation';
import { ActionButton } from '../../../core/ui/ActionButton';
import { ErrorAlert } from '../../../core/ui/ErrorAlert';

export interface RegisterTeamFormProps {
  /** The teams that may be registered: active and not yet in the tournament, in the order to show. */
  teams: readonly TeamResponse[];
  /** Registers the chosen team. A rejection (for example `TEAM_ENTRY_EXISTS`) is shown above the form. */
  onSubmit: (team: TeamResponse) => Promise<void>;
  onCancel: () => void;
}

/**
 * Form to register one team in a tournament: a selector of the teams that may be registered. Without
 * any, it says why and offers only "cancel". Its heading receives the focus when it opens; a problem or
 * a rejection receives it too. A second fast click does not send twice.
 */
export function RegisterTeamForm({ teams, onSubmit, onCancel }: RegisterTeamFormProps) {
  const { t } = useTranslation();
  const [teamId, setTeamId] = useState('');
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [submitting, setSubmitting] = useState(false);
  // State updates only show on the next render; the ref stops a second fast click at once.
  const submittingRef = useRef(false);

  const id = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  const selectRef = useRef<HTMLSelectElement>(null);

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  useEffect(() => {
    if (error !== null) {
      errorRef.current?.focus();
    }
  }, [error]);

  // A chosen team that left the list (the page read it again) is no longer selected.
  const selectedId = teams.some((team) => team.id === teamId) ? teamId : '';

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submittingRef.current) {
      return;
    }
    const team = teams.find((candidate) => candidate.id === selectedId);
    if (team === undefined) {
      setMissing(true);
      selectRef.current?.focus();
      return;
    }
    setMissing(false);
    setError(null);
    submittingRef.current = true;
    setSubmitting(true);
    try {
      await onSubmit(team);
    } catch (caught: unknown) {
      setError(caught);
      // Only on failure: on success the parent closes the form.
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  const helpId = `${id}-team-help`;
  const errorId = `${id}-team-error`;

  return (
    <section aria-labelledby={`${id}-title`} className="mb-4">
      <h2 id={`${id}-title`} ref={headingRef} tabIndex={-1}>
        {t('teamEntries.form.title')}
      </h2>
      {/* The summary receives the focus after a failed save; -1 keeps it out of the Tab order. */}
      <div ref={errorRef} tabIndex={-1}>
        {error !== null ? <ErrorAlert error={error} /> : null}
      </div>
      {teams.length === 0 ? (
        <>
          <p>{t('teamEntries.form.noneAvailable')}</p>
          <ActionButton icon="close" type="button" onClick={onCancel}>
            {t('teamEntries.form.cancel')}
          </ActionButton>
        </>
      ) : (
        <Form noValidate onSubmit={(event) => void handleSubmit(event)}>
          <Form.Group className="mb-3" controlId={`${id}-team`}>
            <Form.Label>{t('teamEntries.form.team')}</Form.Label>
            <Form.Select
              ref={selectRef}
              size="lg"
              value={selectedId}
              onChange={(event) => {
                setTeamId(event.target.value);
                setMissing(false);
              }}
              isInvalid={missing}
              aria-invalid={missing}
              aria-describedby={missing ? `${errorId} ${helpId}` : helpId}
            >
              <option value="">{t('teamEntries.form.choose')}</option>
              {teams.map((team) => (
                <option key={team.id} value={team.id}>
                  {team.name}
                </option>
              ))}
            </Form.Select>
            <Form.Control.Feedback type="invalid" id={errorId}>
              {missing ? t('teamEntries.form.required') : null}
            </Form.Control.Feedback>
            <Form.Text id={helpId}>{t('teamEntries.form.help')}</Form.Text>
          </Form.Group>
          <div className="action-group">
            <ActionButton type="submit" variant="primary" icon="check" disabled={submitting}>
              {submitting ? t('teamEntries.form.submitting') : t('teamEntries.form.submit')}
            </ActionButton>
            <ActionButton icon="close" type="button" onClick={onCancel} disabled={submitting}>
              {t('teamEntries.form.cancel')}
            </ActionButton>
          </div>
        </Form>
      )}
    </section>
  );
}
