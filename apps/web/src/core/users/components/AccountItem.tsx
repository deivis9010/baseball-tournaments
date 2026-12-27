import {
  PLATFORM_ROLES,
  USER_STATUSES,
  type UserResponse,
  type UserStatus,
} from '@baseball-tournaments/contracts/core';
import { useEffect, useRef, useState } from 'react';
import Badge from 'react-bootstrap/Badge';

import { useTranslation } from '../../i18n/use-translation';
import { ActionButton } from '../../ui/ActionButton';
import { ErrorAlert } from '../../ui/ErrorAlert';

export interface AccountItemProps {
  account: UserResponse;
  /** The signed-in account itself: its deactivation warns that it signs the admin out. */
  isSelf?: boolean;
  /**
   * Offers "New link" on an active account (a deactivated one cannot use it). Issues the link after a
   * confirmation; a rejection is shown in the item, and on success the page shows the link.
   */
  onNewLink?: () => Promise<void>;
  /**
   * Offers "Deactivate" (after a confirmation) or "Reactivate" (at once). On success the page updates
   * the account in place and the item announces it; a rejection is shown in the item. Resolves
   * `false` when nothing changed and the page dealt with it (the account is gone).
   */
  onSetStatus?: (status: UserStatus) => Promise<boolean>;
  /** Disables every action and confirmation while a request for another account is on its way. */
  actionsDisabled?: boolean;
  /** The "New link" button, so the page gives it the focus back when the link panel closes. */
  newLinkRef?: (element: HTMLButtonElement | null) => void;
}

/** The confirmation shown in place, if any. */
type Panel = 'none' | 'newLink' | 'deactivate';

type Busy = 'newLink' | 'deactivate' | 'reactivate' | null;

/** The button that receives the focus once the actions are back. */
type FocusTarget = 'newLink' | 'status';

/** The name an account is shown by: its display name, else its email. */
export function accountName(account: UserResponse): string {
  return account.displayName ?? account.email;
}

/**
 * One account of the list: its name (or email), the email under a display name, its status and a
 * super admin mark. Each badge says its meaning in text, so it does not depend on the color alone.
 *
 * Actions, one request at a time (a ref stops a fast second click before the next render):
 * - "New link" (active accounts) asks for confirmation in place, because the links created before
 *   stop working.
 * - "Deactivate" (`danger`) asks for confirmation, because it closes every session of the account and
 *   voids its links; on the admin's own account the question says it signs them out.
 * - "Reactivate" runs at once: it gives back no session or link, so the announcement says to send a
 *   new link if the person has no password.
 *
 * A confirmation and any error receive the focus; "Cancel" gives it back to the button that opened the
 * confirmation, and a status change gives it to the status button that replaces the one used. The
 * outcome is announced in the item's `role="status"` region, which is always there.
 */
