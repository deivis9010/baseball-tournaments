import '../../../core/ui/list-page.css';

import { LEAGUE_ROLES } from '@baseball-tournaments/contracts/baseball';
import {
  ERROR_CODES,
  type MembershipResponse,
  type MembershipWithAccountResponse,
} from '@baseball-tournaments/contracts/core';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import Container from 'react-bootstrap/Container';
import { Link } from 'react-router';

import { leagueRoleLabel } from '../../../app/role-labels';
import { apiClient } from '../../../app/session';
import { ApiError } from '../../../core/http/api-error';
import { useLoad } from '../../../core/http/use-load';
import type { TranslationKey } from '../../../core/i18n/types';
import { useTranslation } from '../../../core/i18n/use-translation';
import { useDocumentTitle } from '../../../core/routing/use-document-title';
import { ActionButton } from '../../../core/ui/ActionButton';
import { ErrorAlert } from '../../../core/ui/ErrorAlert';
import { LoadingStatus } from '../../../core/ui/LoadingStatus';
import { fetchUsersPage } from '../../../core/users/services/users-api';
import { useLeague } from '../../leagues/league-context';
import { leaguePath } from '../../leagues/league-paths';
import {
  ACCOUNT_SEARCH_LIMIT,
  type AccountSearchResult,
  accountName,
  AssignRoleForm,
  type RoleAssignment,
} from '../components/AssignRoleForm';
import { LeagueRoleItem } from '../components/LeagueRoleItem';
import { ADMIN_LEAGUE_ROLES, type AdminLeagueRole } from '../league-roles';
import { addLeagueRole, fetchAllLeagueMembers } from '../services/league-roles-api';

const GROUP_TEXTS: Readonly<Record<AdminLeagueRole, { heading: TranslationKey; empty: TranslationKey }>> = {
  [LEAGUE_ROLES.BOARD]: { heading: 'leagueRoles.groups.board', empty: 'leagueRoles.empty.board' },
  [LEAGUE_ROLES.SCORER]: { heading: 'leagueRoles.groups.scorer', empty: 'leagueRoles.empty.scorer' },
};

/** The last role given here, announced above the list. */
interface Done {
  readonly name: string;
  readonly role: AdminLeagueRole;
}

function hasCode(error: unknown, code: string): boolean {
  return error instanceof ApiError && error.code === code;
}

/** The first accounts whose email starts with `email`, for the assignment form. */
function searchAccounts(email: string, signal: AbortSignal): Promise<AccountSearchResult> {
  return fetchUsersPage(apiClient, { page: 1, limit: ACCOUNT_SEARCH_LIMIT, email }, signal);
}

/**
 * The membership just created with the account the form chose, for the list when reading it again
 * failed. The account was active: the API refuses a deactivated one.
 */
function withChosenAccount(created: MembershipResponse, { account }: RoleAssignment): MembershipWithAccountResponse {
  return {
    ...created,
    account: {
      email: account.email,
      ...(account.displayName === undefined ? {} : { displayName: account.displayName }),
      active: true,
    },
  };
}

/**
 * The board and the scorers of one league (`/admin/leagues/:leagueId/roles`), each group with its own
 * heading and empty state. Super admin only: the route sits under `RequireSuperAdmin` and the API checks
 * it again, because the list carries the emails of the accounts. Managers are not listed; the page
 * links to the teams, where they are assigned.
 *
 * "Assign role" opens a form to give an existing account the board or scorer role. After a success the
 * list is read again (one source of truth) and the change is announced in a status that receives the
 * focus; the person sees the role on their next sign in, because the web reads the roles once per
 * session. A duplicate reads the list again too (it was stale). Closing the form returns the focus to
 * the button that opened it. The form sends one request at a time and cannot be closed meanwhile.
 */
export function LeagueRolesPage() {
  const { t } = useTranslation();
  const league = useLeague();
  const title = t('leagueRoles.title');
  useDocumentTitle(title, t('app.name'));

  const load = useCallback((signal: AbortSignal) => fetchAllLeagueMembers(apiClient, league.id, signal), [league.id]);
  const { state, retry } = useLoad(load);

  return (
    <Container>
      <Link to={leaguePath(league.id)} className="d-inline-block mb-2 py-2">
        {t('leagueRoles.back')}
      </Link>
      <header className="list-page-header mb-4">
        <h1 className="text-break">{title}</h1>
        <p className="list-page-lead mb-0">{t('leagueRoles.description')}</p>
      </header>
      <p>
        {t('leagueRoles.managers')}{' '}
        <Link to={leaguePath(league.id, 'teams')} className="d-inline-block py-2">
          {t('leagueRoles.managersLink')}
        </Link>
      </p>
      {state.status === 'loading' ? <LoadingStatus label={t('leagueRoles.loading')} /> : null}
      {state.status === 'failed' ? (
        <>
          <ErrorAlert error={state.error} />
          <ActionButton icon="play" onClick={retry}>
            {t('leagueRoles.retry')}
          </ActionButton>
        </>
      ) : null}
      {state.status === 'loaded' ? <LeagueRolesView initial={state.data} /> : null}
    </Container>
  );
}

