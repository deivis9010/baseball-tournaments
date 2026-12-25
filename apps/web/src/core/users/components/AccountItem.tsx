import { PLATFORM_ROLES, USER_STATUSES, type UserResponse } from '@baseball-tournaments/contracts/core';
import Badge from 'react-bootstrap/Badge';

import { useTranslation } from '../../i18n/use-translation';

export interface AccountItemProps {
  account: UserResponse;
}

/** The name an account is shown by: its display name, else its email. */
export function accountName(account: UserResponse): string {
  return account.displayName ?? account.email;
}

/**
 * One account of the list: its name (or email), the email under a display name, its status and a
 * super admin mark. Each badge says its meaning in text, so it does not depend on the color alone.
 */
export function AccountItem({ account }: AccountItemProps) {
  const { t } = useTranslation();
  const active = account.status === USER_STATUSES.ACTIVE;
  const superAdmin = account.platformRoles.includes(PLATFORM_ROLES.SUPER_ADMIN);

  return (
    <li className="list-group-item py-3">
      <div className="d-flex flex-wrap align-items-center gap-2">
        <span className="fw-semibold text-break">{accountName(account)}</span>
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
    </li>
  );
}
