import '../players.css';

import {
  CURP_VISIBLE_CHARS,
  type PlayerIdentityResponse,
  type SetPlayerIdentityRequest,
} from '@baseball-tournaments/contracts/baseball';
import { useEffect, useId, useRef, useState } from 'react';
import Card from 'react-bootstrap/Card';

import { formatInstant } from '../../../core/dates/instant';
import { ApiError } from '../../../core/http/api-error';
import { type Loader, useLoad } from '../../../core/http/use-load';
import { useTranslation } from '../../../core/i18n/use-translation';
import { ActionButton } from '../../../core/ui/ActionButton';
import { ErrorAlert } from '../../../core/ui/ErrorAlert';
import { LoadingStatus } from '../../../core/ui/LoadingStatus';
import { CURP_REVEAL_SECONDS, type CurpReveal, useCurpReveal } from '../use-curp-reveal';
import { CurpForm } from './CurpForm';

export interface PlayerIdentityCardProps {
  /** Loads the identity when the card appears. Memoize it. */
  load: Loader<PlayerIdentityResponse>;
  /** Saves the CURP and resolves with the masked result. */
  onSave: (body: SetPlayerIdentityRequest) => Promise<PlayerIdentityResponse>;
  /** Asks for the full CURP; the API records every call. */
  onReveal: () => Promise<string>;
}

type SaveResult = 'added' | 'corrected';

/** The server could not answer (for example a stored CURP that no longer decrypts): it may be corrected. */
function isServerFailure(error: unknown): boolean {
  return error instanceof ApiError && error.status >= 500;
}

/**
 * The CURP of a player, masked, with the notice accepted for it; or that there is none. Only for accounts
 * that may write: the page does not render it (so nothing is requested) for the rest. Adding and correcting
 * are different actions, and both open an empty form. "Show CURP" shows the full value for a short time
 * (see `useCurpReveal`). When the server cannot read the stored CURP, it can still be corrected: the
 * correction replaces it without reading it.
 */
export function PlayerIdentityCard({ load, onSave, onReveal }: PlayerIdentityCardProps) {
  const { t } = useTranslation();
  const { state, retry } = useLoad(load);
  /** The identity as the last save returned it: newer than the loaded one. */
  const [saved, setSaved] = useState<PlayerIdentityResponse | null>(null);
  const [result, setResult] = useState<SaveResult | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  /** A save failed: someone else may have saved a CURP, or the answer was lost on the way. */
  const [doubtful, setDoubtful] = useState(false);
  const id = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  const reveal = useCurpReveal(onReveal);

  useEffect(() => {
    if (result !== null) {
      resultRef.current?.focus();
    }
  }, [result]);

  // A save is newer than the load, and also ends a failed one.
  const identity = saved ?? (state.status === 'loaded' ? state.data : undefined);
  const failure = state.status === 'failed' && saved === null ? state.error : null;
  const correctable = failure !== null && isServerFailure(failure);

  function openForm() {
    reveal.hide();
    setResult(null);
    setDoubtful(false);
    setFormOpen(true);
  }

  async function handleSave(body: SetPlayerIdentityRequest) {
    try {
      setSaved(await onSave(body));
    } catch (error: unknown) {
      setDoubtful(true);
      throw error;
    }
    setResult(body.replace === true ? 'corrected' : 'added');
    setFormOpen(false);
  }

  /** Closes the form; after a failed save it loads the current identity again. */
  function handleCancel() {
    setFormOpen(false);
    headingRef.current?.focus();
    if (doubtful) {
      setSaved(null);
      retry();
    }
  }

  return (
    <Card as="section" aria-labelledby={`${id}-title`} className="mt-4">
      <Card.Body>
        <h2 id={`${id}-title`} ref={headingRef} tabIndex={-1} className="h4">
          {t('players.identity.title')}
        </h2>
        {state.status === 'loading' && saved === null ? <LoadingStatus label={t('players.identity.loading')} /> : null}
        {failure !== null && !formOpen ? (
          <>
            <ErrorAlert error={failure} />
            {correctable ? <p>{t('players.identity.loadFailedHelp')}</p> : null}
            <div className="action-group">
              <ActionButton icon="refresh" onClick={retry}>
                {t('players.retry')}
              </ActionButton>
              {correctable ? (
                <ActionButton icon="edit" onClick={openForm}>
                  {t('players.identity.actions.correct')}
                </ActionButton>
              ) : null}
            </div>
          </>
        ) : null}
        {/* Announces the save; it receives the focus because the form that was used is gone. */}
        <div ref={resultRef} tabIndex={-1} role="status">
          {result === null ? null : (
            <div className="alert alert-success">
              {result === 'added' ? t('players.identity.done.added') : t('players.identity.done.corrected')}
            </div>
          )}
        </div>
        {/* Says, politely, when the full CURP appears and when it is hidden again; the focus stays put. */}
        <div role="status" className="visually-hidden">
          {reveal.announcement === 'shown'
            ? t('players.identity.reveal.shown', { seconds: CURP_REVEAL_SECONDS })
            : null}
          {reveal.announcement === 'hidden' ? t('players.identity.reveal.hidden') : null}
        </div>
        {formOpen && (identity !== undefined || correctable) ? (
          <CurpForm
            mode={identity?.hasCurp === false ? 'add' : 'correct'}
            onSubmit={handleSave}
            onCancel={handleCancel}
          />
        ) : null}
        {identity !== undefined && !formOpen ? (
          <>
            <IdentityData identity={identity} reveal={reveal} />
            {reveal.error === null ? null : <ErrorAlert error={reveal.error} />}
            <div className="action-group">
              {identity.hasCurp ? <RevealButton reveal={reveal} /> : null}
              {identity.hasCurp ? (
                <ActionButton icon="edit" onClick={openForm}>
                  {t('players.identity.actions.correct')}
                </ActionButton>
              ) : (
                <ActionButton icon="plus" onClick={openForm}>
                  {t('players.identity.actions.add')}
                </ActionButton>
              )}
            </div>
          </>
        ) : null}
      </Card.Body>
    </Card>
  );
}

