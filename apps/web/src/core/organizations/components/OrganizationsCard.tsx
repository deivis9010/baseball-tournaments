import { Link } from 'react-router';

import { useTranslation } from '../../i18n/use-translation';
import { ActionIcon } from '../../ui/ActionIcon';

export interface OrganizationsCardProps {
  /** Address of the organization list. */
  to: string;
}

/**
 * A link to the organization list, as a full-width card of at least 44 px: its title and what it is
 * for. The app shows it only to a super admin; the route and the API check it again.
 */
export function OrganizationsCard({ to }: OrganizationsCardProps) {
  const { t } = useTranslation();

  return (
    <div className="list-group mb-4">
      <Link
        to={to}
        className="list-group-item list-group-item-action d-flex align-items-center justify-content-between gap-2 px-3 py-3"
      >
        <span className="text-break">
          <span className="d-block fw-semibold">{t('organizations.card.title')}</span>{' '}
          <span className="d-block small text-body-secondary">{t('organizations.card.description')}</span>
        </span>
        <ActionIcon name="next" />
      </Link>
    </div>
  );
}
