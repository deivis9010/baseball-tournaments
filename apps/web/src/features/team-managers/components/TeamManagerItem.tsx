import type { TeamManagerResponse } from '@baseball-tournaments/contracts/baseball';
import { useEffect, useId, useRef, useState } from 'react';
import Badge from 'react-bootstrap/Badge';

import { formatInstant } from '../../../core/dates/instant';
import { useTranslation } from '../../../core/i18n/use-translation';
import { ActionButton } from '../../../core/ui/ActionButton';
import { ManagerErrorAlert } from './ManagerErrorAlert';

export interface TeamManagerItemProps {
  manager: TeamManagerResponse;
  /** Name of the team, for the confirmation. */
  teamName: string;
  /** Removes the manager. A rejection is shown in the item; on success the page drops the item. */
  onRemove: () => Promise<void>;
}

/** The name a manager is shown by: its display name, else its email. */
export function managerName(manager: TeamManagerResponse): string {
  return manager.displayName ?? manager.email;
}

/**
 * One manager of the team: name, email, a mark (in text) when the account is deactivated, when it was
 * assigned and "remove", which asks for confirmation in place. The confirmation and any error receive
 * the focus, so they are read at once.
 */
export function TeamManagerItem({ manager, teamName, onRemove }: TeamManagerItemProps) {
  const { t, locale } = useTranslation();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const focusRef = useRef<HTMLDivElement>(null);
  const nameId = useId();
  const name = managerName(manager);

  useEffect(() => {
    if (confirming || error !== null) {
      focusRef.current?.focus();
    }
  }, [confirming, error]);

  async function remove() {
    setBusy(true);
    setError(null);
    try {
      await onRemove();
    } catch (caught: unknown) {
      setError(caught);
      setBusy(false);
    }
  }

  return (
    <li className="list-group-item py-3">
      <div className="d-flex flex-wrap align-items-center gap-2">
        <span id={nameId} className="fw-semibold text-break">
          {name}
        </span>
        {/* The space keeps the text readable; flex hides it. */}{' '}
        {manager.accountActive ? null : <Badge bg="secondary">{t('teamManagers.inactiveAccount')}</Badge>}
      </div>
      {manager.displayName === undefined ? null : (
        <p className="mb-0 small text-body-secondary text-break">{manager.email}</p>
      )}
      <p className="mb-0 small text-body-secondary">
        {t('teamManagers.since', { date: formatInstant(manager.createdAt, locale) })}
      </p>
      {confirming ? (
        <div ref={focusRef} tabIndex={-1} className="mt-3">
          <p className="fw-semibold">{t('teamManagers.confirmRemove.question', { name, team: teamName })}</p>
          {error === null ? null : <ManagerErrorAlert error={error} />}
          <div className="action-group">
            <ActionButton icon="trash" disabled={busy} onClick={() => void remove()}>
              {busy ? t('teamManagers.confirmRemove.removing') : t('teamManagers.confirmRemove.confirm')}
            </ActionButton>
            <ActionButton
              icon="close"
              disabled={busy}
              onClick={() => {
                setConfirming(false);
                setError(null);
              }}
            >
              {t('teamManagers.confirmRemove.cancel')}
            </ActionButton>
          </div>
        </div>
      ) : (
        <div role="group" aria-labelledby={nameId} className="action-group mt-3">
          <ActionButton
            icon="trash"
            onClick={() => {
              setConfirming(true);
            }}
          >
            {t('teamManagers.remove')}
          </ActionButton>
        </div>
      )}
    </li>
  );
}
