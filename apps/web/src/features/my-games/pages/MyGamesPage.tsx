import '../../../core/ui/list-page.css';

import type { MyGameResponse } from '@baseball-tournaments/contracts/baseball';
import { useCallback, useId, useMemo } from 'react';
import Container from 'react-bootstrap/Container';
import { Link } from 'react-router';

import { apiClient } from '../../../app/session';
import { useLoad } from '../../../core/http/use-load';
import { useTranslation } from '../../../core/i18n/use-translation';
import { useDocumentTitle } from '../../../core/routing/use-document-title';
import { ActionButton } from '../../../core/ui/ActionButton';
import { ErrorAlert } from '../../../core/ui/ErrorAlert';
import { LoadingStatus } from '../../../core/ui/LoadingStatus';
import { useLeague } from '../../leagues/league-context';
import { leaguePath } from '../../leagues/league-paths';
import { MyGameItem } from '../components/MyGameItem';
import {
  MY_GAME_EMPTY_TEXTS,
  MY_GAME_GROUP_TEXTS,
  MY_GAME_GROUPS,
  type MyGameGroup,
  groupMyGames,
} from '../my-games-groups';
import { fetchAllMyGames } from '../services/my-games-api';

/**
 * "My games" of a scorer (`/admin/leagues/:leagueId/my-games`, N1): the games of the league the board
 * assigned to the signed-in account, in every tournament, in three groups with a heading each: "Por
 * capturar" (scheduled), "Devueltos" (returned) and "Enviados" (submitted), each in start order and with
 * its own empty state. Only a scorer of the league reaches it (`RequireLeagueScorer`).
 */
export function MyGamesPage() {
  const { t } = useTranslation();
  const league = useLeague();
  useDocumentTitle(t('myGames.title'), t('app.name'));
  const load = useCallback((signal: AbortSignal) => fetchAllMyGames(apiClient, league.id, signal), [league.id]);
  const { state, retry } = useLoad(load);

  return (
    <Container>
      <Link to={leaguePath(league.id)} className="d-inline-block mb-2 py-2">
        {t('myGames.back')}
      </Link>
      <header className="list-page-header mb-4">
        <h1 className="text-break">{t('myGames.title')}</h1>
        <p className="list-page-lead mb-0">{t('myGames.description')}</p>
      </header>
      {state.status === 'loading' ? <LoadingStatus label={t('myGames.loading')} /> : null}
      {state.status === 'failed' ? (
        <>
          <ErrorAlert error={state.error} />
          <ActionButton icon="play" onClick={retry}>
            {t('myGames.retry')}
          </ActionButton>
        </>
      ) : null}
      {state.status === 'loaded' ? <MyGamesGroups games={state.data} /> : null}
    </Container>
  );
}

function MyGamesGroups({ games }: { games: readonly MyGameResponse[] }) {
  const groups = useMemo(() => groupMyGames(games), [games]);
  return (
    <>
      {MY_GAME_GROUPS.map((group) => (
        <MyGamesGroupSection key={group} group={group} games={groups[group]} />
      ))}
    </>
  );
}

interface MyGamesGroupSectionProps {
  group: MyGameGroup;
  games: readonly MyGameResponse[];
}

/** One group: a region named by its heading, with its games or its empty state. */
function MyGamesGroupSection({ group, games }: MyGamesGroupSectionProps) {
  const { t } = useTranslation();
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="mb-4">
      <h2 id={headingId} className="h4">
        {t(MY_GAME_GROUP_TEXTS[group])}
      </h2>
      {games.length === 0 ? (
        <p className="list-empty">{t(MY_GAME_EMPTY_TEXTS[group])}</p>
      ) : (
        <ul className="list-group" aria-labelledby={headingId}>
          {games.map((game) => (
            <MyGameItem key={game.id} game={game} />
          ))}
        </ul>
      )}
    </section>
  );
}
