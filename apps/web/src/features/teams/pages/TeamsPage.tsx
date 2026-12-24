import '../../../core/ui/list-page.css';
import '../teams.css';

import type { TeamResponse } from '@baseball-tournaments/contracts/baseball';
import { DEFAULT_PAGE_LIMIT } from '@baseball-tournaments/contracts/core';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import Container from 'react-bootstrap/Container';
import Form from 'react-bootstrap/Form';

import { apiClient } from '../../../app/session';
import { useLoad } from '../../../core/http/use-load';
import type { TranslationKey } from '../../../core/i18n/types';
import { useTranslation } from '../../../core/i18n/use-translation';
import { useDocumentTitle } from '../../../core/routing/use-document-title';
import { ErrorAlert } from '../../../core/ui/ErrorAlert';
import { ActionButton } from '../../../core/ui/ActionButton';
import { LoadingStatus } from '../../../core/ui/LoadingStatus';
import { useLeague } from '../../leagues/league-context';
import { useCanManageLeague } from '../../leagues/use-can-manage-league';
import { teamManagersPath } from '../../team-managers/team-managers-paths';
import { TeamForm } from '../components/TeamForm';
import { TeamItem } from '../components/TeamItem';
import { createTeam, fetchTeamPage, updateTeam, type TeamFilter } from '../services/teams-api';
import {
  EMPTY_TEAM_FORM,
  toCreateTeamRequest,
  toUpdateTeamRequest,
  type TeamFormValues,
  teamFormValuesOf,
} from '../team-form';

/** What the page shows besides the list: nothing, the create form or the edit form of one team. */
type Editor = { readonly mode: 'none' } | { readonly mode: 'create' } | { readonly mode: 'edit'; team: TeamResponse };

type DoneKey = 'created' | 'updated' | 'deactivated' | 'reactivated';

/** The last completed change, announced above the list. */
interface Done {
  readonly key: DoneKey;
  readonly name: string;
}

const DONE_TEXTS: Readonly<Record<DoneKey, TranslationKey>> = {
  created: 'teams.done.created',
  updated: 'teams.done.updated',
  deactivated: 'teams.done.deactivated',
  reactivated: 'teams.done.reactivated',
};

const FILTERS: readonly TeamFilter[] = ['all', 'active', 'inactive'];

const FILTER_TEXTS: Readonly<Record<TeamFilter, TranslationKey>> = {
  all: 'teams.filter.all',
  active: 'teams.filter.active',
  inactive: 'teams.filter.inactive',
};

function isTeamFilter(value: string): value is TeamFilter {
  return FILTERS.some((filter) => filter === value);
}

const NO_EDITOR: Editor = { mode: 'none' };

/**
 * The league's teams (`/admin/leagues/:leagueId/teams`). Everybody in the league sees the list,
 * filtered by all / active / inactive and paged with "previous / next", each team with its colors.
 * An account that may write (board, super admin) also creates, edits, deactivates
 * and reactivates, and opens the managers of each team; teams are never deleted. After every change the current page is loaded again and
 * the change is announced.
 */
