import type { TeamResponse } from '@baseball-tournaments/contracts/baseball';
import { useEffect, useId, useRef, useState } from 'react';
import Badge from 'react-bootstrap/Badge';
import Button from 'react-bootstrap/Button';

import { useTranslation } from '../../../core/i18n/use-translation';
import { ErrorAlert } from '../../../core/ui/ErrorAlert';
import { hexColorOf } from '../team-form';
import { ColorSwatch } from './ColorSwatch';

export interface TeamItemActions {
  onEdit: () => void;
  /** Deactivates (`false`) or reactivates (`true`) the team. A rejection is shown in the item. */
  onSetActive: (active: boolean) => Promise<void>;
}

export interface TeamItemProps {
  team: TeamResponse;
  /** Without them the item is read-only: no edit or (de)activate actions. */
  actions?: TeamItemActions;
}

/**
 * One team of the list: name, inactive mark (in text, not only color), slug, its colors as swatches
 * named in text and, for an account that may write, its actions in a group named after the team. On
 * success the page reloads the list, which replaces this item.
 */
export function TeamItem({ team, actions }: TeamItemProps) {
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

  async function setActive(itemActions: TeamItemActions, active: boolean) {
    setBusy(true);
    setError(null);
    try {
      await itemActions.onSetActive(active);
    } catch (caught: unknown) {
      setError(caught);
      setBusy(false);
    }
  }

  // The left bar takes the team's primary color; an invalid value leaves the neutral border.
  const primaryHex = hexColorOf(team.colors.primary);

  return (
    <li className="list-group-item team-item py-3" style={primaryHex ? { borderLeftColor: primaryHex } : undefined}>
      <div className="d-flex flex-wrap align-items-center gap-2">
        <ColorSwatch color={team.colors.primary} labelKey="teams.primaryColor" />
        <ColorSwatch color={team.colors.secondary} labelKey="teams.secondaryColor" />
        <span id={nameId} className="fw-semibold text-break team-item-name">
          {team.name}
        </span>
        {/* The space keeps the text readable ("Leones Inactivo"); flex hides it. */}{' '}
        {team.active ? null : <Badge bg="secondary">{t('teams.inactive')}</Badge>}
      </div>
      <p className="mb-0 small text-body-secondary text-break">{team.slug}</p>
      {actions === undefined ? null : (
        <>
          {error === null ? null : (
            <div ref={errorRef} tabIndex={-1} className="mt-3">
              <ErrorAlert error={error} className="mb-0" />
            </div>
          )}
          <div role="group" aria-labelledby={nameId} className="d-flex flex-wrap gap-2 mt-3">
            <Button size="lg" variant="outline-primary" disabled={busy} onClick={actions.onEdit}>
              {t('teams.actions.edit')}
            </Button>
            <Button
              size="lg"
              variant="outline-secondary"
              disabled={busy}
              onClick={() => void setActive(actions, !team.active)}
            >
              {team.active ? t('teams.actions.deactivate') : t('teams.actions.reactivate')}
            </Button>
          </div>
        </>
      )}
    </li>
  );
}
