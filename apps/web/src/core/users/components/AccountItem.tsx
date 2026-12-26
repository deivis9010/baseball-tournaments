import { PLATFORM_ROLES, USER_STATUSES, type UserResponse } from '@baseball-tournaments/contracts/core';
import { useEffect, useRef, useState } from 'react';
import Badge from 'react-bootstrap/Badge';

import { useTranslation } from '../../i18n/use-translation';
import { ActionButton } from '../../ui/ActionButton';
import { ErrorAlert } from '../../ui/ErrorAlert';

export interface AccountItemProps {
  account: UserResponse;
  /**
   * Offers "New link" on an active account (a deactivated one cannot use it). Issues the link after a
   * confirmation; a rejection is shown in the item, and on success the page shows the link.
   */
  onNewLink?: () => Promise<void>;
  /** Disables "New link" and its confirmation while the link of another account is on its way. */
  newLinkDisabled?: boolean;
  /** The "New link" button, so the page gives it the focus back when the link panel closes. */
  newLinkRef?: (element: HTMLButtonElement | null) => void;
}

/** The name an account is shown by: its display name, else its email. */
export function accountName(account: UserResponse): string {
  return account.displayName ?? account.email;
}

/**
 * One account of the list: its name (or email), the email under a display name, its status and a
 * super admin mark. Each badge says its meaning in text, so it does not depend on the color alone.
 * An active account may get a new password link: "New link" asks for confirmation in place, because
 * the links created before stop working. The confirmation and any error receive the focus; "Cancel"
 * gives it back to "New link".
 */
export function AccountItem({ account, onNewLink, newLinkDisabled = false, newLinkRef }: AccountItemProps) {
  const { t } = useTranslation();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  // State updates only show on the next render; the ref stops a second fast click at once.
  const busyRef = useRef(false);
  const confirmRef = useRef<HTMLDivElement>(null);
  const actionRef = useRef<HTMLButtonElement | null>(null);
  /** Set on "Cancel", so "New link" receives the focus once it is back. */
  const focusActionRef = useRef(false);
  const active = account.status === USER_STATUSES.ACTIVE;
  const superAdmin = account.platformRoles.includes(PLATFORM_ROLES.SUPER_ADMIN);
  const name = accountName(account);

  useEffect(() => {
    if (confirming || error !== null) {
      confirmRef.current?.focus();
    } else if (focusActionRef.current) {
      focusActionRef.current = false;
      actionRef.current?.focus();
    }
  }, [confirming, error]);

  function setActionButton(element: HTMLButtonElement | null) {
    actionRef.current = element;
    newLinkRef?.(element);
  }

  async function issue() {
    if (onNewLink === undefined || newLinkDisabled || busyRef.current) {
      return;
    }
    busyRef.current = true;
    setBusy(true);
    setError(null);
    try {
      await onNewLink();
      setConfirming(false);
    } catch (caught: unknown) {
      setError(caught);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  function cancel() {
    focusActionRef.current = true;
    setConfirming(false);
    setError(null);
  }

  return (
    <li className="list-group-item py-3">
      <div className="d-flex flex-wrap align-items-center gap-2">
        <span className="fw-semibold text-break">{name}</span>
        {/* The spaces keep the text readable ("Ana Activa"); flex hides them. */}{' '}
        <Badge bg={active ? 'success' : 'secondary'}>{active ? t('accounts.active') : t('accounts.inactive')}</Badge>{' '}
        {superAdmin ? (
          <Badge bg="light" text="dark" className="border">
            {t('auth.account.platformRoleNames.superAdmin')}
          </Badge>
        ) : null}
      </div>
      {account.displayName === undefined ? null : (
        <p className="mb-0 small text-body-secondary text-break">{account.email}</p>
      )}
      {onNewLink === undefined || !active ? null : confirming ? (
        <div ref={confirmRef} tabIndex={-1} className="mt-3">
          <p className="fw-semibold text-break">{t('accounts.newLink.question', { name })}</p>
          {error === null ? null : <ErrorAlert error={error} />}
          <div className="action-group">
            <ActionButton icon="key" disabled={busy || newLinkDisabled} onClick={() => void issue()}>
              {busy ? t('accounts.newLink.creating') : t('accounts.newLink.confirm')}
            </ActionButton>
            <ActionButton icon="close" disabled={busy} onClick={cancel}>
              {t('accounts.newLink.cancel')}
            </ActionButton>
          </div>
        </div>
      ) : (
        <ActionButton
          ref={setActionButton}
          icon="key"
          className="mt-3"
          disabled={newLinkDisabled}
          aria-label={t('accounts.newLink.actionFor', { name })}
          onClick={() => {
            setConfirming(true);
          }}
        >
          {t('accounts.newLink.action')}
        </ActionButton>
      )}
    </li>
  );
}
