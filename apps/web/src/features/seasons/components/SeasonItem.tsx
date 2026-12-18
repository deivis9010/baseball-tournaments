import { SEASON_STATUSES, type SeasonResponse, type SeasonStatus } from '@baseball-tournaments/contracts/baseball';
import { useEffect, useId, useRef, useState } from 'react';
import Badge from 'react-bootstrap/Badge';
import Button from 'react-bootstrap/Button';

import { useTranslation } from '../../../core/i18n/use-translation';
import { ErrorAlert } from '../../../core/ui/ErrorAlert';
import { nextSeasonStatuses, SEASON_STATUS_TEXTS, seasonLabel, seasonNeedsClosing } from '../season-labels';

export interface SeasonItemActions {
  onEdit: () => void;
  /** Moves the season to `status`. A rejection is shown in the item. */
  onChangeStatus: (status: SeasonStatus) => Promise<void>;
  /** Deletes the season. A rejection (for example `SEASON_HAS_TOURNAMENTS`) is shown in the item. */
  onDelete: () => Promise<void>;
}

export interface SeasonItemProps {
  season: SeasonResponse;
  /** Today as `YYYY-MM-DD`, for the "the year has ended" alert. */
  today: string;
  /** Without them the item is read-only: no rename, status or delete actions. */
  actions?: SeasonItemActions;
}

/** The irreversible flows confirmed in place: nothing, closing the season or deleting it. */
type Panel = 'none' | 'finish' | 'delete';

type Busy = 'status' | 'delete' | null;

/**
 * One season of the list: its name (or "Temporada <year>"), the year when it has its own name, its
 * status in text and, when its year has ended and it is still open, an alert to close it. An account
 * that may write gets rename, the status moves `SEASON_STATUS_TRANSITIONS` allows (closing asks for
 * confirmation: there is no way back) and delete with confirmation. On success the page reloads the
 * list, which replaces this item.
 */
export function SeasonItem({ season, today, actions }: SeasonItemProps) {
  const { t } = useTranslation();
  const [panel, setPanel] = useState<Panel>('none');
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<unknown>(null);
  const focusRef = useRef<HTMLDivElement>(null);
  const nameId = useId();
  const label = seasonLabel(season, t);

  useEffect(() => {
    // The confirmation and any error receive the focus, so they are read at once.
    if (panel !== 'none' || error !== null) {
      focusRef.current?.focus();
    }
  }, [panel, error]);

  async function run(action: Exclude<Busy, null>, task: () => Promise<void>) {
    setBusy(action);
    setError(null);
    try {
      await task();
    } catch (caught: unknown) {
      setError(caught);
      setBusy(null);
    }
  }

  function openPanel(next: Panel) {
    setError(null);
    setPanel(next);
  }

  const working = busy !== null;

  function renderPanel(itemActions: SeasonItemActions) {
    const finishing = panel === 'finish';
    return (
      <div ref={focusRef} tabIndex={-1} className="mt-3">
        <p className="fw-semibold">
          {finishing
            ? t('seasons.confirmFinish.question', { name: label })
            : t('seasons.confirmDelete.question', { name: label })}
        </p>
        {error === null ? null : <ErrorAlert error={error} />}
        <div className="d-flex flex-column flex-sm-row gap-2">
          {finishing ? (
            <Button
              size="lg"
              variant="warning"
              disabled={working}
              onClick={() => void run('status', () => itemActions.onChangeStatus(SEASON_STATUSES.FINISHED))}
            >
              {busy === 'status' ? t('seasons.confirmFinish.finishing') : t('seasons.confirmFinish.confirm')}
            </Button>
          ) : (
            <Button
              size="lg"
              variant="danger"
              disabled={working}
              onClick={() => void run('delete', itemActions.onDelete)}
            >
              {busy === 'delete' ? t('seasons.confirmDelete.deleting') : t('seasons.confirmDelete.confirm')}
            </Button>
          )}
          <Button
            size="lg"
            variant="outline-secondary"
            disabled={working}
            onClick={() => {
              openPanel('none');
            }}
          >
            {t('seasons.keep')}
          </Button>
        </div>
      </div>
    );
  }

  function renderActions(itemActions: SeasonItemActions) {
    return (
      <>
        {error === null ? null : (
          <div ref={focusRef} tabIndex={-1} className="mt-3">
            <ErrorAlert error={error} className="mb-0" />
          </div>
        )}
        <div role="group" aria-labelledby={nameId} className="d-flex flex-wrap gap-2 mt-3">
          <Button size="lg" variant="outline-primary" disabled={working} onClick={itemActions.onEdit}>
            {t('seasons.actions.edit')}
          </Button>
          {nextSeasonStatuses(season.status).map((status) =>
            status === SEASON_STATUSES.FINISHED ? (
              <Button
                key={status}
                size="lg"
                variant="outline-warning"
                disabled={working}
                onClick={() => {
                  openPanel('finish');
                }}
              >
                {t('seasons.actions.finish')}
              </Button>
            ) : (
              <Button
                key={status}
                size="lg"
                variant="outline-success"
                disabled={working}
                onClick={() => void run('status', () => itemActions.onChangeStatus(status))}
              >
                {t('seasons.actions.activate')}
              </Button>
            ),
          )}
          <Button
            size="lg"
            variant="outline-danger"
            disabled={working}
            onClick={() => {
              openPanel('delete');
            }}
          >
            {t('seasons.actions.delete')}
          </Button>
        </div>
      </>
    );
  }

  return (
    <li className="list-group-item py-3">
      <div className="d-flex flex-wrap align-items-center gap-2">
        <span id={nameId} className="fw-semibold text-break">
          {label}
        </span>
        {/* The space keeps the text readable ("Temporada 2026 Activa"); flex hides it. */}{' '}
        <Badge bg={season.status === SEASON_STATUSES.ACTIVE ? 'success' : 'secondary'}>
          {t(SEASON_STATUS_TEXTS[season.status])}
        </Badge>
      </div>
      {season.name === undefined ? null : (
        <p className="mb-0 small text-body-secondary">{t('seasons.year', { year: season.year })}</p>
      )}
      {seasonNeedsClosing(season, today) ? (
        <div className="alert alert-warning mt-3 mb-0">
          {actions === undefined
            ? t('seasons.yearEnded.readOnly', { year: season.year })
            : t('seasons.yearEnded.board', { year: season.year })}
        </div>
      ) : null}
      {actions === undefined ? null : panel === 'none' ? renderActions(actions) : renderPanel(actions)}
    </li>
  );
}
