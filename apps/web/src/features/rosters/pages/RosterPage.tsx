import '../../../core/ui/list-page.css';

import {
  type ChangeRosterEntryStatusRequest,
  type ProposedRosterEntryResponse,
  ROSTER_ENTRY_STATUSES,
  ROSTER_STATUS_CHANGES,
  type ProposeRosterEntryRequest,
  type RosterEntryResponse,
  type SetPlayerIdentityRequest,
  type TeamEntryResponse,
  TOURNAMENT_STATUSES,
  type TournamentResponse,
} from '@baseball-tournaments/contracts/baseball';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import Container from 'react-bootstrap/Container';
import { Link, useParams } from 'react-router';

import { apiClient } from '../../../app/session';
import { useLoad } from '../../../core/http/use-load';
import type { TranslationKey } from '../../../core/i18n/types';
import { useTranslation } from '../../../core/i18n/use-translation';
import { useDocumentTitle } from '../../../core/routing/use-document-title';
import { useSession } from '../../../core/session/use-session';
import { ActionButton } from '../../../core/ui/ActionButton';
import { ErrorAlert } from '../../../core/ui/ErrorAlert';
import { LoadingStatus } from '../../../core/ui/LoadingStatus';
import { Notice } from '../../../core/ui/Notice';
import { useLeague } from '../../leagues/league-context';
import { CurpForm } from '../../players/components/CurpForm';
import { savePlayerIdentity } from '../../players/services/player-identity-api';
import { fetchPlayerPage } from '../../players/services/players-api';
import { fetchTeamEntry } from '../../team-entries/services/team-entries-api';
import { fetchTournament } from '../../tournaments/services/tournaments-api';
import { TOURNAMENT_ID_PARAM, tournamentTeamsPath } from '../../tournaments/tournament-labels';
import { PLAYER_SEARCH_LIMIT, type PlayerSearchResult, ProposePlayerForm } from '../components/ProposePlayerForm';
import { type RosterCurpTarget, RosterEntryItem } from '../components/RosterEntryItem';
import { canManageLeague } from '../../leagues/use-can-manage-league';
import { canProposeForTeam } from '../roster-access';
import { TEAM_ENTRY_ID_PARAM } from '../roster-paths';
import { changeRosterEntryStatus, fetchAllRosterEntries, proposeRosterEntry } from '../services/rosters-api';

/** What the page loads: the tournament, the team entry and its roster. */
interface RosterData {
  readonly tournament: TournamentResponse;
  readonly entry: TeamEntryResponse;
  readonly roster: readonly RosterEntryResponse[];
}

/** The confirmation shown after an action, announced and focused. */
interface Done {
  readonly key: TranslationKey;
  readonly params: Readonly<Record<string, string | number>>;
}

const DONE_KEYS: Readonly<Record<ProposedRosterEntryResponse['playerSource'], TranslationKey>> = {
  existing: 'rosters.done.existing',
  created: 'rosters.done.created',
  matchedByCurp: 'rosters.done.matchedByCurp',
};

function byNumber(a: RosterEntryResponse, b: RosterEntryResponse): number {
  return a.number - b.number || a.id.localeCompare(b.id);
}

/** Entries that left the roster for good: they go to the history section. */
function isPast({ status }: RosterEntryResponse): boolean {
  return status === ROSTER_ENTRY_STATUSES.REJECTED || status === ROSTER_ENTRY_STATUSES.RELEASED;
}

function entryName(entry: RosterEntryResponse, hidden: string): string {
  return entry.player === null ? hidden : `${entry.player.firstName} ${entry.player.lastName}`;
}

/**
 * The roster of one team in one tournament
 * (`/admin/leagues/:leagueId/tournaments/:tournamentId/teams/:teamEntryId/roster`). The board, the scorers
 * and the team's managers read it (another manager gets the API's 403, shown as an error). The board and
 * the team's managers propose players while the tournament is open, release approved ones, and add the
 * first CURP of a player who has none; afterwards it is only shown masked, on the player's page, to the
 * board. Rejected and released entries are listed apart, in the history section, with their dates.
 */