/** The groups of the loaded league, the assignment form and the announcement of the last change. */
function LeagueRolesView({ initial }: { initial: readonly MembershipWithAccountResponse[] }) {
  const { t } = useTranslation();
  const league = useLeague();
  const [members, setMembers] = useState(initial);
  const [assigning, setAssigning] = useState(false);
  const [done, setDone] = useState<Done | null>(null);
  const doneRef = useRef<HTMLDivElement>(null);
  const assignRef = useRef<HTMLButtonElement>(null);
  /** Set when the form is cancelled: the "Assign role" button gets the focus back once it is shown. */
  const returnFocusRef = useRef(false);

  useEffect(() => {
    if (done !== null) {
      doneRef.current?.focus();
    }
  }, [done]);

  useEffect(() => {
    if (!assigning && returnFocusRef.current) {
      returnFocusRef.current = false;
      assignRef.current?.focus();
    }
  }, [assigning]);

  /** Reads the members again; false when it failed (the current list stays). */
  async function reload(): Promise<boolean> {
    try {
      setMembers(await fetchAllLeagueMembers(apiClient, league.id));
      return true;
    } catch {
      return false;
    }
  }

  async function handleAssign(assignment: RoleAssignment) {
    let created: MembershipResponse;
    try {
      created = await addLeagueRole(apiClient, league.id, { userId: assignment.account.id, role: assignment.role });
    } catch (error: unknown) {
      // Already has the role: the list was stale, so it shows the account after the message.
      if (hasCode(error, ERROR_CODES.MEMBERSHIP_EXISTS)) {
        await reload();
      }
      throw error;
    }
    if (!(await reload())) {
      // Best effort: the role was given, so the list shows it with the account the form chose.
      setMembers((current) =>
        current.some(({ id }) => id === created.id) ? current : [...current, withChosenAccount(created, assignment)],
      );
    }
    setAssigning(false);
    setDone({ name: accountName(assignment.account), role: assignment.role });
  }

  const doneRoleKey = done === null ? undefined : leagueRoleLabel(done.role);

  return (
    <>
      {/* Announces the last change; it receives the focus because the form that was used is gone. */}
      <div ref={doneRef} tabIndex={-1} role="status">
        {done === null || assigning ? null : (
          <div className="alert alert-success">
            {t('leagueRoles.done.assigned', {
              name: done.name,
              role: doneRoleKey === undefined ? done.role : t(doneRoleKey),
            })}
          </div>
        )}
      </div>
      {assigning ? (
        <AssignRoleForm
          onSearch={searchAccounts}
          onSubmit={handleAssign}
          onCancel={() => {
            returnFocusRef.current = true;
            setAssigning(false);
          }}
        />
      ) : (
        <ActionButton
          ref={assignRef}
          icon="plus"
          className="w-100 mb-4"
          onClick={() => {
            setDone(null);
            setAssigning(true);
          }}
        >
          {t('leagueRoles.assign')}
        </ActionButton>
      )}
      {ADMIN_LEAGUE_ROLES.map((role) => (
        <RoleGroup key={role} role={role} members={members.filter((member) => member.role === role)} />
      ))}
    </>
  );
}

interface RoleGroupProps {
  role: AdminLeagueRole;
  members: readonly MembershipWithAccountResponse[];
}

/** One role of the league: its heading and its members, or a sentence when it has none. */
function RoleGroup({ role, members }: RoleGroupProps) {
  const { t } = useTranslation();
  const headingId = useId();
  const texts = GROUP_TEXTS[role];

  return (
    <section aria-labelledby={headingId} className="mb-4">
      <h2 id={headingId} className="h3">
        {t(texts.heading)}
      </h2>
      {members.length === 0 ? (
        <p className="list-empty">{t(texts.empty)}</p>
      ) : (
        <ul className="list-group" aria-labelledby={headingId}>
          {members.map((member) => (
            <LeagueRoleItem key={member.id} member={member} />
          ))}
        </ul>
      )}
    </section>
  );
}
