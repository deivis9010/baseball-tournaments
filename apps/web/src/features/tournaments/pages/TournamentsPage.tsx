import '../../../core/ui/list-page.css';

import type {
  CategoryResponse,
  SeasonResponse,
  TournamentResponse,
  TournamentStatus,
} from '@baseball-tournaments/contracts/baseball';
import { DEFAULT_PAGE_LIMIT } from '@baseball-tournaments/contracts/core';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import Container from 'react-bootstrap/Container';
import Form from 'react-bootstrap/Form';

import { apiClient } from '../../../app/session';
import { fetchAllPages } from '../../../core/http/fetch-all-pages';
import { useLoad } from '../../../core/http/use-load';
import type { TranslationKey } from '../../../core/i18n/types';
import { useTranslation } from '../../../core/i18n/use-translation';
import { useDocumentTitle } from '../../../core/routing/use-document-title';
import { ErrorAlert } from '../../../core/ui/ErrorAlert';
import { ActionButton, ActionLink } from '../../../core/ui/ActionButton';
import { LoadingStatus } from '../../../core/ui/LoadingStatus';
import { Notice } from '../../../core/ui/Notice';
import { fetchCategoryPage } from '../../categories/services/categories-api';
import { useLeague } from '../../leagues/league-context';
import { leaguePath } from '../../leagues/league-paths';
import { useCanManageLeague } from '../../leagues/use-can-manage-league';
import { seasonLabel } from '../../seasons/season-labels';
import { fetchAllSeasons } from '../../seasons/services/seasons-api';
import { TournamentForm } from '../components/TournamentForm';
import { TournamentItem } from '../components/TournamentItem';
import {
  newTournamentFormValues,
  type TournamentFormValues,
  toCreateTournamentRequest,
  toUpdateTournamentRequest,
  tournamentFormValuesOf,
} from '../tournament-form';
import {
  defaultSeasonId,
  openSeasons,
  tournamentGamesPath,
  tournamentSettingsPath,
  tournamentTeamsPath,
} from '../tournament-labels';
import {
  changeTournamentStatus,
  createTournament,
  deleteTournament,
  fetchTournamentPage,
  updateTournament,
} from '../services/tournaments-api';

/** The seasons and categories the screen needs whole: for the season filter, the form and the names. */
interface Catalogs {
  readonly seasons: readonly SeasonResponse[];
  readonly categories: readonly CategoryResponse[];
}

/**
 * The league's tournaments (`/admin/leagues/:leagueId/tournaments`). It first loads the seasons and
 * the categories, then shows the tournaments of one season at a time (see `TournamentList`).
 */
export function TournamentsPage() {
  const { t } = useTranslation();
  const league = useLeague();
  const title = t('leagues.sections.tournaments');
  useDocumentTitle(title, t('app.name'));

  const load = useCallback(
    async (signal: AbortSignal): Promise<Catalogs> => {
      const [seasons, categories] = await Promise.all([
        fetchAllSeasons(apiClient, league.id, signal),
        fetchAllPages((page, limit) => fetchCategoryPage(apiClient, league.id, { page, limit, filter: 'all' }, signal)),
      ]);
      return { seasons, categories };
    },
    [league.id],
  );
  const { state, retry } = useLoad(load);

  return (
    <Container>
      <header className="list-page-header mb-4">
        <h1>{title}</h1>
        <p className="list-page-lead mb-0">{t('tournaments.description')}</p>
      </header>
      {state.status === 'loading' ? <LoadingStatus label={t('tournaments.loadingCatalogs')} /> : null}
      {state.status === 'failed' ? (
        <>
          <ErrorAlert error={state.error} />
          <ActionButton icon="play" onClick={retry}>
            {t('tournaments.retry')}
          </ActionButton>
        </>
      ) : null}
      {state.status === 'loaded' && state.data.seasons.length === 0 ? (
        <>
          <Notice variant="warning">{t('tournaments.noSeasons')}</Notice>
          <ActionLink to={leaguePath(league.id, 'seasons')} icon="seasons">
            {t('tournaments.goToSeasons')}
          </ActionLink>
        </>
      ) : null}
      {state.status === 'loaded' && state.data.seasons.length > 0 ? (
        <TournamentList seasons={state.data.seasons} categories={state.data.categories} title={title} />
      ) : null}
    </Container>
  );
}

