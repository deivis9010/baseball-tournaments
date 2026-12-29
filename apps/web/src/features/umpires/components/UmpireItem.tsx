import type { UmpireResponse } from '@baseball-tournaments/contracts/baseball';
import { useEffect, useId, useRef, useState } from 'react';
import Badge from 'react-bootstrap/Badge';

import { useTranslation } from '../../../core/i18n/use-translation';
import { ActionButton } from '../../../core/ui/ActionButton';
import { ErrorAlert } from '../../../core/ui/ErrorAlert';

export interface UmpireItemActions {
  onEdit: () => void;
  /** Deactivates (`false`) or reactivates (`true`) the umpire. A rejection is shown in the item. */
  onSetActive: (active: boolean) => Promise<void>;
}

export interface UmpireItemProps {
  umpire: UmpireResponse;
  /** Without them the item is read-only: no edit or (de)activate actions. */
  actions?: UmpireItemActions;
}

/**
 * One umpire of the list: name, inactive mark (in text, not only color) and, for an account that may
 * write, its actions in a group named after the umpire. On success the page reloads the list, which
 * replaces this item.
 */
export function UmpireItem({ umpire, actions }: UmpireItemProps) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  const nameId = useId();

  useEffect(() => {
    if (error !== null) {
      errorRef.current?.focus();
    }
  }, [error]);

  async function setActive(itemActions: UmpireItemActions, active: boolean) {
    setBusy(true);
    setError(null);
    try {
      await itemActions.onSetActive(active);
    } catch (caught: unknown) {
      setError(caught);
      setBusy(false);
    }
  }

  return (
    <li className="list-group-item py-3">
      <div className="d-flex flex-wrap align-items-center gap-2">
        <span id={nameId} className="fw-semibold text-break">
          {umpire.name}
        </span>
        {/* The space keeps the text readable ("Árbitro Inactivo"); flex hides it. */}{' '}
        {umpire.active ? null : <Badge bg="secondary">{t('umpires.inactive')}</Badge>}
      </div>
      {actions === undefined ? null : (
        <>
          {error === null ? null : (
            <div ref={errorRef} tabIndex={-1} className="mt-3">
              <ErrorAlert error={error} className="mb-0" />
            </div>
          )}
          <div role="group" aria-labelledby={nameId} className="action-group mt-3">
            <ActionButton icon="edit" disabled={busy} onClick={actions.onEdit}>
              {t('umpires.actions.edit')}
            </ActionButton>
            <ActionButton
              icon={umpire.active ? 'pause' : 'play'}
              disabled={busy}
              onClick={() => void setActive(actions, !umpire.active)}
            >
              {umpire.active ? t('umpires.actions.deactivate') : t('umpires.actions.reactivate')}
            </ActionButton>
          </div>
        </>
      )}
    </li>
  );
}
