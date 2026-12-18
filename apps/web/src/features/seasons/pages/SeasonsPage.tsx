import '../../../core/ui/list-page.css';

import type { SeasonResponse, SeasonStatus } from '@baseball-tournaments/contracts/baseball';
import { DEFAULT_PAGE_LIMIT } from '@baseball-tournaments/contracts/core';
import { useCallback, useEffect, useRef, useState } from 'react';
import Button from 'react-bootstrap/Button';
import Container from 'react-bootstrap/Container';

import { apiClient } from '../../../app/session';
import { localCalendarDate } from '../../../core/dates/calendar-date';
import { useLoad } from '../../../core/http/use-load';
import type { TranslationKey } from '../../../core/i18n/types';
import { useTranslation } from '../../../core/i18n/use-translation';
import { useDocumentTitle } from '../../../core/routing/use-document-title';
import { ErrorAlert } from '../../../core/ui/ErrorAlert';
import { LoadingStatus } from '../../../core/ui/LoadingStatus';
import { useLeague } from '../../leagues/league-context';
import { useCanManageLeague } from '../../leagues/use-can-manage-league';
import { SeasonForm } from '../components/SeasonForm';
import { SeasonItem } from '../components/SeasonItem';
import {
  newSeasonFormValues,
  type SeasonFormValues,
  seasonFormValuesOf,
  toCreateSeasonRequest,
  toUpdateSeasonRequest,
} from '../season-form';
import { seasonLabel } from '../season-labels';
import { changeSeasonStatus, createSeason, deleteSeason, fetchSeasonPage, updateSeason } from '../services/seasons-api';

/** What the page shows besides the list: nothing, the create form or the rename form of one season. */
type Editor =
  { readonly mode: 'none' } | { readonly mode: 'create' } | { readonly mode: 'edit'; season: SeasonResponse };

type DoneKey = 'created' | 'updated' | 'activated' | 'finished' | 'deleted';

/** The last completed change, announced above the list. */
interface Done {
  readonly key: DoneKey;
  readonly name: string;
}

const DONE_TEXTS: Readonly<Record<DoneKey, TranslationKey>> = {
  created: 'seasons.done.created',
  updated: 'seasons.done.updated',
  activated: 'seasons.done.activated',
  finished: 'seasons.done.finished',
  deleted: 'seasons.done.deleted',
};

const STATUS_DONE: Readonly<Record<SeasonStatus, DoneKey>> = {
  planned: 'updated',
  active: 'activated',
  finished: 'finished',
};

const NO_EDITOR: Editor = { mode: 'none' };

/**
 * The league's seasons (`/admin/leagues/:leagueId/seasons`), one per calendar year, newest first and
 * paged with "previous / next". Everybody in the league sees them, with an alert on each open season
 * whose year has ended. An account that may write (board, super admin) also creates them, renames them,
 * moves them along `planned → active → finished` (closing is confirmed: no way back) and deletes them;
 * a season with tournaments cannot be deleted. After every change the current page is loaded again and
 * the change is announced.
 */