/** What the list shows besides the items: nothing, the create form or the edit form of one tournament. */
type Editor =
  { readonly mode: 'none' } | { readonly mode: 'create' } | { readonly mode: 'edit'; tournament: TournamentResponse };

type DoneKey = 'created' | 'updated' | 'activated' | 'finished' | 'cancelled' | 'deleted';

/** The last completed change, announced above the list. */
interface Done {
  readonly key: DoneKey;
  readonly name: string;
}

const DONE_TEXTS: Readonly<Record<DoneKey, TranslationKey>> = {
  created: 'tournaments.done.created',
  updated: 'tournaments.done.updated',
  activated: 'tournaments.done.activated',
  finished: 'tournaments.done.finished',
  cancelled: 'tournaments.done.cancelled',
  deleted: 'tournaments.done.deleted',
};

const STATUS_DONE: Readonly<Record<TournamentStatus, DoneKey>> = {
  draft: 'updated',
  active: 'activated',
  finished: 'finished',
  cancelled: 'cancelled',
};

const NO_EDITOR: Editor = { mode: 'none' };

interface TournamentListProps extends Catalogs {
  /** Accessible name of the list (the page title). */
  title: string;
}

/**
 * The tournaments of the chosen season, newest start first and paged with "previous / next". The
 * season select starts on `defaultSeasonId` (the active season, else a planned one, else the newest).
 * Everybody in the league sees them; an account that may write also creates them (only in an open
 * season and with an active category), edits them, moves their status along the allowed transitions
 * and deletes drafts. After every change the current page is loaded again and the change is announced.
 */
