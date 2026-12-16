import {
  TOURNAMENT_STATUSES,
  type TournamentResponse,
  type TournamentStatus,
} from '@baseball-tournaments/contracts/baseball';
import { useEffect, useId, useRef, useState } from 'react';
import Badge from 'react-bootstrap/Badge';
import Button from 'react-bootstrap/Button';
import { Link } from 'react-router';

import { formatCalendarDate } from '../../../core/dates/calendar-date';
import type { TranslationKey } from '../../../core/i18n/types';
import { useTranslation } from '../../../core/i18n/use-translation';
import { ErrorAlert } from '../../../core/ui/ErrorAlert';
import { nextTournamentStatuses, TOURNAMENT_STATUS_TEXTS } from '../tournament-labels';

export interface TournamentItemActions {
  onEdit: () => void;
  /** Moves the tournament to `status`. A rejection is shown in the item. */
  onChangeStatus: (status: TournamentStatus) => Promise<void>;
  /** Deletes the tournament (drafts only). A rejection is shown in the item. */
  onDelete: () => Promise<void>;
}

export interface TournamentItemProps {
  tournament: TournamentResponse;
  /** Name of its category; `undefined` when the category is not known to the page. */
  categoryName?: string;
  /** Address of the tournament's rules screen. */
  settingsPath: string;
  /** Without them the item is read-only: no edit, status or delete actions. */
  actions?: TournamentItemActions;
}

/** A status move that cannot be undone, or the deletion, confirmed in place. */
type Panel = 'none' | 'finished' | 'cancelled' | 'delete';

type Busy = 'status' | 'delete' | null;

/** Button text of each status move. `draft` is never a next status. */
const MOVE_TEXTS: Readonly<Record<TournamentStatus, TranslationKey>> = {
  draft: 'tournaments.actions.activate',
  active: 'tournaments.actions.activate',
  finished: 'tournaments.actions.finish',
  cancelled: 'tournaments.actions.cancel',
};

/**
 * One tournament of the list: name, status in text, category, slug, dates and a link to its rules. An
 * account that may write gets edit, the status moves `TOURNAMENT_STATUS_TRANSITIONS` allows (finishing
 * and cancelling are confirmed: there is no way back) and, while it is a draft, delete with
 * confirmation. On success the page reloads the list, which replaces this item.
 */
export function TournamentItem({ tournament, categoryName, settingsPath, actions }: TournamentItemProps) {
  const { t, locale } = useTranslation();
  const [panel, setPanel] = useState<Panel>('none');
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<unknown>(null);
  const focusRef = useRef<HTMLDivElement>(null);
  const nameId = useId();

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
  const name = tournament.name;

  function renderPanel(itemActions: TournamentItemActions, open: Exclude<Panel, 'none'>) {
    const question: Record<typeof open, string> = {
      finished: t('tournaments.confirmFinish.question', { name }),
      cancelled: t('tournaments.confirmCancel.question', { name }),
      delete: t('tournaments.confirmDelete.question', { name }),
    };
    return (
      <div ref={focusRef} tabIndex={-1} className="mt-3">
        <p className="fw-semibold">{question[open]}</p>
        {error === null ? null : <ErrorAlert error={error} />}
        <div className="d-flex flex-column flex-sm-row gap-2">
          {open === 'delete' ? (
            <Button
              size="lg"
              variant="danger"
              disabled={working}
              onClick={() => void run('delete', itemActions.onDelete)}
            >
              {busy === 'delete' ? t('tournaments.confirmDelete.deleting') : t('tournaments.confirmDelete.confirm')}
            </Button>
          ) : (
            <Button
              size="lg"
              variant={open === 'cancelled' ? 'danger' : 'warning'}
              disabled={working}
              onClick={() => void run('status', () => itemActions.onChangeStatus(open))}
            >
              {busy === 'status'
                ? t('tournaments.saving')
                : open === 'cancelled'
                  ? t('tournaments.confirmCancel.confirm')
                  : t('tournaments.confirmFinish.confirm')}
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
            {t('tournaments.keep')}
          </Button>
        </div>
      </div>
    );
  }

  function moveButton(itemActions: TournamentItemActions, status: TournamentStatus) {
    const irreversible = status === TOURNAMENT_STATUSES.FINISHED || status === TOURNAMENT_STATUSES.CANCELLED;
    return (
      <Button
        key={status}
        size="lg"
        variant={irreversible ? 'outline-warning' : 'outline-success'}
        disabled={working}
        onClick={() => {
          if (status === TOURNAMENT_STATUSES.FINISHED || status === TOURNAMENT_STATUSES.CANCELLED) {
            openPanel(status);
          } else {
            void run('status', () => itemActions.onChangeStatus(status));
          }
        }}
      >
        {t(MOVE_TEXTS[status])}
      </Button>
    );
  }

  function renderActions(itemActions: TournamentItemActions) {
    return (
      <>
        {error === null ? null : (
          <div ref={focusRef} tabIndex={-1} className="mt-3">
            <ErrorAlert error={error} className="mb-0" />
          </div>
        )}
        <div role="group" aria-labelledby={nameId} className="d-flex flex-wrap gap-2 mt-3">
          <Button size="lg" variant="outline-primary" disabled={working} onClick={itemActions.onEdit}>
            {t('tournaments.actions.edit')}
          </Button>
          {nextTournamentStatuses(tournament.status).map((status) => moveButton(itemActions, status))}
          {tournament.status === TOURNAMENT_STATUSES.DRAFT ? (
            <Button
              size="lg"
              variant="outline-danger"
              disabled={working}
              onClick={() => {
                openPanel('delete');
              }}
            >
              {t('tournaments.actions.delete')}
            </Button>
          ) : null}
        </div>
      </>
    );
  }

  return (
    <li className="list-group-item py-3">
      <div className="d-flex flex-wrap align-items-center gap-2">
        <span id={nameId} className="fw-semibold text-break">
          {name}
        </span>
        {/* The space keeps the text readable ("Torneo Aluminio Borrador"); flex hides it. */}{' '}
        <Badge bg={tournament.status === TOURNAMENT_STATUSES.ACTIVE ? 'success' : 'secondary'}>
          {t(TOURNAMENT_STATUS_TEXTS[tournament.status])}
        </Badge>
      </div>
      <p className="mb-0 small text-body-secondary text-break">
        {t('tournaments.category', { name: categoryName ?? '…' })} · {tournament.slug}
      </p>
      <p className="mb-0 mt-1">
        {t('tournaments.dates', {
          startsOn: formatCalendarDate(tournament.startsOn, locale),
          endsOn: formatCalendarDate(tournament.endsOn, locale),
        })}
      </p>
      <Link to={settingsPath} className="btn btn-outline-secondary btn-lg mt-3">
        {t('tournaments.settingsLink', { name })}
      </Link>
      {actions === undefined ? null : panel === 'none' ? renderActions(actions) : renderPanel(actions, panel)}
    </li>
  );
}