export function SeasonsPage() {
  const { t } = useTranslation();
  const league = useLeague();
  const canWrite = useCanManageLeague();
  const title = t('leagues.sections.seasons');
  useDocumentTitle(title, t('app.name'));

  const [page, setPage] = useState(1);
  const [editor, setEditor] = useState<Editor>(NO_EDITOR);
  const [done, setDone] = useState<Done | null>(null);
  const doneRef = useRef<HTMLDivElement>(null);
  // The device's calendar date when the page opens: the alert and a new season's year follow what the user sees.
  const [todayDate] = useState(() => localCalendarDate(new Date()));

  const load = useCallback(
    (signal: AbortSignal) => fetchSeasonPage(apiClient, league.id, { page, limit: DEFAULT_PAGE_LIMIT }, signal),
    [league.id, page],
  );
  const { state, retry } = useLoad(load);

  const pages = state.status === 'loaded' ? Math.max(1, Math.ceil(state.data.total / DEFAULT_PAGE_LIMIT)) : 1;
  useEffect(() => {
    if (done !== null) {
      doneRef.current?.focus();
    }
  }, [done]);

  /**
   * After a change: announce it, close the form and load the list again. When a deletion took the
   * only item of a later page, the previous page is loaded instead.
   */
  function finish(key: DoneKey, name: string, leavesList = false) {
    setEditor(NO_EDITOR);
    setDone({ key, name });
    const lastOnPage = state.status === 'loaded' && state.data.items.length === 1 && page > 1;
    if (leavesList && lastOnPage) {
      setPage(page - 1);
    } else {
      retry();
    }
  }

  async function handleCreate(values: SeasonFormValues) {
    const created = await createSeason(apiClient, league.id, toCreateSeasonRequest(values));
    finish('created', seasonLabel(created, t));
  }

  async function handleUpdate(season: SeasonResponse, values: SeasonFormValues) {
    const body = toUpdateSeasonRequest(season, values);
    if (body === undefined) {
      // Nothing changed: nothing to send.
      setEditor(NO_EDITOR);
      return;
    }
    const updated = await updateSeason(apiClient, league.id, season.id, body);
    finish('updated', seasonLabel(updated, t));
  }

  function itemActions(season: SeasonResponse) {
    return {
      onEdit: () => {
        setDone(null);
        setEditor({ mode: 'edit', season });
      },
      onChangeStatus: async (status: SeasonStatus) => {
        const updated = await changeSeasonStatus(apiClient, league.id, season.id, status);
        finish(STATUS_DONE[status], seasonLabel(updated, t));
      },
      onDelete: async () => {
        await deleteSeason(apiClient, league.id, season.id);
        finish('deleted', seasonLabel(season, t), true);
      },
    };
  }

  return (
    <Container>
      <header className="list-page-header mb-4">
        <h1>{title}</h1>
        <p className="list-page-lead mb-0">{t('seasons.description')}</p>
        {canWrite ? null : <p className="text-body-secondary mt-2 mb-0">{t('seasons.readOnly')}</p>}
      </header>
      {/* Announces the last change; it receives the focus because the item or form that was used is gone. */}
      <div ref={doneRef} tabIndex={-1} role="status">
        {done === null || editor.mode !== 'none' ? null : (
          <div className="alert alert-success">{t(DONE_TEXTS[done.key], { name: done.name })}</div>
        )}
      </div>
      {editor.mode === 'create' && canWrite ? (
        <SeasonForm
          mode="create"
          initialValues={newSeasonFormValues(todayDate)}
          onSubmit={handleCreate}
          onCancel={() => {
            setEditor(NO_EDITOR);
          }}
        />
      ) : null}
      {editor.mode === 'edit' && canWrite ? (
        <SeasonForm
          key={editor.season.id}
          mode="edit"
          initialValues={seasonFormValuesOf(editor.season)}
          onSubmit={(values) => handleUpdate(editor.season, values)}
          onCancel={() => {
            setEditor(NO_EDITOR);
          }}
        />
      ) : null}
      {editor.mode === 'none' ? (
        <>
          {canWrite ? (
            <Button
              size="lg"
              className="w-100 mb-3"
              onClick={() => {
                setDone(null);
                setEditor({ mode: 'create' });
              }}
            >
              {t('seasons.actions.create')}
            </Button>
          ) : null}
          {state.status === 'loading' ? <LoadingStatus label={t('seasons.loading')} /> : null}
          {state.status === 'failed' ? (
            <>
              <ErrorAlert error={state.error} />
              <Button size="lg" onClick={retry}>
                {t('seasons.retry')}
              </Button>
            </>
          ) : null}
          {state.status === 'loaded' && state.data.items.length === 0 ? (
            <p className="list-empty">{t('seasons.empty')}</p>
          ) : null}
          {state.status === 'loaded' && state.data.items.length > 0 ? (
            <ul className="list-group mb-3" aria-label={title}>
              {state.data.items.map((season) => (
                <SeasonItem
                  key={season.id}
                  season={season}
                  today={todayDate}
                  actions={canWrite ? itemActions(season) : undefined}
                />
              ))}
            </ul>
          ) : null}
          {/* Also on an empty later page (changed meanwhile by someone else), so there is a way back. */}
          {state.status === 'loaded' && (pages > 1 || page > 1) ? (
            <nav aria-label={t('seasons.pagination.label')} className="d-flex align-items-center gap-2">
              <Button
                size="lg"
                variant="outline-primary"
                disabled={page <= 1}
                onClick={() => {
                  setPage(page - 1);
                }}
              >
                {t('seasons.pagination.previous')}
              </Button>
              <span className="flex-grow-1 text-center">{t('seasons.pagination.status', { page, pages })}</span>
              <Button
                size="lg"
                variant="outline-primary"
                disabled={page >= pages}
                onClick={() => {
                  setPage(page + 1);
                }}
              >
                {t('seasons.pagination.next')}
              </Button>
            </nav>
          ) : null}
        </>
      ) : null}
    </Container>
  );
}