function TournamentList({ seasons, categories, title }: TournamentListProps) {
  const { t } = useTranslation();
  const league = useLeague();
  const canWrite = useCanManageLeague();

  const [seasonId, setSeasonId] = useState(() => defaultSeasonId(seasons) ?? '');
  const [page, setPage] = useState(1);
  const [editor, setEditor] = useState<Editor>(NO_EDITOR);
  const [done, setDone] = useState<Done | null>(null);
  const doneRef = useRef<HTMLDivElement>(null);
  const seasonFilterId = useId();

  const creatableSeasons = openSeasons(seasons);
  const hasActiveCategory = categories.some(({ active }) => active);
  const canCreate = creatableSeasons.length > 0 && hasActiveCategory;
  const categoryNames = new Map(categories.map(({ id, name }) => [id, name]));

  const load = useCallback(
    (signal: AbortSignal) =>
      fetchTournamentPage(apiClient, league.id, { page, limit: DEFAULT_PAGE_LIMIT, seasonId }, signal),
    [league.id, page, seasonId],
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

  async function handleCreate(values: TournamentFormValues) {
    const created = await createTournament(apiClient, league.id, toCreateTournamentRequest(values));
    if (created.seasonId === seasonId) {
      finish('created', created.name);
    } else {
      // Show the season the tournament went into, from its first page.
      setEditor(NO_EDITOR);
      setDone({ key: 'created', name: created.name });
      setSeasonId(created.seasonId);
      setPage(1);
    }
  }

  async function handleUpdate(tournament: TournamentResponse, values: TournamentFormValues) {
    const body = toUpdateTournamentRequest(tournament, values);
    if (body === undefined) {
      // Nothing changed: nothing to send.
      setEditor(NO_EDITOR);
      return;
    }
    const updated = await updateTournament(apiClient, league.id, tournament.id, body);
    finish('updated', updated.name);
  }

  function itemActions(tournament: TournamentResponse) {
    return {
      onEdit: () => {
        setDone(null);
        setEditor({ mode: 'edit', tournament });
      },
      onChangeStatus: async (status: TournamentStatus) => {
        const updated = await changeTournamentStatus(apiClient, league.id, tournament.id, status);
        finish(STATUS_DONE[status], updated.name);
      },
      onDelete: async () => {
        await deleteTournament(apiClient, league.id, tournament.id);
        finish('deleted', tournament.name, true);
      },
    };
  }

  /** The season a new tournament starts in: the one on screen when it is open, else the newest open one. */
  function createSeasonId(): string {
    return creatableSeasons.find(({ id }) => id === seasonId)?.id ?? creatableSeasons[0]?.id ?? '';
  }

  return (
    <>
      {canWrite ? null : <p className="text-body-secondary">{t('tournaments.readOnly')}</p>}
      {/* Announces the last change; it receives the focus because the item or form that was used is gone. */}
      <div ref={doneRef} tabIndex={-1} role="status">
        {done === null || editor.mode !== 'none' ? null : (
          <div className="alert alert-success">{t(DONE_TEXTS[done.key], { name: done.name })}</div>
        )}
      </div>
      {editor.mode === 'create' && canWrite ? (
        <TournamentForm
          mode="create"
          initialValues={newTournamentFormValues(createSeasonId())}
          seasons={creatableSeasons}
          categories={categories}
          onSubmit={handleCreate}
          onCancel={() => {
            setEditor(NO_EDITOR);
          }}
        />
      ) : null}
      {editor.mode === 'edit' && canWrite ? (
        <TournamentForm
          key={editor.tournament.id}
          mode="edit"
          initialValues={tournamentFormValuesOf(editor.tournament)}
          seasons={seasons}
          categories={categories}
          onSubmit={(values) => handleUpdate(editor.tournament, values)}
          onCancel={() => {
            setEditor(NO_EDITOR);
          }}
        />
      ) : null}
      {editor.mode === 'none' ? (
        <>
          {canWrite && canCreate ? (
            <ActionButton
              icon="plus"
              className="w-100 mb-3"
              onClick={() => {
                setDone(null);
                setEditor({ mode: 'create' });
              }}
            >
              {t('tournaments.actions.create')}
            </ActionButton>
          ) : null}
          {canWrite && creatableSeasons.length === 0 ? (
            <Notice variant="warning">{t('tournaments.noOpenSeason')}</Notice>
          ) : null}
          {canWrite && !hasActiveCategory ? (
            <Notice variant="warning">{t('tournaments.noActiveCategory')}</Notice>
          ) : null}
          <Form.Group className="mb-3" controlId={seasonFilterId}>
            <Form.Label>{t('tournaments.seasonFilter')}</Form.Label>
            <Form.Select
              size="lg"
              value={seasonId}
              onChange={(event) => {
                setSeasonId(event.target.value);
                setPage(1);
                setDone(null);
              }}
            >
              {seasons.map((season) => (
                <option key={season.id} value={season.id}>
                  {seasonLabel(season, t)}
                </option>
              ))}
            </Form.Select>
          </Form.Group>
          {state.status === 'loading' ? <LoadingStatus label={t('tournaments.loading')} /> : null}
          {state.status === 'failed' ? (
            <>
              <ErrorAlert error={state.error} />
              <ActionButton icon="play" onClick={retry}>
                {t('tournaments.retry')}
              </ActionButton>
            </>
          ) : null}
          {state.status === 'loaded' && state.data.items.length === 0 ? (
            <p className="list-empty">{t('tournaments.empty')}</p>
          ) : null}
          {state.status === 'loaded' && state.data.items.length > 0 ? (
            <ul className="list-group mb-3" aria-label={title}>
              {state.data.items.map((tournament) => (
                <TournamentItem
                  key={tournament.id}
                  tournament={tournament}
                  categoryName={categoryNames.get(tournament.categoryId)}
                  settingsPath={tournamentSettingsPath(league.id, tournament.id)}
                  teamsPath={tournamentTeamsPath(league.id, tournament.id)}
                  gamesPath={tournamentGamesPath(league.id, tournament.id)}
                  actions={canWrite ? itemActions(tournament) : undefined}
                />
              ))}
            </ul>
          ) : null}
          {/* Also on an empty later page (changed meanwhile by someone else), so there is a way back. */}
          {state.status === 'loaded' && (pages > 1 || page > 1) ? (
            <nav aria-label={t('tournaments.pagination.label')} className="d-flex align-items-center gap-2">
              <ActionButton
                icon="previous"
                disabled={page <= 1}
                onClick={() => {
                  setPage(page - 1);
                }}
              >
                {t('tournaments.pagination.previous')}
              </ActionButton>
              <span className="flex-grow-1 text-center">{t('tournaments.pagination.status', { page, pages })}</span>
              <ActionButton
                icon="next"
                disabled={page >= pages}
                onClick={() => {
                  setPage(page + 1);
                }}
              >
                {t('tournaments.pagination.next')}
              </ActionButton>
            </nav>
          ) : null}
        </>
      ) : null}
    </>
  );
}