export function TeamsPage() {
  const { t } = useTranslation();
  const league = useLeague();
  const canWrite = useCanManageLeague();
  const title = t('leagues.sections.teams');
  useDocumentTitle(title, t('app.name'));

  const [filter, setFilter] = useState<TeamFilter>('all');
  const [page, setPage] = useState(1);
  const [editor, setEditor] = useState<Editor>(NO_EDITOR);
  const [done, setDone] = useState<Done | null>(null);
  const doneRef = useRef<HTMLDivElement>(null);
  const filterId = useId();

  const load = useCallback(
    (signal: AbortSignal) => fetchTeamPage(apiClient, league.id, { page, limit: DEFAULT_PAGE_LIMIT, filter }, signal),
    [league.id, page, filter],
  );
  const { state, retry } = useLoad(load);

  const pages = state.status === 'loaded' ? Math.max(1, Math.ceil(state.data.total / DEFAULT_PAGE_LIMIT)) : 1;
  useEffect(() => {
    if (done !== null) {
      doneRef.current?.focus();
    }
  }, [done]);

  /**
   * After a change: announce it, close the form and load the list again. When the change hid the
   * only item of a later page (by the filter), the previous page is loaded instead.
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

  async function handleCreate(values: TeamFormValues) {
    const created = await createTeam(apiClient, league.id, toCreateTeamRequest(values));
    finish('created', created.name);
  }

  async function handleUpdate(team: TeamResponse, values: TeamFormValues) {
    const body = toUpdateTeamRequest(team, values);
    if (body === undefined) {
      // Nothing changed: nothing to send.
      setEditor(NO_EDITOR);
      return;
    }
    const updated = await updateTeam(apiClient, league.id, team.id, body);
    finish('updated', updated.name);
  }

  function itemActions(team: TeamResponse) {
    return {
      managersPath: teamManagersPath(league.id, team.id),
      onEdit: () => {
        setDone(null);
        setEditor({ mode: 'edit', team });
      },
      onSetActive: async (active: boolean) => {
        const updated = await updateTeam(apiClient, league.id, team.id, { active });
        finish(active ? 'reactivated' : 'deactivated', updated.name, filter !== 'all');
      },
    };
  }

  return (
    <Container>
      <header className="list-page-header mb-4">
        <h1>{title}</h1>
        <p className="list-page-lead mb-0">{t('teams.description')}</p>
        {canWrite ? null : <p className="text-body-secondary mt-2 mb-0">{t('teams.readOnly')}</p>}
      </header>
      {/* Announces the last change; it receives the focus because the item or form that was used is gone. */}
      <div ref={doneRef} tabIndex={-1} role="status">
        {done === null || editor.mode !== 'none' ? null : (
          <div className="alert alert-success">{t(DONE_TEXTS[done.key], { name: done.name })}</div>
        )}
      </div>
      {editor.mode === 'create' && canWrite ? (
        <TeamForm
          mode="create"
          initialValues={EMPTY_TEAM_FORM}
          onSubmit={handleCreate}
          onCancel={() => {
            setEditor(NO_EDITOR);
          }}
        />
      ) : null}
      {editor.mode === 'edit' && canWrite ? (
        <TeamForm
          key={editor.team.id}
          mode="edit"
          initialValues={teamFormValuesOf(editor.team)}
          onSubmit={(values) => handleUpdate(editor.team, values)}
          onCancel={() => {
            setEditor(NO_EDITOR);
          }}
        />
      ) : null}
      {editor.mode === 'none' ? (
        <>
          {canWrite ? (
            <ActionButton
              icon="plus"
              className="w-100 mb-3"
              onClick={() => {
                setDone(null);
                setEditor({ mode: 'create' });
              }}
            >
              {t('teams.actions.create')}
            </ActionButton>
          ) : null}
          <Form.Group className="mb-3" controlId={filterId}>
            <Form.Label>{t('teams.filter.label')}</Form.Label>
            <Form.Select
              size="lg"
              value={filter}
              onChange={(event) => {
                if (isTeamFilter(event.target.value)) {
                  setFilter(event.target.value);
                  setPage(1);
                }
              }}
            >
              {FILTERS.map((option) => (
                <option key={option} value={option}>
                  {t(FILTER_TEXTS[option])}
                </option>
              ))}
            </Form.Select>
          </Form.Group>
          {state.status === 'loading' ? <LoadingStatus label={t('teams.loading')} /> : null}
          {state.status === 'failed' ? (
            <>
              <ErrorAlert error={state.error} />
              <ActionButton icon="play" onClick={retry}>
                {t('teams.retry')}
              </ActionButton>
            </>
          ) : null}
          {state.status === 'loaded' && state.data.items.length === 0 ? (
            <p className="list-empty">{t('teams.empty')}</p>
          ) : null}
          {state.status === 'loaded' && state.data.items.length > 0 ? (
            <ul className="list-group mb-3" aria-label={title}>
              {state.data.items.map((team) => (
                <TeamItem key={team.id} team={team} actions={canWrite ? itemActions(team) : undefined} />
              ))}
            </ul>
          ) : null}
          {/* Also on an empty later page (changed meanwhile by someone else), so there is a way back. */}
          {state.status === 'loaded' && (pages > 1 || page > 1) ? (
            <nav aria-label={t('teams.pagination.label')} className="d-flex align-items-center gap-2">
              <ActionButton
                icon="previous"
                disabled={page <= 1}
                onClick={() => {
                  setPage(page - 1);
                }}
              >
                {t('teams.pagination.previous')}
              </ActionButton>
              <span className="flex-grow-1 text-center">{t('teams.pagination.status', { page, pages })}</span>
              <ActionButton
                icon="next"
                disabled={page >= pages}
                onClick={() => {
                  setPage(page + 1);
                }}
              >
                {t('teams.pagination.next')}
              </ActionButton>
            </nav>
          ) : null}
        </>
      ) : null}
    </Container>
  );
}