export function AccountItem({
  account,
  isSelf = false,
  onNewLink,
  onSetStatus,
  actionsDisabled = false,
  newLinkRef,
}: AccountItemProps) {
  const { t } = useTranslation();
  const [panel, setPanel] = useState<Panel>('none');
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<unknown>(null);
  /** The status this item last set; announced while the account still has it. */
  const [announced, setAnnounced] = useState<UserStatus | null>(null);
  // State updates only show on the next render; the ref stops a second fast click at once.
  const busyRef = useRef(false);
  const focusRef = useRef<HTMLDivElement>(null);
  const newLinkButtonRef = useRef<HTMLButtonElement | null>(null);
  const statusButtonRef = useRef<HTMLButtonElement>(null);
  /** Set on "Cancel" and after a status change: the button that receives the focus once it is back. */
  const focusAfterRef = useRef<FocusTarget | null>(null);
  const active = account.status === USER_STATUSES.ACTIVE;
  const superAdmin = account.platformRoles.includes(PLATFORM_ROLES.SUPER_ADMIN);
  const name = accountName(account);
  const locked = busy !== null || actionsDisabled;

  useEffect(() => {
    if (panel !== 'none' || error !== null) {
      focusRef.current?.focus();
    }
  }, [panel, error]);

  useEffect(() => {
    const target = focusAfterRef.current;
    if (target !== null && panel === 'none' && busy === null) {
      focusAfterRef.current = null;
      (target === 'newLink' ? newLinkButtonRef.current : statusButtonRef.current)?.focus();
    }
  }, [panel, busy]);

  function setNewLinkButton(element: HTMLButtonElement | null) {
    newLinkButtonRef.current = element;
    newLinkRef?.(element);
  }

  /** Runs one request of the item; a rejection is shown and the actions are enabled again. */
  async function run(action: Exclude<Busy, null>, task: () => Promise<boolean>, onSuccess: () => void) {
    if (actionsDisabled || busyRef.current) {
      return;
    }
    busyRef.current = true;
    setBusy(action);
    setError(null);
    setAnnounced(null);
    try {
      if (await task()) {
        onSuccess();
      }
    } catch (caught: unknown) {
      setError(caught);
    } finally {
      busyRef.current = false;
      setBusy(null);
    }
  }

  function issue() {
    if (onNewLink === undefined) {
      return;
    }
    void run(
      'newLink',
      async () => {
        await onNewLink();
        return true;
      },
      () => {
        setPanel('none');
      },
    );
  }

  function changeStatus(status: UserStatus) {
    if (onSetStatus === undefined) {
      return;
    }
    const action = status === USER_STATUSES.INACTIVE ? 'deactivate' : 'reactivate';
    void run(
      action,
      () => onSetStatus(status),
      () => {
        focusAfterRef.current = 'status';
        setPanel('none');
        setAnnounced(status);
      },
    );
  }

  function open(next: Exclude<Panel, 'none'>) {
    setError(null);
    setAnnounced(null);
    setPanel(next);
  }

  function cancel() {
    focusAfterRef.current = panel === 'newLink' ? 'newLink' : 'status';
    setPanel('none');
    setError(null);
  }

  const canIssue = onNewLink !== undefined && active;

  function renderConfirmation() {
    const deactivating = panel === 'deactivate';
    const question = deactivating
      ? isSelf
        ? t('accounts.status.deactivateSelfQuestion')
        : t('accounts.status.deactivateQuestion', { name })
      : t('accounts.newLink.question', { name });
    return (
      <div ref={focusRef} tabIndex={-1} className="mt-3">
        <p className="fw-semibold text-break">{question}</p>
        {error === null ? null : <ErrorAlert error={error} />}
        <div className="action-group">
          {deactivating ? (
            <ActionButton
              icon="pause"
              variant="danger"
              disabled={locked}
              onClick={() => {
                changeStatus(USER_STATUSES.INACTIVE);
              }}
            >
              {busy === 'deactivate' ? t('accounts.status.deactivating') : t('accounts.status.confirm')}
            </ActionButton>
          ) : (
            <ActionButton icon="key" disabled={locked} onClick={issue}>
              {busy === 'newLink' ? t('accounts.newLink.creating') : t('accounts.newLink.confirm')}
            </ActionButton>
          )}
          <ActionButton icon="close" disabled={busy !== null} onClick={cancel}>
            {deactivating ? t('accounts.status.cancel') : t('accounts.newLink.cancel')}
          </ActionButton>
        </div>
      </div>
    );
  }

  function renderActions() {
    return (
      <>
        {error === null ? null : (
          <div ref={focusRef} tabIndex={-1} className="mt-3">
            <ErrorAlert error={error} className="mb-0" />
          </div>
        )}
        <div className="action-group mt-3">
          {canIssue ? (
            <ActionButton
              ref={setNewLinkButton}
              icon="key"
              disabled={locked}
              aria-label={t('accounts.newLink.actionFor', { name })}
              onClick={() => {
                open('newLink');
              }}
            >
              {t('accounts.newLink.action')}
            </ActionButton>
          ) : null}
          {onSetStatus === undefined ? null : active ? (
            <ActionButton
              ref={statusButtonRef}
              icon="pause"
              variant="danger"
              disabled={locked}
              aria-label={t('accounts.status.deactivateFor', { name })}
              onClick={() => {
                open('deactivate');
              }}
            >
              {t('accounts.status.deactivate')}
            </ActionButton>
          ) : (
            <ActionButton
              ref={statusButtonRef}
              icon="play"
              disabled={locked}
              aria-label={t('accounts.status.reactivateFor', { name })}
              onClick={() => {
                changeStatus(USER_STATUSES.ACTIVE);
              }}
            >
              {busy === 'reactivate' ? t('accounts.status.reactivating') : t('accounts.status.reactivate')}
            </ActionButton>
          )}
        </div>
      </>
    );
  }

  const hasActions = canIssue || onSetStatus !== undefined;
  const showConfirmation =
    panel === 'deactivate' ? onSetStatus !== undefined && active : panel === 'newLink' && canIssue;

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
      {/* Always there, so screen readers announce a status change made here. */}
      <div role="status">
        {announced !== null && announced === account.status ? (
          <p className="mb-0 mt-2 text-break">
            {announced === USER_STATUSES.INACTIVE
              ? t('accounts.status.deactivated', { name })
              : t('accounts.status.reactivated', { name })}
          </p>
        ) : null}
      </div>
      {!hasActions ? null : showConfirmation ? renderConfirmation() : renderActions()}
    </li>
  );
}
