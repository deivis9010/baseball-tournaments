import '../../../core/ui/list-page.css';

import {
  BASEBALL_ERROR_CODES,
  type PlayerResponse,
  type SetPlayerIdentityRequest,
} from '@baseball-tournaments/contracts/baseball';
import { useCallback, useEffect, useRef, useState } from 'react';
import Container from 'react-bootstrap/Container';
import { useParams } from 'react-router';

import { apiClient } from '../../../app/session';
import { ApiError } from '../../../core/http/api-error';
import { useLoad } from '../../../core/http/use-load';
import { useTranslation } from '../../../core/i18n/use-translation';
import { useDocumentTitle } from '../../../core/routing/use-document-title';
import { ActionButton, ActionLink } from '../../../core/ui/ActionButton';
import { ErrorAlert } from '../../../core/ui/ErrorAlert';
import { LoadingStatus } from '../../../core/ui/LoadingStatus';
import { useLeague } from '../../leagues/league-context';
import { leaguePath } from '../../leagues/league-paths';
import { useCanManageLeague } from '../../leagues/use-can-manage-league';
import { PlayerRosterHistory } from '../../rosters/components/PlayerRosterHistory';
import { fetchPlayerRosterHistory } from '../../rosters/services/rosters-api';
import { PlayerForm } from '../components/PlayerForm';
import { PlayerIdentityCard } from '../components/PlayerIdentityCard';
import { type PlayerFormValues, playerFormValuesOf, toUpdatePlayerRequest } from '../player-form';
import { HANDEDNESS_TEXTS, PLAYER_ID_PARAM, playerFullName } from '../player-labels';
import { fetchPlayerIdentity, revealPlayerIdentity, savePlayerIdentity } from '../services/player-identity-api';
import { fetchPlayer, updatePlayer } from '../services/players-api';

/** One player of the league (`/admin/leagues/:leagueId/players/:playerId`). */
export function PlayerPage() {
  const playerId = useParams()[PLAYER_ID_PARAM] ?? '';
  // The key starts the screen again for another player, so no form or message carries over.
  return <PlayerView key={playerId} playerId={playerId} />;
}

interface PlayerViewProps {
  playerId: string;
}

/**
 * The player's data and, for an account that may write (board, super admin), the edit form. When
 * someone else changed the player meanwhile (`PLAYER_REVISION_CONFLICT`) the form keeps what was typed
 * and says so; closing it without a save then loads the current data, so the change can be made again.
 * The same accounts also get the CURP card; the others neither see it nor request it. Every member sees
 * the player's roster history, narrowed by the API (a manager only its own teams).
 */
function PlayerView({ playerId }: PlayerViewProps) {
  const { t } = useTranslation();
  const league = useLeague();
  const canWrite = useCanManageLeague();
  /** The player as the last save returned it: newer than the loaded one. */
  const [saved, setSaved] = useState<PlayerResponse | null>(null);
  const [announced, setAnnounced] = useState(false);
  const [editing, setEditing] = useState(false);
  /** A save was rejected because the data on screen is no longer the current one. */
  const [outdated, setOutdated] = useState(false);
  const savedRef = useRef<HTMLDivElement>(null);

  const load = useCallback(
    (signal: AbortSignal) => fetchPlayer(apiClient, league.id, playerId, signal),
    [league.id, playerId],
  );
  const { state, retry } = useLoad(load);
  const loadHistory = useCallback(
    (signal: AbortSignal) => fetchPlayerRosterHistory(apiClient, league.id, playerId, signal),
    [league.id, playerId],
  );
  const loadIdentity = useCallback(
    (signal: AbortSignal) => fetchPlayerIdentity(apiClient, league.id, playerId, signal),
    [league.id, playerId],
  );

  useEffect(() => {
    if (saved !== null) {
      savedRef.current?.focus();
    }
  }, [saved]);

  const player = state.status === 'loaded' ? (saved ?? state.data) : undefined;
  const title = player === undefined ? t('players.detail.titleLoading') : playerFullName(player);
  useDocumentTitle(title, t('app.name'));

  async function handleUpdate(current: PlayerResponse, values: PlayerFormValues) {
    const body = toUpdatePlayerRequest(current, values);
    if (body === undefined) {
      // Nothing changed: nothing to send.
      closeWithoutSaving();
      return;
    }
    try {
      setSaved(await updatePlayer(apiClient, league.id, current.id, body));
      setAnnounced(true);
      setEditing(false);
    } catch (error: unknown) {
      if (error instanceof ApiError && error.code === BASEBALL_ERROR_CODES.PLAYER_REVISION_CONFLICT) {
        setOutdated(true);
      }
      throw error;
    }
  }

  /** Closes the form; when the data on screen is known to be old, loads the current one. */
  function closeWithoutSaving() {
    setEditing(false);
    if (outdated) {
      setOutdated(false);
      setSaved(null);
      retry();
    }
  }

  return (
    <Container>
      <ActionLink to={leaguePath(league.id, 'players')} icon="previous" className="mb-3">
        {t('players.detail.back')}
      </ActionLink>
      <header className="list-page-header mb-4">
        <h1 className="text-break">{title}</h1>
      </header>
      {state.status === 'loading' ? <LoadingStatus label={t('players.detail.loading')} /> : null}
      {state.status === 'failed' ? (
        <>
          <ErrorAlert error={state.error} />
          <ActionButton icon="refresh" onClick={retry}>
            {t('players.retry')}
          </ActionButton>
        </>
      ) : null}
      {/* Announces the save; it receives the focus because the form that was used is gone. */}
      <div ref={savedRef} tabIndex={-1} role="status">
        {saved === null || !announced ? null : (
          <div className="alert alert-success">{t('players.done.updated', { name: playerFullName(saved) })}</div>
        )}
      </div>
      {player !== undefined && editing && canWrite ? (
        <PlayerForm
          mode="edit"
          initialValues={playerFormValuesOf(player)}
          onSubmit={(values) => handleUpdate(player, values)}
          onCancel={closeWithoutSaving}
        />
      ) : null}
      {player !== undefined && !(editing && canWrite) ? (
        <>
          {canWrite ? null : <p className="text-body-secondary">{t('players.readOnly')}</p>}
          <dl>
            <dt>{t('players.bats')}</dt>
            <dd>{t(player.bats === undefined ? 'players.unknown' : HANDEDNESS_TEXTS[player.bats])}</dd>
            <dt>{t('players.throws')}</dt>
            <dd>{t(player.throws === undefined ? 'players.unknown' : HANDEDNESS_TEXTS[player.throws])}</dd>
          </dl>
          {canWrite ? (
            <ActionButton
              icon="edit"
              onClick={() => {
                setAnnounced(false);
                setEditing(true);
              }}
            >
              {t('players.actions.edit')}
            </ActionButton>
          ) : null}
          {canWrite ? (
            <PlayerIdentityCard
              load={loadIdentity}
              onSave={(body: SetPlayerIdentityRequest) => savePlayerIdentity(apiClient, league.id, playerId, body)}
              onReveal={() => revealPlayerIdentity(apiClient, league.id, playerId)}
            />
          ) : null}
          <PlayerRosterHistory load={loadHistory} />
        </>
      ) : null}
    </Container>
  );
}
