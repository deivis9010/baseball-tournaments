import {
  BASEBALL_ERROR_CODES,
  type ChangeRosterEntryStatusRequest,
  ROSTER_REASON_LIMITS,
  ROSTER_STATUS_CHANGES,
  type RosterStatusChange,
} from '@baseball-tournaments/contracts/baseball';
import { type SubmitEvent, useEffect, useId, useRef, useState } from 'react';
import Form from 'react-bootstrap/Form';

import { ApiError } from '../../../core/http/api-error';
import { useTranslation } from '../../../core/i18n/use-translation';
import { ActionButton } from '../../../core/ui/ActionButton';
import { ErrorAlert } from '../../../core/ui/ErrorAlert';

/** Codes after which the roster on screen is out of date: the panel offers to reload it. */
const STALE_CODES: readonly string[] = [
  BASEBALL_ERROR_CODES.ROSTER_ENTRY_REVISION_CONFLICT,
  BASEBALL_ERROR_CODES.ROSTER_STATUS_TRANSITION_INVALID,
];

export interface RosterDecisionPanelProps {
  /** The change to confirm: the board's approval or rejection, or a release. */
  decision: RosterStatusChange;
  /** Name and number of the player, for the question. */
  name: string;
  number: number;
  /** Whether the player has a CURP: an approval without one asks for the reason of an exception. */
  hasCurp: boolean;
  revision: number;
  /** Sends the change. A rejection is shown in the panel; on success the page updates the item. */
  onSubmit: (body: ChangeRosterEntryStatusRequest) => Promise<void>;
  onCancel: () => void;
  /** Reloads the roster after a conflict. */
  onReload: () => void;
}

/**
 * The confirmation of a status change in place of one entry: the board approves a proposal (asking for
 * the reason of an exception when the player has no CURP) or rejects it, or the board or the team's
 * manager releases an approved player (both asking for the reason the team will see). It receives the
 * focus when it opens, and an empty reason moves the focus to its field.
 */
export function RosterDecisionPanel({
  decision,
  name,
  number,
  hasCurp,
  revision,
  onSubmit,
  onCancel,
  onReload,
}: RosterDecisionPanelProps) {
  const { t } = useTranslation();
  const id = useId();
  const panelRef = useRef<HTMLFormElement>(null);
  const reasonRef = useRef<HTMLTextAreaElement>(null);
  const [reason, setReason] = useState('');
  const [problem, setProblem] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const approving = decision === ROSTER_STATUS_CHANGES.APPROVED;
  const releasing = decision === ROSTER_STATUS_CHANGES.RELEASED;
  const needsReason = !approving || !hasCurp;
  const stale = error instanceof ApiError && STALE_CODES.includes(error.code);

  useEffect(() => {
    panelRef.current?.focus();
  }, []);

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = reason.trim();
    if (needsReason && trimmed === '') {
      setProblem(true);
      reasonRef.current?.focus();
      return;
    }
    setBusy(true);
    setError(null);
    const body: ChangeRosterEntryStatusRequest = approving
      ? { status: ROSTER_STATUS_CHANGES.APPROVED, revision, ...(hasCurp ? {} : { curpExceptionReason: trimmed }) }
      : {
          status: releasing ? ROSTER_STATUS_CHANGES.RELEASED : ROSTER_STATUS_CHANGES.REJECTED,
          revision,
          reason: trimmed,
        };
    try {
      await onSubmit(body);
    } catch (caught: unknown) {
      setError(caught);
      setBusy(false);
    }
  }

  const question = approving
    ? hasCurp
      ? t('rosters.decision.approveQuestion', { name, number })
      : t('rosters.decision.approveWithoutCurp', { name })
    : releasing
      ? t('rosters.release.question', { name, number })
      : t('rosters.decision.rejectQuestion', { name });
  const reasonLabel = approving
    ? t('rosters.decision.exceptionReason')
    : releasing
      ? t('rosters.release.reason')
      : t('rosters.decision.rejectReason');
  const confirm = approving
    ? t('rosters.decision.confirmApprove')
    : releasing
      ? t('rosters.release.confirm')
      : t('rosters.decision.confirmReject');

  return (
    <form
      ref={panelRef}
      tabIndex={-1}
      className="mt-3"
      aria-labelledby={`${id}-question`}
      noValidate
      onSubmit={(event) => void submit(event)}
    >
      <p id={`${id}-question`} className="fw-semibold">
        {question}
      </p>
      {needsReason ? (
        <Form.Group className="mb-3" controlId={`${id}-reason`}>
          <Form.Label>{reasonLabel}</Form.Label>
          <Form.Control
            ref={reasonRef}
            as="textarea"
            rows={3}
            maxLength={ROSTER_REASON_LIMITS.maxLength}
            value={reason}
            onChange={(event) => {
              setReason(event.target.value);
              setProblem(false);
            }}
            isInvalid={problem}
            aria-invalid={problem}
            aria-describedby={`${id}-help${problem ? ` ${id}-problem` : ''}`}
          />
          <Form.Text id={`${id}-help`}>
            {t('rosters.decision.reasonHelp', { max: ROSTER_REASON_LIMITS.maxLength })}
          </Form.Text>
          <Form.Control.Feedback type="invalid" id={`${id}-problem`}>
            {t('rosters.decision.reasonRequired')}
          </Form.Control.Feedback>
        </Form.Group>
      ) : null}
      {error === null ? null : <ErrorAlert error={error} />}
      <div className="action-group">
        {stale ? (
          <ActionButton icon="refresh" onClick={onReload}>
            {t('rosters.decision.reload')}
          </ActionButton>
        ) : (
          <ActionButton icon={approving ? 'check' : releasing ? 'logout' : 'close'} type="submit" disabled={busy}>
            {busy ? t('rosters.decision.saving') : confirm}
          </ActionButton>
        )}
        <ActionButton icon="close" disabled={busy} onClick={onCancel}>
          {t('rosters.decision.cancel')}
        </ActionButton>
      </div>
    </form>
  );
}
