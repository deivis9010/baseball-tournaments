import type { MembershipWithAccountResponse } from '@baseball-tournaments/contracts/core';
import Badge from 'react-bootstrap/Badge';

import { leagueRoleLabel } from '../../../app/role-labels';
import { useTranslation } from '../../../core/i18n/use-translation';

export interface LeagueRoleItemProps {
  member: MembershipWithAccountResponse;
}

/** The name a member is shown by: the display name of its account, else its email. */
export function memberName(member: MembershipWithAccountResponse): string {
  return member.account.displayName ?? member.account.email;
}

/**
 * One role of the league: the name of the account (its email below when it has a name), the role and
 * a mark in text when the account is deactivated.
 */
export function LeagueRoleItem({ member }: LeagueRoleItemProps) {
  const { t } = useTranslation();
  const { account } = member;
  const roleKey = leagueRoleLabel(member.role);

  return (
    <li className="list-group-item py-3">
      <div className="d-flex flex-wrap align-items-center gap-2">
        <span className="fw-semibold text-break">{memberName(member)}</span>
        {/* The spaces keep the text readable; flex hides them. */}{' '}
        {roleKey === undefined ? null : (
          <Badge bg="light" text="dark" className="border">
            {t(roleKey)}
          </Badge>
        )}{' '}
        {account.active ? null : <Badge bg="secondary">{t('leagueRoles.inactiveAccount')}</Badge>}
      </div>
      {account.displayName === undefined ? null : (
        <p className="mb-0 small text-body-secondary text-break">{account.email}</p>
      )}
    </li>
  );
}
