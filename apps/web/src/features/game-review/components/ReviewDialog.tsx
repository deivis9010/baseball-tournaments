import { BASEBALL_ERROR_CODES } from '@baseball-tournaments/contracts/baseball';
import { type ReactNode, useEffect, useId, useRef, useState } from 'react';
import Modal from 'react-bootstrap/Modal';

import { ApiError } from '../../../core/http/api-error';
import { useTranslation } from '../../../core/i18n/use-translation';
import { ActionButton } from '../../../core/ui/ActionButton';
import type { ActionIconName } from '../../../core/ui/ActionIcon';
import { ErrorAlert } from '../../../core/ui/ErrorAlert';

export interface ReviewDialogProps {
  title: string;
  /** What the dialog explains or asks (the summary, the comment field). */
  children: ReactNode;
  confirmLabel: string;
  sendingLabel: string;
  confirmIcon: ActionIconName;
  /**
   * Checks the dialog's own fields before sending; `false` keeps it open without a request (the field
   * shows its problem and takes the focus). Absent: nothing to check.
   */
  validate?: () => boolean;
  /** Sends the decision. A rejection is shown in the dialog; on success the page closes it. */
  onConfirm: () => Promise<void>;
  /** Closes without sending; the focus returns to the button that opened the dialog. */
  onClose: () => void;
  /** Reloads the page after a refusal because the game or the version on screen is out of date. */
  onReload: () => void;
  /**
   * Called once the dialog is shown and has taken the focus, to move it to a field (absent: the dialog
   * keeps it). The opener is already recorded, so closing still gives it the focus back.
   */
  onShown?: () => void;
  /**
   * The text of a refusal instead of its generic `errors.<CODE>` one, for codes the decision explains in
   * its own words; `undefined` keeps the generic text.
   */
  errorText?: (code: string) => string | undefined;
  /** A next step shown under a refusal (what to do instead of trying again); `undefined` shows none. */
  errorHint?: (code: string) => string | undefined;
}

/** Codes after which the screen is out of date: the dialog offers "Recargar" instead of sending again. */
const STALE_CODES: readonly string[] = [
  BASEBALL_ERROR_CODES.GAME_REVISION_CONFLICT,
  BASEBALL_ERROR_CODES.GAME_REPORT_REVISION_CONFLICT,
  BASEBALL_ERROR_CODES.GAME_REPORT_NOT_FOUND,
  BASEBALL_ERROR_CODES.GAME_STATUS_TRANSITION_INVALID,
  BASEBALL_ERROR_CODES.GAME_PARTICIPANT_INVALID,
  BASEBALL_ERROR_CODES.TOURNAMENT_CLOSED,
];

/**
 * A decision of the review in a modal dialog, as the submission's (react-bootstrap `Modal`: labelled by
 * its title, the focus stays inside while it is open, Esc or "Volver" close it and the focus returns to the
 * button that opened it). A refusal is shown in the dialog and receives the focus; when the screen is out
 * of date it offers "Recargar". While sending, it cannot be closed.
 */
export function ReviewDialog({
  title,
  children,
  confirmLabel,
  sendingLabel,
  confirmIcon,
  validate,
  onConfirm,
  onClose,
  onReload,
  onShown,
  errorText,
  errorHint,
}: ReviewDialogProps) {
  const { t } = useTranslation();
  const titleId = useId();
  const [error, setError] = useState<unknown>(null);
  const [sending, setSending] = useState(false);
  const sendingRef = useRef(false);
  const errorRef = useRef<HTMLDivElement>(null);
  const stale = error instanceof ApiError && STALE_CODES.includes(error.code);
  const code = error instanceof ApiError ? error.code : undefined;
  const ownText =
    code === undefined
      ? undefined
      : (errorText?.(code) ??
        (code === BASEBALL_ERROR_CODES.GAME_REPORT_REVISION_CONFLICT ? t('gameReview.reportChanged') : undefined));
  const hint = code === undefined ? undefined : errorHint?.(code);

  useEffect(() => {
    if (error !== null) {
      errorRef.current?.focus();
    }
  }, [error]);

  async function send() {
    if (sendingRef.current || (validate !== undefined && !validate())) {
      return;
    }
    sendingRef.current = true;
    setSending(true);
    setError(null);
    try {
      await onConfirm();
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
      onShow={
        onShown === undefined
          ? undefined
          : () => {
              // The Modal focuses its dialog (and records the opener) right after `onShow`, and
              // `onEntered` never fires without an animation: wait for that, then move the focus.
              queueMicrotask(onShown);
            }
      }
      aria-labelledby={titleId}
      animation={false}
      backdrop={sending ? 'static' : true}
      keyboard={!sending}
      centered
    >
      <Modal.Header closeButton={!sending} closeLabel={t('gameReview.close')}>
        <Modal.Title id={titleId} as="h2" className="h4">
          {title}
        </Modal.Title>
      </Modal.Header>
      <Modal.Body>
        {children}
        {error === null ? null : (
          <div ref={errorRef} tabIndex={-1} className="mt-3">
            <ErrorAlert error={error} text={ownText} />
            {hint === undefined ? null : <p className="fw-semibold mt-2 mb-0">{hint}</p>}
          </div>
        )}
      </Modal.Body>
      <Modal.Footer>
        <div className="action-group w-100">
          {stale ? (
            <ActionButton icon="refresh" variant="primary" onClick={onReload}>
              {t('gameReview.reload')}
            </ActionButton>
          ) : (
            <ActionButton icon={confirmIcon} variant="primary" disabled={sending} onClick={() => void send()}>
              {sending ? sendingLabel : confirmLabel}
            </ActionButton>
          )}
          <ActionButton icon="previous" onClick={onClose} disabled={sending}>
            {t('gameReview.dismiss')}
          </ActionButton>
        </div>
      </Modal.Footer>
    </Modal>
  );
}
