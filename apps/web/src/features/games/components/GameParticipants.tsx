import type {
  GameParticipantsResponse,
  GameReportParticipant,
  GameSide,
} from '@baseball-tournaments/contracts/baseball';
import { useId, useRef, useState } from 'react';

import { useTranslation } from '../../../core/i18n/use-translation';
import { ActionButton } from '../../../core/ui/ActionButton';
import { ErrorAlert } from '../../../core/ui/ErrorAlert';
import { LoadingStatus } from '../../../core/ui/LoadingStatus';

export interface GameParticipantsProps {
  home: GameSide;
  away: GameSide;
  /** Reads who played (the page passes the API call); called the first time the list is opened. */
  load: () => Promise<GameParticipantsResponse>;
}

type ParticipantsState =
  | { readonly status: 'idle' | 'loading' }
  | { readonly status: 'loaded'; readonly participants: readonly GameReportParticipant[] }
  | { readonly status: 'failed'; readonly error: unknown };

/**
 * Who played a published game, behind a "Ver jugadores" button (`aria-expanded`): the first opening reads
 * the list, then it only shows and hides it. One list per team, each player with the team number and the
 * number written on the sheet when it differs; a player linked by CURP and not approved yet is named only
 * to the board (the API sends no name otherwise).
 */
export function GameParticipants({ home, away, load }: GameParticipantsProps) {
  const { t } = useTranslation();
  const regionId = useId();
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<ParticipantsState>({ status: 'idle' });
  const loadingRef = useRef(false);

  async function read() {
    if (loadingRef.current) {
      return;
    }
    loadingRef.current = true;
    setState({ status: 'loading' });
    try {
      const response = await load();
      setState({ status: 'loaded', participants: response.participants });
    } catch (caught: unknown) {
      setState({ status: 'failed', error: caught });
    } finally {
      loadingRef.current = false;
    }
  }

  function toggle() {
    const next = !open;
    setOpen(next);
    if (next && state.status === 'idle') {
      void read();
    }
  }

  return (
    <div className="mt-2">
      <ActionButton
        icon={open ? 'hide' : 'show'}
        aria-expanded={open}
        aria-controls={regionId}
        aria-label={
          open ? undefined : t('games.participants.showLabel', { home: home.team.name, away: away.team.name })
        }
        onClick={toggle}
      >
        {open ? t('games.participants.hide') : t('games.participants.show')}
      </ActionButton>
      <div id={regionId} hidden={!open} className="mt-2">
        {state.status === 'loading' ? <LoadingStatus label={t('games.participants.loading')} /> : null}
        {state.status === 'failed' ? (
          <>
            <ErrorAlert error={state.error} />
            <ActionButton icon="refresh" onClick={() => void read()}>
              {t('games.participants.retry')}
            </ActionButton>
          </>
        ) : null}
        {state.status === 'loaded'
          ? (
              [
                [t('games.home'), home],
                [t('games.away'), away],
              ] as const
            ).map(([role, side]) => (
              <SideParticipants
                key={side.entryId}
                role={role}
                side={side}
                participants={state.participants.filter(({ teamEntryId }) => teamEntryId === side.entryId)}
              />
            ))
          : null}
      </div>
    </div>
  );
}

interface SideParticipantsProps {
  role: string;
  side: GameSide;
  participants: readonly GameReportParticipant[];
}

/** One team's players, under a heading with the side and the team. */
function SideParticipants({ role, side, participants }: SideParticipantsProps) {
  const { t } = useTranslation();
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="mb-2">
      <h3 id={headingId} className="h6 mb-1 text-break">
        {t('games.participants.side', { side: role, team: side.team.name })}
      </h3>
      {participants.length === 0 ? (
        <p className="small mb-0">{t('games.participants.empty')}</p>
      ) : (
        <ul className="list-unstyled mb-0 small game-participants">
          {participants.map((participant) => (
            <li key={participant.rosterEntryId} className="text-break">
              {participant.player === null
                ? t('games.participants.hidden', { number: participant.number })
                : t('games.participants.player', {
                    number: participant.number,
                    name: `${participant.player.firstName} ${participant.player.lastName}`,
                  })}
              {participant.sheetNumber === undefined || participant.sheetNumber === String(participant.number)
                ? null
                : ` (${t('games.participants.sheetNumber', { sheetNumber: participant.sheetNumber })})`}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