/**
 * One button that shows and hides the CURP. It stays the same element, so the focus stays on it when its
 * action changes, also when the CURP hides by itself.
 */
function RevealButton({ reveal }: { reveal: CurpReveal }) {
  const { t } = useTranslation();
  if (reveal.curp !== null) {
    return (
      <ActionButton icon="hide" onClick={reveal.hide}>
        {t('players.identity.actions.hide')}
      </ActionButton>
    );
  }
  return (
    // Not disabled while it loads: a disabled button would drop the focus. The hook ignores a second click.
    <ActionButton icon="show" onClick={() => void reveal.show()} aria-busy={reveal.pending}>
      {reveal.pending ? t('players.identity.actions.revealing') : t('players.identity.actions.reveal')}
    </ActionButton>
  );
}

/** The CURP (masked, or in full while it is shown) and its notice, or the text for a player without one. */
function IdentityData({ identity, reveal }: { identity: PlayerIdentityResponse; reveal: CurpReveal }) {
  const { t, locale } = useTranslation();
  const { curpMasked, noticeVersion, noticeAcceptedAt } = identity;
  if (curpMasked === undefined || noticeVersion === undefined || noticeAcceptedAt === undefined) {
    return <p>{t('players.identity.empty')}</p>;
  }
  return (
    <dl>
      <dt>{t('players.identity.curp')}</dt>
      {reveal.curp === null ? (
        <dd>
          {/* A screen reader would read every bullet: it gets a sentence instead. */}
          <span aria-hidden="true" className="font-monospace text-break">
            {curpMasked}
          </span>
          <span className="visually-hidden">
            {t('players.identity.maskedReading', { ending: curpMasked.slice(-CURP_VISIBLE_CHARS) })}
          </span>
        </dd>
      ) : (
        <dd>
          <span className="d-block font-monospace text-break curp-revealed">{reveal.curp}</span>
          <span className="d-block small text-body-secondary">
            {t('players.identity.reveal.countdown', { seconds: reveal.secondsLeft })}
          </span>
        </dd>
      )}
      <dt>{t('players.identity.noticeAccepted')}</dt>
      <dd>
        {t('players.identity.noticeAcceptedValue', {
          version: noticeVersion,
          date: formatInstant(noticeAcceptedAt, locale),
        })}
      </dd>
    </dl>
  );
}