export function RosterPage() {
  const { t } = useTranslation();
  const league = useLeague();
  const params = useParams();
  const tournamentId = params[TOURNAMENT_ID_PARAM] ?? '';
  const teamEntryId = params[TEAM_ENTRY_ID_PARAM] ?? '';

  const load = useCallback(
    async (signal: AbortSignal): Promise<RosterData> => {
      const [tournament, entry, roster] = await Promise.all([
        fetchTournament(apiClient, league.id, tournamentId, signal),
        fetchTeamEntry(apiClient, league.id, tournamentId, teamEntryId, signal),
        fetchAllRosterEntries(apiClient, league.id, tournamentId, teamEntryId, signal),
      ]);
      return { tournament, entry, roster };
    },
    [league.id, tournamentId, teamEntryId],
  );
  const { state, retry } = useLoad(load);

  return (
    <Container>
      {state.status === 'loaded' ? (
        <RosterView initial={state.data} onReload={retry} />
      ) : (
        <>
          <PageHeader tournamentId={tournamentId} title={t('rosters.titleLoading')} />
          {state.status === 'loading' ? <LoadingStatus label={t('rosters.loading')} /> : null}
          {state.status === 'failed' ? (
            <>
              <ErrorAlert error={state.error} />
              <ActionButton icon="play" onClick={retry}>
                {t('rosters.retry')}
              </ActionButton>
            </>
          ) : null}
        </>
      )}
    </Container>
  );
}

interface PageHeaderProps {
  tournamentId: string;
  title: string;
  describedBy?: string;
  children?: ReactNode;
}

