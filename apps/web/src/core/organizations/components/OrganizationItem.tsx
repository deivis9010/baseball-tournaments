import { ORGANIZATION_STATUSES, type OrganizationResponse } from '@baseball-tournaments/contracts/core';
import type { ReactNode } from 'react';
import { useId } from 'react';
import Badge from 'react-bootstrap/Badge';

import { useTranslation } from '../../i18n/use-translation';
import { ActionButton, ActionLink } from '../../ui/ActionButton';

export interface OrganizationItemProps {
  organization: OrganizationResponse;
  /** Address of the organization's home; the app builds it (core does not know the domain routes). */
  homePath: string;
  /** Opens the edit form of the organization, shown in place of the actions. */
  onEdit: () => void;
  /** Disables "Edit" while another form is open. */
  editDisabled?: boolean;
  /** The "Edit" button, so the page gives it the focus back when the form closes. */
  editRef?: (element: HTMLButtonElement | null) => void;
  /** The edit form of this organization, when it is open. */
  children?: ReactNode;
}

/**
 * One organization of the list: its name, its slug and an inactive mark (in text, not only color),
 * with "Edit" and a link to its home in a group named after it. While its edit form is open, the form
 * replaces the actions.
 */
export function OrganizationItem({
  organization,
  homePath,
  onEdit,
  editDisabled = false,
  editRef,
  children,
}: OrganizationItemProps) {
  const { t } = useTranslation();
  const nameId = useId();
  const { name } = organization;
  const inactive = organization.status === ORGANIZATION_STATUSES.INACTIVE;

  return (
    <li className="list-group-item py-3">
      <div className="d-flex flex-wrap align-items-center gap-2">
        <span id={nameId} className="fw-semibold text-break">
          {name}
        </span>
        {/* The space keeps the text readable ("Liga Inactiva"); flex hides it. */}{' '}
        {inactive ? <Badge bg="secondary">{t('organizations.inactive')}</Badge> : null}
      </div>
      <p className="mb-0 small text-body-secondary text-break">{organization.slug}</p>
      {children === undefined || children === null ? (
        <div role="group" aria-labelledby={nameId} className="action-group mt-3">
          <ActionButton
            ref={editRef}
            icon="edit"
            disabled={editDisabled}
            aria-label={t('organizations.edit.actionFor', { name })}
            onClick={onEdit}
          >
            {t('organizations.edit.action')}
          </ActionButton>
          <ActionLink to={homePath} icon="next" aria-label={t('organizations.openFor', { name })}>
            {t('organizations.open')}
          </ActionLink>
        </div>
      ) : (
        <div className="mt-3">{children}</div>
      )}
    </li>
  );
}
