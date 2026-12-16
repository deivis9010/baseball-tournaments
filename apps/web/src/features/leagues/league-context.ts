import { createContext, use } from 'react';

/** The league the admin screens work on, once the league route has checked it. */
export interface League {
  readonly id: string;
  /** Absent only when the API let the account in but nothing tells the web the name (see `LeagueRoute`). */
  readonly name?: string;
}

/** Filled by `LeagueRoute` for the screens under the league route. Read it with `useLeague`. */
export const LeagueContext = createContext<League | null>(null);

/** The checked league of the current screen. Only for screens rendered inside `LeagueRoute`. */
export function useLeague(): League {
  const league = use(LeagueContext);
  if (league === null) {
    throw new Error('useLeague must be used inside LeagueRoute.');
  }
  return league;
}
