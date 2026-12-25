import { Link } from 'react-router';

import { useTranslation } from '../../i18n/use-translation';
import { ActionIcon } from '../../ui/ActionIcon';

export interface AccountsCardProps {
  /** Address of the account list. */
  to: string;
}

/**
 * A link to the account list, as a full-width card of at least 44 px: its title and what it is for.
 * The app shows it only to a super admin; the route and the API check it again.
 */
export function AccountsCard({ to }: AccountsCardProps) {
  const { t } = useTranslation();

  return (
    <div className="list-group mb-4">
      <Link
        to={to}
        className="list-group-item list-group-item-action d-flex align-items-center justify-content-between gap-2 px-3 py-3"
      >
        <span className="text-break">
          <span className="d-block fw-semibold">{t('accounts.card.title')}</span>{' '}
          <span className="d-block small text-body-secondary">{t('accounts.card.description')}</span>
        </span>
        <ActionIcon name="next" />
      </Link>
    </div>
  );
}
