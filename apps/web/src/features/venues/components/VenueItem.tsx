import type { VenueResponse } from '@baseball-tournaments/contracts/baseball';
import { useEffect, useId, useRef, useState } from 'react';
import Badge from 'react-bootstrap/Badge';
import Button from 'react-bootstrap/Button';

import { useTranslation } from '../../../core/i18n/use-translation';
import { ErrorAlert } from '../../../core/ui/ErrorAlert';
import { venueMapUrl } from '../venue-form';

export interface VenueItemActions {
  onEdit: () => void;
  /** Deactivates (`false`) or reactivates (`true`) the venue. A rejection is shown in the item. */
  onSetActive: (active: boolean) => Promise<void>;
}

export interface VenueItemProps {
  venue: VenueResponse;
  /** Without them the item is read-only: no edit or (de)activate actions. */
  actions?: VenueItemActions;
}

/**
 * One venue of the list: name, inactive mark (in text, not only color), address, a link to the map
 * when it has a location and, for an account that may write, its actions in a group named after the
 * venue. On success the page reloads the list, which replaces this item.
 */
export function VenueItem({ venue, actions }: VenueItemProps) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  const nameId = useId();
  const mapUrl = venueMapUrl(venue.location);

  useEffect(() => {
    if (error !== null) {
      errorRef.current?.focus();
    }
  }, [error]);

  async function setActive(itemActions: VenueItemActions, active: boolean) {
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
          {venue.name}
        </span>
        {/* The space keeps the text readable ("Parque Inactivo"); flex hides it. */}{' '}
        {venue.active ? null : <Badge bg="secondary">{t('venues.inactive')}</Badge>}
      </div>
      {venue.address === undefined ? null : <p className="mb-0 mt-1 text-break">{venue.address}</p>}
      {mapUrl === undefined ? null : (
        <a href={mapUrl} target="_blank" rel="noopener noreferrer" className="d-inline-block py-3">
          {t('venues.map')} <span className="visually-hidden">{t('venues.newTab')}</span>
        </a>
      )}
      {actions === undefined ? null : (
        <>
          {error === null ? null : (
            <div ref={errorRef} tabIndex={-1} className="mt-3">
              <ErrorAlert error={error} className="mb-0" />
            </div>
          )}
          <div role="group" aria-labelledby={nameId} className="d-flex flex-wrap gap-2 mt-3">
            <Button size="lg" variant="outline-primary" disabled={busy} onClick={actions.onEdit}>
              {t('venues.actions.edit')}
            </Button>
            <Button
              size="lg"
              variant="outline-secondary"
              disabled={busy}
              onClick={() => void setActive(actions, !venue.active)}
            >
              {venue.active ? t('venues.actions.deactivate') : t('venues.actions.reactivate')}
            </Button>
          </div>
        </>
      )}
    </li>
  );
}
