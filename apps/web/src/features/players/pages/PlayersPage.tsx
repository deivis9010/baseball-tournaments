import '../../../core/ui/list-page.css';

import { DEFAULT_PAGE_LIMIT } from '@baseball-tournaments/contracts/core';
import { useCallback, useEffect, useRef, useState } from 'react';
import Container from 'react-bootstrap/Container';

import { apiClient } from '../../../app/session';
import { useLoad } from '../../../core/http/use-load';
import { useTranslation } from '../../../core/i18n/use-translation';
import { useDocumentTitle } from '../../../core/routing/use-document-title';
import { ActionButton, ActionLink } from '../../../core/ui/ActionButton';
import { ErrorAlert } from '../../../core/ui/ErrorAlert';
import { ListPagination } from '../../../core/ui/ListPagination';
import { LoadingStatus } from '../../../core/ui/LoadingStatus';
import { useLeague } from '../../leagues/league-context';
import { useCanManageLeague } from '../../leagues/use-can-manage-league';
import { PlayerForm } from '../components/PlayerForm';
import { PlayerItem } from '../components/PlayerItem';
import { PlayerSearch } from '../components/PlayerSearch';
import { EMPTY_PLAYER_FORM, type PlayerFormValues, toCreatePlayerRequest } from '../player-form';
import { curpSearchPath, playerFullName, playerPath } from '../player-labels';
import { createPlayer, fetchPlayerPage } from '../services/players-api';

/**
 * The league's players (`/admin/leagues/:leagueId/players`). Everybody in the league sees the list,
 * searched by name and paged with "previous / next"; each player links to their own screen, where they
 * are edited. An account that may write (board, super admin) also adds players and opens the search by
 * CURP. `useLoad` drops the
 * answer of an older search, so a slow one never replaces a newer one.
 */
export function PlayersPage() {
  const { t } = useTranslation();
  const league = useLeague();
  const canWrite = useCanManageLeague();
  const title = t('leagues.sections.players');
  useDocumentTitle(title, t('app.name'));

  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  /** Pages of the last list shown, so the pagination stays in place while the next page loads. */
  const [knownPages, setKnownPages] = useState(1);
  const [creating, setCreating] = useState(false);
  /** Name of the last player added, announced above the list. */
  const [added, setAdded] = useState<string | null>(null);
  const addedRef = useRef<HTMLDivElement>(null);

  const load = useCallback(
    (signal: AbortSignal) => fetchPlayerPage(apiClient, league.id, { page, limit: DEFAULT_PAGE_LIMIT, search }, signal),
    [league.id, page, search],
  );
  const { state, retry } = useLoad(load);

  useEffect(() => {
    if (added !== null) {
      addedRef.current?.focus();
    }
  }, [added]);

  const pages = state.status === 'loaded' ? Math.max(1, Math.ceil(state.data.total / DEFAULT_PAGE_LIMIT)) : knownPages;
  const isEmpty = state.status === 'loaded' && state.data.total === 0;

  async function handleCreate(values: PlayerFormValues) {
    const created = await createPlayer(apiClient, league.id, toCreatePlayerRequest(values));
    setCreating(false);
    setAdded(playerFullName(created));
    retry();
  }

  return (
    <Container>
      <header className="list-page-header mb-4">
        <h1>{title}</h1>
        <p className="list-page-lead mb-0">{t('players.description')}</p>
        {canWrite ? null : <p className="text-body-secondary mt-2 mb-0">{t('players.readOnly')}</p>}
      </header>
      {/* Announces the player just added; it receives the focus because the form that was used is gone. */}
      <div ref={addedRef} tabIndex={-1} role="status">
        {added === null ? null : (
          <div className="alert alert-success">{t('players.done.created', { name: added })}</div>
        )}
      </div>
      {creating && canWrite ? (
        <PlayerForm
          mode="create"
          initialValues={EMPTY_PLAYER_FORM}
          onSubmit={handleCreate}
          onCancel={() => {
            setCreating(false);
          }}
        />
      ) : (
        <>
          {canWrite ? (
            <ActionButton
              icon="plus"
              className="w-100 mb-3"
              onClick={() => {
                setAdded(null);
                setCreating(true);
              }}
            >
              {t('players.actions.create')}
            </ActionButton>
          ) : null}
          {canWrite ? (
            <ActionLink to={curpSearchPath(league.id)} icon="search" className="w-100 mb-3">
              {t('players.actions.searchByCurp')}
            </ActionLink>
          ) : null}
          <PlayerSearch
            applied={search}
            onSearch={(next) => {
              setSearch(next);
              setPage(1);
              setKnownPages(1);
            }}
          />
          {state.status === 'loading' ? <LoadingStatus label={t('players.loading')} /> : null}
          {state.status === 'failed' ? (
            <>
              <ErrorAlert error={state.error} />
              <ActionButton icon="refresh" onClick={retry}>
                {t('players.retry')}
              </ActionButton>
            </>
          ) : null}
          {/* Always there, so screen readers announce the outcome of each search. */}
          <div role="status">
            {state.status === 'loaded' && search !== '' ? (
              <p className={isEmpty ? 'list-empty text-break' : 'text-break'}>
                {isEmpty
                  ? t('players.search.noResults', { query: search })
                  : t('players.search.results', { query: search, total: state.data.total })}
              </p>
            ) : null}
          </div>
          {isEmpty && search === '' ? (
            <p className="list-empty">{canWrite ? t('players.emptyCreate') : t('players.empty')}</p>
          ) : null}
          {state.status === 'loaded' && state.data.items.length > 0 ? (
            <ul className="list-group mb-3" aria-label={title}>
              {state.data.items.map((player) => (
                <PlayerItem key={player.id} player={player} to={playerPath(league.id, player.id)} />
              ))}
            </ul>
          ) : null}
          <ListPagination
            page={page}
            pages={pages}
            busy={state.status === 'loading'}
            onPageChange={(next) => {
              setKnownPages(pages);
              setPage(next);
            }}
            label={t('players.pagination.label')}
            status={t('players.pagination.status', { page, pages })}
            previousLabel={t('players.pagination.previous')}
            nextLabel={t('players.pagination.next')}
          />
        </>
      )}
    </Container>
  );
}
