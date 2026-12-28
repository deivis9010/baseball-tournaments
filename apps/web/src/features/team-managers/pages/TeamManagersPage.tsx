import '../../../core/ui/list-page.css';

import type { TeamManagerResponse, TeamResponse } from '@baseball-tournaments/contracts/baseball';
import { ERROR_CODES } from '@baseball-tournaments/contracts/core';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import Container from 'react-bootstrap/Container';
import { Link, useParams } from 'react-router';

import { apiClient } from '../../../app/session';
import { ApiError } from '../../../core/http/api-error';
import { useLoad } from '../../../core/http/use-load';
import type { TranslationKey } from '../../../core/i18n/types';
import { useTranslation } from '../../../core/i18n/use-translation';
import { useDocumentTitle } from '../../../core/routing/use-document-title';
import { ActionButton } from '../../../core/ui/ActionButton';
import { ErrorAlert } from '../../../core/ui/ErrorAlert';
import { LoadingStatus } from '../../../core/ui/LoadingStatus';
import { Notice } from '../../../core/ui/Notice';
import { useLeague } from '../../leagues/league-context';
import { leaguePath } from '../../leagues/league-paths';
import { fetchTeam } from '../../teams/services/teams-api';
import { AssignManagerForm } from '../components/AssignManagerForm';
import { managerName, TeamManagerItem } from '../components/TeamManagerItem';
import {
  assignTeamManager,
  fetchAllTeamManagers,
  findTeamManagerCandidate,
  removeTeamManager,
} from '../services/team-managers-api';
import { TEAM_ID_PARAM } from '../team-managers-paths';

/** What the page loads: the team and its managers. */
interface TeamManagers {
  readonly team: TeamResponse;
  readonly managers: readonly TeamManagerResponse[];
}

type DoneKey = 'assigned' | 'removed' | 'alreadyRemoved';

/** The last completed change, announced above the list. */
interface Done {
  readonly key: DoneKey;
  readonly name: string;
}

const DONE_TEXTS: Readonly<Record<DoneKey, TranslationKey>> = {
  assigned: 'teamManagers.done.assigned',
  removed: 'teamManagers.done.removed',
  alreadyRemoved: 'teamManagers.done.alreadyRemoved',
};

function hasCode(error: unknown, code: string): boolean {
  return error instanceof ApiError && error.code === code;
}

/**
 * The managers of one team (`/admin/leagues/:leagueId/teams/:teamId/managers`), board only (the route
 * sits under `RequireLeagueManager`; the API checks it again). The board assigns an existing account by
 * its email and removes a manager after confirming. Each change updates the list in place and is
 * announced; when the list was stale (a manager removed or added elsewhere) it is read again.
 */
export function TeamManagersPage() {
  const { t } = useTranslation();
  const league = useLeague();
  const teamId = useParams()[TEAM_ID_PARAM] ?? '';

  const load = useCallback(
    async (signal: AbortSignal): Promise<TeamManagers> => {
      const [team, managers] = await Promise.all([
        fetchTeam(apiClient, league.id, teamId, signal),
        fetchAllTeamManagers(apiClient, league.id, teamId, signal),
      ]);
      return { team, managers };
    },
    [league.id, teamId],
  );
  const { state, retry } = useLoad(load);

  return (
    <Container>
      {state.status === 'loaded' ? (
        <TeamManagersView initial={state.data} />
      ) : (
        <>
          <PageHeader title={t('teamManagers.titleLoading')} />
          {state.status === 'loading' ? <LoadingStatus label={t('teamManagers.loading')} /> : null}
          {state.status === 'failed' ? (
            <>
              <ErrorAlert error={state.error} />
              <ActionButton icon="play" onClick={retry}>
                {t('teamManagers.retry')}
              </ActionButton>
            </>
          ) : null}
        </>
      )}
    </Container>
  );
}

interface PageHeaderProps {
  title: string;
  /** Id of a notice that describes the heading. */
  describedBy?: string;
  children?: ReactNode;
}

