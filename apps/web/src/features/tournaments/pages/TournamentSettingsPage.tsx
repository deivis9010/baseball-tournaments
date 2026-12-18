import {
  TOURNAMENT_STATUSES,
  type TournamentResponse,
  type UpdateTournamentSettingsRequest,
} from '@baseball-tournaments/contracts/baseball';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import Container from 'react-bootstrap/Container';
import { Link, useParams } from 'react-router';

import { apiClient } from '../../../app/session';
import { useLoad } from '../../../core/http/use-load';
import { useTranslation } from '../../../core/i18n/use-translation';
import { useDocumentTitle } from '../../../core/routing/use-document-title';
import { ErrorAlert } from '../../../core/ui/ErrorAlert';
import { ActionButton } from '../../../core/ui/ActionButton';
import { LoadingStatus } from '../../../core/ui/LoadingStatus';
import { Notice } from '../../../core/ui/Notice';
import { useLeague } from '../../leagues/league-context';
import { leaguePath } from '../../leagues/league-paths';
import { useCanManageLeague } from '../../leagues/use-can-manage-league';
import { TournamentSettingsForm } from '../components/TournamentSettingsForm';
import { TournamentSettingsHistory } from '../components/TournamentSettingsHistory';
import { TournamentSettingsSummary } from '../components/TournamentSettingsSummary';
import { fetchTournament, updateTournamentSettings } from '../services/tournaments-api';
import { TOURNAMENT_ID_PARAM } from '../tournament-labels';

/**
 * The rules (settings) of one tournament (`/admin/leagues/:leagueId/tournaments/:tournamentId/settings`):
 * the tournament's name, a link back to the list, the settings and their change history.
 */
export function TournamentSettingsPage() {
  const { t } = useTranslation();
  const league = useLeague();
  const tournamentId = useParams()[TOURNAMENT_ID_PARAM] ?? '';

  const load = useCallback(
    (signal: AbortSignal) => fetchTournament(apiClient, league.id, tournamentId, signal),
    [league.id, tournamentId],
  );
  const { state, retry } = useLoad(load);

  return (
    <Container>
      {state.status === 'loaded' ? (
        <TournamentSettingsView initial={state.data} />
      ) : (
        <>
          <PageHeader title={t('tournaments.settings.titleLoading')} />
          {state.status === 'loading' ? <LoadingStatus label={t('tournaments.settings.loading')} /> : null}
          {state.status === 'failed' ? (
            <>
              <ErrorAlert error={state.error} />
              <ActionButton icon="play" onClick={retry}>
                {t('tournaments.settings.retry')}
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
}

/** The link back to the tournaments, the heading and the document title. */
function PageHeader({ title, describedBy }: PageHeaderProps) {
  const { t } = useTranslation();
  const league = useLeague();
  useDocumentTitle(title, t('app.name'));
  return (
    <>
      <Link to={leaguePath(league.id, 'tournaments')} className="d-inline-block mb-2 py-2">
        {t('tournaments.settings.back')}
      </Link>
      <h1 className="text-break" aria-describedby={describedBy}>
        {title}
      </h1>
    </>
  );
}

interface TournamentSettingsViewProps {
  initial: TournamentResponse;
}

/**
 * The loaded tournament. The board changes the settings of a draft or active tournament with the form;
 * a finished or cancelled tournament (the API answers `TOURNAMENT_CLOSED`), or an account that only
 * reads, sees them read-only with a notice. After a save the answer replaces the tournament, so the form
 * starts again from the new values and the history shows the new changes.
 */
function TournamentSettingsView({ initial }: TournamentSettingsViewProps) {
  const { t } = useTranslation();
  const league = useLeague();
  const canWrite = useCanManageLeague();
  const [tournament, setTournament] = useState(initial);
  const [saved, setSaved] = useState(0);
  const savedRef = useRef<HTMLDivElement>(null);
  const noticeId = useId();

  useEffect(() => {
    if (saved > 0) {
      savedRef.current?.focus();
    }
  }, [saved]);

  const closed =
    tournament.status === TOURNAMENT_STATUSES.FINISHED || tournament.status === TOURNAMENT_STATUSES.CANCELLED;
  const editable = canWrite && !closed;
  const notice = closed
    ? t(
        tournament.status === TOURNAMENT_STATUSES.FINISHED
          ? 'tournaments.settings.closedFinished'
          : 'tournaments.settings.closedCancelled',
      )
    : canWrite
      ? undefined
      : t('tournaments.settings.readOnly');

  async function handleSubmit(body: UpdateTournamentSettingsRequest) {
    const updated = await updateTournamentSettings(apiClient, league.id, tournament.id, body);
    setTournament(updated);
    setSaved((count) => count + 1);
  }

  return (
    <>
      <PageHeader
        title={t('tournaments.settings.title', { name: tournament.name })}
        describedBy={notice === undefined ? undefined : noticeId}
      />
      <p>{t('tournaments.settings.description')}</p>
      {notice === undefined ? null : (
        <Notice id={noticeId} variant="warning">
          {notice}
        </Notice>
      )}
      {/* Announces the save; it receives the focus because the form that was used starts again. */}
      <div ref={savedRef} tabIndex={-1} role="status">
        {saved > 0 ? <div className="alert alert-success">{t('tournaments.settings.saved')}</div> : null}
      </div>
      {editable ? (
        <TournamentSettingsForm key={saved} settings={tournament.settings} onSubmit={handleSubmit} />
      ) : (
        <TournamentSettingsSummary settings={tournament.settings} />
      )}
      <TournamentSettingsHistory history={tournament.changeHistory} />
    </>
  );
}
