import {
  CURP_VISIBLE_CHARS,
  type PlayerIdentityResponse,
  type SetPlayerIdentityRequest,
} from '@baseball-tournaments/contracts/baseball';
import { useEffect, useId, useRef, useState } from 'react';
import Card from 'react-bootstrap/Card';

import { formatInstant } from '../../../core/dates/instant';
import { type Loader, useLoad } from '../../../core/http/use-load';
import { useTranslation } from '../../../core/i18n/use-translation';
import { ActionButton } from '../../../core/ui/ActionButton';
import { ErrorAlert } from '../../../core/ui/ErrorAlert';
import { LoadingStatus } from '../../../core/ui/LoadingStatus';
import { CurpForm } from './CurpForm';

export interface PlayerIdentityCardProps {
  /** Loads the identity when the card appears. Memoize it. */
  load: Loader<PlayerIdentityResponse>;
  /** Saves the CURP and resolves with the masked result. */
  onSave: (body: SetPlayerIdentityRequest) => Promise<PlayerIdentityResponse>;
}

type SaveResult = 'added' | 'corrected';

/**
 * The CURP of a player, masked, with the notice accepted for it; or that there is none. Only for accounts
 * that may write: the page does not render it (so nothing is requested) for the rest. Adding and correcting
 * are different actions, and both open an empty form.
 */
export function PlayerIdentityCard({ load, onSave }: PlayerIdentityCardProps) {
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

  useEffect(() => {
    if (result !== null) {
      resultRef.current?.focus();
    }
  }, [result]);

  const identity = state.status === 'loaded' ? (saved ?? state.data) : undefined;

  function openForm() {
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
        {state.status === 'loading' ? <LoadingStatus label={t('players.identity.loading')} /> : null}
        {state.status === 'failed' ? (
          <>
            <ErrorAlert error={state.error} />
            <ActionButton icon="refresh" onClick={retry}>
              {t('players.retry')}
            </ActionButton>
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
        {identity !== undefined && formOpen ? (
          <CurpForm mode={identity.hasCurp ? 'correct' : 'add'} onSubmit={handleSave} onCancel={handleCancel} />
        ) : null}
        {identity !== undefined && !formOpen ? (
          <>
            <IdentityData identity={identity} />
            {identity.hasCurp ? (
              <ActionButton icon="edit" onClick={openForm}>
                {t('players.identity.actions.correct')}
              </ActionButton>
            ) : (
              <ActionButton icon="plus" onClick={openForm}>
                {t('players.identity.actions.add')}
              </ActionButton>
            )}
          </>
        ) : null}
      </Card.Body>
    </Card>
  );
}

/** The masked CURP and its notice, or the text for a player without one. */
function IdentityData({ identity }: { identity: PlayerIdentityResponse }) {
  const { t, locale } = useTranslation();
  const { curpMasked, noticeVersion, noticeAcceptedAt } = identity;
  if (curpMasked === undefined || noticeVersion === undefined || noticeAcceptedAt === undefined) {
    return <p>{t('players.identity.empty')}</p>;
  }
  return (
    <dl>
      <dt>{t('players.identity.curp')}</dt>
      <dd>
        {/* A screen reader would read every bullet: it gets a sentence instead. */}
        <span aria-hidden="true" className="font-monospace text-break">
          {curpMasked}
        </span>
        <span className="visually-hidden">
          {t('players.identity.maskedReading', { ending: curpMasked.slice(-CURP_VISIBLE_CHARS) })}
        </span>
      </dd>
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