/** The link back to the teams, the heading band and the document title. */
function PageHeader({ title, describedBy, children }: PageHeaderProps) {
  const { t } = useTranslation();
  const league = useLeague();
  useDocumentTitle(title, t('app.name'));
  return (
    <>
      <Link to={leaguePath(league.id, 'teams')} className="d-inline-block mb-2 py-2">
        {t('teamManagers.back')}
      </Link>
      <header className="list-page-header mb-4">
        <h1 className="text-break" aria-describedby={describedBy}>
          {title}
        </h1>
        {children}
      </header>
    </>
  );
}

function TeamManagersView({ initial }: { initial: TeamManagers }) {
  const { t } = useTranslation();
  const league = useLeague();
  const { team } = initial;
  const [managers, setManagers] = useState(initial.managers);
  const [assigning, setAssigning] = useState(false);
  const [done, setDone] = useState<Done | null>(null);
  const doneRef = useRef<HTMLDivElement>(null);
  const noticeId = useId();
  const title = t('teamManagers.title', { name: team.name });

  useEffect(() => {
    if (done !== null) {
      doneRef.current?.focus();
    }
  }, [done]);

  /** Reads the managers again; a failure keeps the current list (the error that led here is shown). */
  async function reload() {
    try {
      setManagers(await fetchAllTeamManagers(apiClient, league.id, team.id));
    } catch {
      // Best effort: the message of the change is what the user needs to read.
    }
  }

  /** Checks an email for "Buscar": the account it names, or a rejection the form shows. Assigns nothing. */
  function handleLookup(email: string) {
    return findTeamManagerCandidate(apiClient, league.id, team.id, email);
  }

  async function handleAssign(email: string) {
    let created: TeamManagerResponse;
    try {
      created = await assignTeamManager(apiClient, league.id, team.id, { email });
    } catch (error: unknown) {
      // Already a manager: the list was stale, so it shows the account after the message.
      if (hasCode(error, ERROR_CODES.MEMBERSHIP_EXISTS)) {
        await reload();
      }
      throw error;
    }
    setManagers((current) => [...current, created]);
    setAssigning(false);
    setDone({ key: 'assigned', name: managerName(created) });
  }

  async function handleRemove(manager: TeamManagerResponse) {
    try {
      await removeTeamManager(apiClient, league.id, team.id, manager.id);
    } catch (error: unknown) {
      if (!hasCode(error, ERROR_CODES.MEMBERSHIP_NOT_FOUND)) {
        throw error;
      }
      // Removed elsewhere meanwhile: read the list again and say so.
      await reload();
      setDone({ key: 'alreadyRemoved', name: managerName(manager) });
      return;
    }
    setManagers((current) => current.filter(({ id }) => id !== manager.id));
    setDone({ key: 'removed', name: managerName(manager) });
  }

  return (
    <>
      <PageHeader title={title} describedBy={team.active ? undefined : noticeId}>
        <p className="list-page-lead mb-0">{t('teamManagers.description')}</p>
      </PageHeader>
      {team.active ? null : (
        <Notice id={noticeId} variant="warning">
          {t('teamManagers.inactiveTeam')}
        </Notice>
      )}
      {/* Announces the last change; it receives the focus because the form or item that was used is gone. */}
      <div ref={doneRef} tabIndex={-1} role="status">
        {done === null || assigning ? null : (
          <div className="alert alert-success">{t(DONE_TEXTS[done.key], { name: done.name })}</div>
        )}
      </div>
      {team.active && assigning ? (
        <AssignManagerForm
          onLookup={handleLookup}
          onSubmit={handleAssign}
          onCancel={() => {
            setAssigning(false);
          }}
        />
      ) : null}
      {team.active && !assigning ? (
        <ActionButton
          icon="plus"
          className="w-100 mb-3"
          onClick={() => {
            setDone(null);
            setAssigning(true);
          }}
        >
          {t('teamManagers.assign')}
        </ActionButton>
      ) : null}
      {managers.length === 0 ? (
        <p className="list-empty">{team.active ? t('teamManagers.emptyActive') : t('teamManagers.empty')}</p>
      ) : (
        <ul className="list-group mb-3" aria-label={title}>
          {managers.map((manager) => (
            <TeamManagerItem
              key={manager.id}
              manager={manager}
              teamName={team.name}
              onRemove={() => handleRemove(manager)}
            />
          ))}
        </ul>
      )}
    </>
  );
}
