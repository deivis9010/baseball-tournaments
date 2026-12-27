import type { MembershipWithAccountResponse } from '@baseball-tournaments/contracts/core';
import { useEffect, useId, useRef, useState } from 'react';
import Badge from 'react-bootstrap/Badge';

import { leagueRoleLabel } from '../../../app/role-labels';
import { useTranslation } from '../../../core/i18n/use-translation';
import { ActionButton } from '../../../core/ui/ActionButton';
import { LeagueRoleErrorAlert } from './LeagueRoleErrorAlert';

export interface LeagueRoleItemProps {
  member: MembershipWithAccountResponse;
  /**
   * Offers "Remove", which asks for confirmation in place. On success the page reads the list again (the
   * item leaves it) and announces it; a rejection is shown in the item. Resolves `false` when nothing was
   * removed and the page dealt with it (another action is on its way, or the role was gone already).
   */
  onRemove?: () => Promise<boolean>;
  /** The only board member of the league: the confirmation warns that the league is left without one. */
  lastBoard?: boolean;
  /** Disables "Remove" and its confirmation while another action of the page is on its way. */
  actionsDisabled?: boolean;
}

/** The name a member is shown by: the display name of its account, else its email. */
export function memberName(member: MembershipWithAccountResponse): string {
  return member.account.displayName ?? member.account.email;
}

/**
 * One role of the league: the name of the account (its email below when it has a name), the role and
 * a mark in text when the account is deactivated.
 *
 * "Remove" (`danger`) asks for confirmation in place, naming the person and the role, and warns when it
 * is the last board member (the removal is allowed). The confirmation and any error receive the focus;
 * "Cancel" gives it back to "Remove". One request at a time: a ref stops a fast second click before the
 * next render and is released in `finally`, so after a rejection the buttons work again.
 */
export function LeagueRoleItem({ member, onRemove, lastBoard = false, actionsDisabled = false }: LeagueRoleItemProps) {
  const { t } = useTranslation();
  const { account } = member;
  const roleKey = leagueRoleLabel(member.role);
  const role = roleKey === undefined ? member.role : t(roleKey);
  const name = memberName(member);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  // State updates only show on the next render; the ref stops a second fast click at once.
  const busyRef = useRef(false);
  const focusRef = useRef<HTMLDivElement>(null);
  const removeButtonRef = useRef<HTMLButtonElement>(null);
  /** Set on "Cancel": "Remove" receives the focus once it is back. */
  const returnFocusRef = useRef(false);
  const warningId = useId();
  const locked = busy || actionsDisabled;

  useEffect(() => {
    if (confirming || error !== null) {
      focusRef.current?.focus();
    }
  }, [confirming, error]);

  useEffect(() => {
    if (!confirming && returnFocusRef.current) {
      returnFocusRef.current = false;
      removeButtonRef.current?.focus();
    }
  }, [confirming]);

  async function remove() {
    if (onRemove === undefined || actionsDisabled || busyRef.current) {
      return;
    }
    busyRef.current = true;
    setBusy(true);
    setError(null);
    try {
      await onRemove();
    } catch (caught: unknown) {
      setError(caught);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  function cancel() {
    returnFocusRef.current = true;
    setConfirming(false);
    setError(null);
  }

  function renderConfirmation() {
    return (
      <div ref={focusRef} tabIndex={-1} className="mt-3">
        <p className="fw-semibold text-break">{t('leagueRoles.confirmRemove.question', { role, name })}</p>
        {lastBoard ? (
          <p id={warningId} className="text-break">
            {t('leagueRoles.confirmRemove.lastBoard')}
          </p>
        ) : null}
        {error === null ? null : <LeagueRoleErrorAlert error={error} />}
        <div className="action-group">
          <ActionButton
            icon="trash"
            variant="danger"
            disabled={locked}
            aria-describedby={lastBoard ? warningId : undefined}
            onClick={() => void remove()}
          >
            {busy ? t('leagueRoles.confirmRemove.removing') : t('leagueRoles.confirmRemove.confirm')}
          </ActionButton>
          <ActionButton icon="close" disabled={busy} onClick={cancel}>
            {t('leagueRoles.confirmRemove.cancel')}
          </ActionButton>
        </div>
      </div>
    );
  }

  return (
    <li className="list-group-item py-3">
      <div className="d-flex flex-wrap align-items-center gap-2">
        <span className="fw-semibold text-break">{name}</span>
        {/* The spaces keep the text readable; flex hides them. */}{' '}
        {roleKey === undefined ? null : (
          <Badge bg="light" text="dark" className="border">
            {role}
          </Badge>
        )}{' '}
        {account.active ? null : <Badge bg="secondary">{t('leagueRoles.inactiveAccount')}</Badge>}
      </div>
      {account.displayName === undefined ? null : (
        <p className="mb-0 small text-body-secondary text-break">{account.email}</p>
      )}
      {onRemove === undefined ? null : confirming ? (
        renderConfirmation()
      ) : (
        <div className="action-group mt-3">
          <ActionButton
            ref={removeButtonRef}
            icon="trash"
            variant="danger"
            disabled={locked}
            aria-label={t('leagueRoles.removeFor', { role, name })}
            onClick={() => {
              setError(null);
              setConfirming(true);
            }}
          >
            {t('leagueRoles.remove')}
          </ActionButton>
        </div>
      )}
    </li>
  );
}
