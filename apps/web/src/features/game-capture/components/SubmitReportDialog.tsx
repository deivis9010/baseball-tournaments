import { BASEBALL_ERROR_CODES, type GameResponse } from '@baseball-tournaments/contracts/baseball';
import { useEffect, useId, useRef, useState } from 'react';
import Modal from 'react-bootstrap/Modal';

import { ApiError } from '../../../core/http/api-error';
import { useTranslation } from '../../../core/i18n/use-translation';
import { ActionButton } from '../../../core/ui/ActionButton';
import { ErrorAlert } from '../../../core/ui/ErrorAlert';
import type { ReportSummaryValues } from '../game-capture-form';
import { ReportSummary } from './ReportSummary';

export interface SubmitReportDialogProps {
  game: Pick<GameResponse, 'home' | 'away'>;
  summary: ReportSummaryValues;
  /** Sends the draft. A rejection is shown in the dialog; on success the page closes it. */
  onSubmit: () => Promise<void>;
  /** Closes without sending; the focus returns to the button that opened the dialog. */
  onClose: () => void;
  /** Reloads the page after a refusal because the game or the draft on screen is out of date. */
  onReload: () => void;
}

/** Codes after which the screen is out of date: the dialog offers "Recargar" instead of sending. */
const STALE_CODES: readonly string[] = [
  BASEBALL_ERROR_CODES.GAME_REVISION_CONFLICT,
  BASEBALL_ERROR_CODES.GAME_REPORT_REVISION_CONFLICT,
  BASEBALL_ERROR_CODES.GAME_REPORT_NOT_FOUND,
  BASEBALL_ERROR_CODES.GAME_NOT_CAPTURABLE,
  BASEBALL_ERROR_CODES.GAME_PARTICIPANT_INVALID,
  BASEBALL_ERROR_CODES.TOURNAMENT_CLOSED,
];

/**
 * The confirmation of the submission in a modal dialog (react-bootstrap `Modal`, as the game status
 * dialog: labelled by its title, the focus stays inside while it is open, Esc or "Volver" close it and the
 * focus returns to the button that opened it). It shows what is sent (score, innings, the coin toss on a
 * tie, the players per team) and that it cannot be changed afterwards. A refusal is shown in the dialog
 * and receives the focus; when the screen is out of date it offers "Recargar".
 */
export function SubmitReportDialog({ game, summary, onSubmit, onClose, onReload }: SubmitReportDialogProps) {
  const { t } = useTranslation();
  const titleId = useId();
  const [error, setError] = useState<unknown>(null);
  const [sending, setSending] = useState(false);
  const sendingRef = useRef(false);
  const errorRef = useRef<HTMLDivElement>(null);
  const stale = error instanceof ApiError && STALE_CODES.includes(error.code);

  useEffect(() => {
    if (error !== null) {
      errorRef.current?.focus();
    }
  }, [error]);

  async function send() {
    if (sendingRef.current) {
      return;
    }
    sendingRef.current = true;
    setSending(true);
    setError(null);
    try {
      await onSubmit();
    } catch (caught: unknown) {
      setError(caught);
      sendingRef.current = false;
      setSending(false);
    }
  }

  return (
    <Modal
      show
      onHide={onClose}
      aria-labelledby={titleId}
      animation={false}
      backdrop={sending ? 'static' : true}
      keyboard={!sending}
      centered
    >
      <Modal.Header closeButton={!sending} closeLabel={t('gameCapture.submit.close')}>
        <Modal.Title id={titleId} as="h2" className="h4">
          {t('gameCapture.submit.title')}
        </Modal.Title>
      </Modal.Header>
      <Modal.Body>
        <ReportSummary game={game} summary={summary} />
        <p className="fw-semibold mb-0">{t('gameCapture.submit.final')}</p>
        {error === null ? null : (
          <div ref={errorRef} tabIndex={-1} className="mt-3">
            <ErrorAlert error={error} />
          </div>
        )}
      </Modal.Body>
      <Modal.Footer>
        <div className="action-group w-100">
          {stale ? (
            <ActionButton icon="refresh" variant="primary" onClick={onReload}>
              {t('gameCapture.reload')}
            </ActionButton>
          ) : (
            <ActionButton icon="check" variant="primary" disabled={sending} onClick={() => void send()}>
              {sending ? t('gameCapture.submit.sending') : t('gameCapture.submit.confirm')}
            </ActionButton>
          )}
          <ActionButton icon="previous" onClick={onClose} disabled={sending}>
            {t('gameCapture.submit.back')}
          </ActionButton>
        </div>
      </Modal.Footer>
    </Modal>
  );
}