/** The link back to the tournament's teams, the heading band and the document title. */
function PageHeader({ tournamentId, title, describedBy, children }: PageHeaderProps) {
  const { t } = useTranslation();
  const league = useLeague();
  useDocumentTitle(title, t('app.name'));
  return (
    <>
      <Link to={tournamentTeamsPath(league.id, tournamentId)} className="d-inline-block mb-2 py-2">
        {t('rosters.back')}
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

/** The loaded roster, the propose form, the "add CURP" form, the board's decisions, releases and history. */
function RosterView({ initial, onReload }: { initial: RosterData; onReload: () => void }) {
  const { t } = useTranslation();
  const league = useLeague();
  const { state: session } = useSession();
  const { tournament, entry } = initial;
  const [roster, setRoster] = useState(initial.roster);
  const [proposing, setProposing] = useState(false);
  const [curpFor, setCurpFor] = useState<RosterCurpTarget | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const [deciding, setDeciding] = useState(false);
  const doneRef = useRef<HTMLDivElement>(null);
  const noticeId = useId();
  const curpHeadingId = useId();
  const historyHeadingId = useId();

  useEffect(() => {
    if (done !== null) {
      doneRef.current?.focus();
    }
  }, [done]);

  const canWrite = session.status === 'authenticated' && canProposeForTeam(session.me, league.id, entry.teamId);
  const closed =
    tournament.status === TOURNAMENT_STATUSES.FINISHED || tournament.status === TOURNAMENT_STATUSES.CANCELLED;
  const canPropose = canWrite && !closed;
  // Only the board decides, while the tournament is open; the API checks it again.
  const canDecide = session.status === 'authenticated' && canManageLeague(session.me, league.id) && !closed;
  // The board and the team's managers release approved players, while the tournament is open.
  const canRelease = canWrite && !closed;
  const title = t('rosters.title', { team: entry.team.name });
  const sorted = [...roster].sort(byNumber);
  const current = sorted.filter((item) => !isPast(item));
  const past = sorted.filter(isPast);

  async function search(text: string): Promise<PlayerSearchResult> {
    const page = await fetchPlayerPage(apiClient, league.id, { page: 1, limit: PLAYER_SEARCH_LIMIT, search: text });
    return { items: page.items, total: page.total };
  }

  async function handlePropose(body: ProposeRosterEntryRequest) {
    const created = await proposeRosterEntry(apiClient, league.id, tournament.id, entry.id, body);
    setRoster((current) => [...current, created]);
    setProposing(false);
    // The API does not name a player linked by CURP to a manager: the notice then says it without a name.
    setDone(
      created.player === null
        ? { key: 'rosters.done.matchedByCurpHidden', params: { number: created.number } }
        : {
            key: DONE_KEYS[created.playerSource],
            params: { name: `${created.player.firstName} ${created.player.lastName}`, number: created.number },
          },
    );
  }

  async function handleCurp(target: RosterCurpTarget, body: SetPlayerIdentityRequest) {
    await savePlayerIdentity(apiClient, league.id, target.playerId, body);
    // The same player may only be once on a roster, but update every entry of it to be safe.
    setRoster((current) =>
      current.map((item) =>
        item.player !== null && item.playerId === target.playerId
          ? { ...item, player: { ...item.player, hasCurp: true } }
          : item,
      ),
    );
    setCurpFor(null);
    setDone({
      key: 'rosters.curpSaved',
      params: { name: target.name },
    });
  }

  async function handleChange(target: RosterEntryResponse, body: ChangeRosterEntryStatusRequest) {
    const changed = await changeRosterEntryStatus(apiClient, league.id, tournament.id, entry.id, target.id, body);
    setRoster((items) => items.map((item) => (item.id === changed.id ? changed : item)));
    setDeciding(false);
    const name = entryName(changed, t('rosters.hiddenPlayer'));
    const number = changed.number;
    setDone(
      body.status === ROSTER_STATUS_CHANGES.APPROVED
        ? { key: 'rosters.decision.approved', params: { name, number } }
        : body.status === ROSTER_STATUS_CHANGES.RELEASED
          ? { key: 'rosters.release.done', params: { name, number } }
          : { key: 'rosters.decision.rejected', params: { name } },
    );
  }

  const busy = proposing || curpFor !== null || deciding;

  return (
    <>
      <PageHeader tournamentId={tournament.id} title={title} describedBy={closed ? noticeId : undefined}>
        <p className="list-page-lead mb-1">{t('rosters.tournament', { name: tournament.name })}</p>
        <p className="list-page-lead mb-0">{t('rosters.description')}</p>
        {canWrite ? null : <p className="text-body-secondary mt-2 mb-0">{t('rosters.readOnly')}</p>}
      </PageHeader>
      {closed ? (
        <Notice id={noticeId} variant="warning">
          {t('rosters.closed')}
        </Notice>
      ) : null}
      {/* Announces the last action; it receives the focus because the form that was used is gone. */}
      <div ref={doneRef} tabIndex={-1} role="status">
        {done === null || busy ? null : <div className="alert alert-success">{t(done.key, done.params)}</div>}
      </div>
      {canPropose && proposing ? (
        <ProposePlayerForm
          onSearch={search}
          onSubmit={handlePropose}
          onCancel={() => {
            setProposing(false);
          }}
        />
      ) : null}
      {curpFor === null ? null : (
        <section aria-labelledby={curpHeadingId} className="mb-4">
          <h2 id={curpHeadingId} className="h4">
            {t('rosters.addCurpFor', { name: curpFor.name })}
          </h2>
          <CurpForm
            mode="add"
            onSubmit={(body) => handleCurp(curpFor, body)}
            onCancel={() => {
              setCurpFor(null);
            }}
          />
        </section>
      )}
      {canPropose && !busy ? (
        <ActionButton
          icon="plus"
          className="w-100 mb-3"
          onClick={() => {
            setDone(null);
            setProposing(true);
          }}
        >
          {t('rosters.propose')}
        </ActionButton>
      ) : null}
      {current.length === 0 ? (
        <p className="list-empty">{canPropose ? t('rosters.emptyWriter') : t('rosters.empty')}</p>
      ) : (
        <ul className="list-group mb-3" aria-label={title}>
          {current.map((item) => (
            <RosterEntryItem
              key={item.id}
              entry={item}
              onDecide={canDecide && !proposing && curpFor === null ? handleChange : undefined}
              onRelease={canRelease && !proposing && curpFor === null ? handleChange : undefined}
              onReload={onReload}
              onDeciding={(open) => {
                if (open) setDone(null);
                setDeciding(open);
              }}
              onAddCurp={
                canWrite && !busy
                  ? (target) => {
                      setDone(null);
                      setCurpFor(target);
                    }
                  : undefined
              }
            />
          ))}
        </ul>
      )}
      {past.length === 0 ? null : (
        <section aria-labelledby={historyHeadingId} className="mt-4">
          <h2 id={historyHeadingId} className="h4">
            {t('rosters.history.title')}
          </h2>
          <p className="text-body-secondary">{t('rosters.history.description')}</p>
          <ul className="list-group mb-3" aria-labelledby={historyHeadingId}>
            {past.map((item) => (
              <RosterEntryItem key={item.id} entry={item} />
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
