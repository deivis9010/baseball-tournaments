import type { BaseballErrorCode } from '@baseball-tournaments/contracts/baseball';

import { coreEs } from '../core/i18n/locales/es';
import { mergeMessages } from '../core/i18n/merge-messages';
import { categoriesEs } from '../features/categories/i18n/es';
import { gameCaptureEs } from '../features/game-capture/i18n/es';
import { gameReviewEs } from '../features/game-review/i18n/es';
import { gamesEs } from '../features/games/i18n/es';
import { leagueRolesEs } from '../features/league-roles/i18n/es';
import { leaguesEs } from '../features/leagues/i18n/es';
import { myGamesEs } from '../features/my-games/i18n/es';
import { playersEs } from '../features/players/i18n/es';
import { rostersEs } from '../features/rosters/i18n/es';
import { seasonsEs } from '../features/seasons/i18n/es';
import { teamEntriesEs } from '../features/team-entries/i18n/es';
import { teamManagersEs } from '../features/team-managers/i18n/es';
import { teamsEs } from '../features/teams/i18n/es';
import { tournamentsEs } from '../features/tournaments/i18n/es';
import { umpiresEs } from '../features/umpires/i18n/es';
import { venuesEs } from '../features/venues/i18n/es';

/**
 * Spanish texts of the app: the generic core texts plus the app's own groups.
 * An app group must not reuse a core group name; `mergeMessages` makes that fail typecheck.
 * This object defines the shape every locale must have.
 */
export const es = mergeMessages(coreEs, {
  app: {
    // The brand is not translated.
    name: 'Pokbol',
    tagline: 'Tu liga, al día',
  },
  nav: {
    home: 'Inicio',
    admin: 'Administración',
    publicSite: 'Sitio público',
    account: 'Mi cuenta',
    league: 'Liga',
  },
  home: {
    title: 'Inicio',
    description:
      'Pronto podrás consultar aquí el calendario, los resultados, las posiciones y las estadísticas del torneo.',
    enter: 'Entrar',
    upcomingTitle: 'Lo que pronto verás aquí',
    upcoming: {
      schedule: 'Calendario',
      results: 'Resultados',
      standings: 'Posiciones',
      stats: 'Estadísticas',
    },
    comingSoon: 'Próximamente',
  },
  admin: {
    notFound: {
      home: 'Ir a administración',
    },
  },
  // Texts of each domain feature live next to it (`features/<name>/i18n`), one group per feature.
  leagues: leaguesEs,
  leagueRoles: leagueRolesEs,
  categories: categoriesEs,
  seasons: seasonsEs,
  tournaments: tournamentsEs,
  venues: venuesEs,
  umpires: umpiresEs,
  teams: teamsEs,
  teamEntries: teamEntriesEs,
  games: gamesEs,
  myGames: myGamesEs,
  gameCapture: gameCaptureEs,
  gameReview: gameReviewEs,
  teamManagers: teamManagersEs,
  players: playersEs,
  rosters: rostersEs,
  // Names of the league roles (`LEAGUE_ROLES`), shown by "my account" through `app/role-labels.ts`.
  roles: {
    board: 'Directivo',
    scorer: 'Anotador',
    manager: 'Manager',
  },
  // Texts of the baseball error codes, read through `app/error-texts.ts` (ADR 0012). A code without a
  // text fails typecheck. Core's `errors` group cannot be extended, hence a group of its own.
  baseballErrors: {
    CATEGORY_NOT_FOUND: 'No encontramos la categoría. Es posible que se haya eliminado.',
    CATEGORY_NAME_TAKEN: 'Ya existe una categoría con ese nombre. Elige otro.',
    CATEGORY_SLUG_TAKEN: 'Ya existe una categoría con ese identificador. Elige otro.',
    CATEGORY_INACTIVE: 'La categoría está desactivada. Actívala o elige otra.',
    CATEGORY_IN_USE: 'La categoría se usa en un torneo y no se puede eliminar. Puedes desactivarla.',
    SEASON_NOT_FOUND: 'No encontramos la temporada. Es posible que se haya eliminado.',
    SEASON_YEAR_TAKEN: 'Ya existe una temporada para ese año. Elige otro año.',
    SEASON_FINISHED: 'La temporada ya terminó y no acepta torneos nuevos.',
    SEASON_HAS_TOURNAMENTS: 'La temporada tiene torneos y no se puede eliminar.',
    SEASON_STATUS_TRANSITION_INVALID: 'La temporada no puede pasar a ese estado. Recarga la página y revisa su estado.',
    TOURNAMENT_NOT_FOUND: 'No encontramos el torneo. Es posible que se haya eliminado.',
    TOURNAMENT_NAME_TAKEN: 'Ya existe un torneo con ese nombre. Elige otro.',
    TOURNAMENT_SLUG_TAKEN: 'Ya existe un torneo con ese identificador. Elige otro.',
    TOURNAMENT_DATES_INVALID: 'La fecha de fin no puede ser anterior a la de inicio.',
    TOURNAMENT_START_OUTSIDE_SEASON_YEAR: 'El torneo debe empezar en el año de su temporada.',
    TOURNAMENT_END_TOO_LATE:
      'El torneo debe terminar a más tardar el 31 de diciembre del año siguiente a su temporada.',
    TOURNAMENT_STATUS_TRANSITION_INVALID:
      'El torneo no puede pasar a ese estado. Recarga la página y revisa su estado.',
    TOURNAMENT_NOT_DRAFT: 'Este cambio solo se permite mientras el torneo es un borrador.',
    TOURNAMENT_CLOSED: 'El torneo está terminado o cancelado y ya no acepta cambios.',
    TOURNAMENT_HAS_TEAMS: 'El torneo tiene equipos inscritos y no se puede eliminar. Puedes cancelarlo.',
    VENUE_NOT_FOUND: 'No encontramos el estadio. Es posible que se haya eliminado.',
    VENUE_NAME_TAKEN: 'Ya existe un estadio con ese nombre. Elige otro.',
    VENUE_INACTIVE: 'El estadio está desactivado. Reactívalo en Estadios o elige otro.',
    UMPIRE_NOT_FOUND: 'No encontramos al árbitro en esta liga.',
    UMPIRE_NAME_TAKEN: 'Ya existe un árbitro con ese nombre. Elige otro.',
    UMPIRE_INACTIVE: 'El árbitro está desactivado. Reactívalo en Árbitros para asignarlo.',
    TEAM_NOT_FOUND: 'No encontramos el equipo. Es posible que se haya eliminado.',
    TEAM_NAME_TAKEN: 'Ya existe un equipo con ese nombre. Elige otro.',
    TEAM_SLUG_TAKEN: 'Ya existe un equipo con ese identificador. Elige otro.',
    TEAM_INACTIVE: 'El equipo está desactivado. Reactívalo en Equipos para inscribirlo.',
    TEAM_ENTRY_NOT_FOUND: 'No encontramos la inscripción de ese equipo en el torneo.',
    TEAM_ENTRY_EXISTS: 'Ese equipo ya está inscrito en el torneo.',
    PLAYER_NOT_FOUND: 'No encontramos al jugador en esta liga.',
    PLAYER_REVISION_CONFLICT:
      'Alguien más cambió los datos de este jugador mientras lo editabas. Cancela para ver los datos actuales y vuelve a hacer tu cambio.',
    PLAYER_CURP_INVALID: 'Esa CURP no es válida. Revisa que esté completa y bien escrita.',
    PLAYER_CURP_TAKEN: 'Esa CURP ya está registrada en la liga con otro jugador.',
    PLAYER_CURP_ALREADY_SET:
      'Este jugador ya tiene una CURP registrada. Cancela para verla y usa «Corregir CURP» si hay que cambiarla.',
    PLAYER_CURP_MINOR: 'La CURP es de una persona menor de 18 años. Por ahora no podemos guardarla.',
    PLAYER_NOTICE_NOT_ACCEPTED:
      'Hay que aceptar el aviso de privacidad vigente. Si ya lo aceptaste, recarga la página para ver la versión actual.',
    PLAYER_CURP_NOT_SET: 'Este jugador no tiene CURP registrada. Recarga la página para ver sus datos actuales.',
    ROSTER_ENTRY_NOT_FOUND: 'No encontramos a ese jugador en la nómina.',
    ROSTER_PLAYER_ALREADY_REGISTERED: 'Ese jugador ya está registrado en este torneo.',
    ROSTER_TRANSFER_LIMIT_REACHED: 'El jugador ya no puede cambiar de equipo en este torneo.',
    ROSTER_ONE_CATEGORY_PER_SEASON:
      'El jugador ya está en otro torneo de esta temporada y este torneo permite una sola categoría.',
    ROSTER_NUMBER_INVALID: 'El número debe ser un entero del 0 al 99.',
    ROSTER_NUMBER_TAKEN: 'Otro jugador del equipo ya usa ese número. Elige otro.',
    ROSTER_ENTRY_REVISION_CONFLICT:
      'Alguien más cambió a este jugador de la nómina. Recarga la nómina para ver cómo quedó.',
    ROSTER_STATUS_TRANSITION_INVALID:
      'Este jugador ya cambió de estado en la nómina (resuelto o dado de baja). Recarga la nómina para ver cómo quedó.',
    ROSTER_CURP_REQUIRED: 'El jugador no tiene CURP: agrégala o escribe el motivo de la excepción para aprobarlo.',
    GAME_NOT_FOUND: 'No encontramos el partido en este torneo.',
    GAME_TEAMS_SAME: 'Un equipo no puede jugar contra sí mismo. Elige dos equipos distintos.',
    GAME_DATE_OUTSIDE_TOURNAMENT:
      'La fecha del partido está fuera de las fechas del torneo. Elige otra o amplía el torneo.',
    GAME_REASON_REQUIRED: 'Escribe el motivo del cambio.',
    GAME_UMPIRES_INVALID: 'Revisa los árbitros: elige hasta {max} y no repitas a ninguno.',
    GAME_TEAM_BUSY: 'Uno de los equipos ya tiene un partido a menos de 2 horas de esta hora. Elige otra hora.',
    GAME_VENUE_BUSY:
      'El estadio ya tiene un partido a menos de 2 horas de esta hora, en este u otro torneo. Elige otra hora u otro estadio.',
    GAME_UMPIRE_BUSY:
      'Uno de los árbitros ya tiene un partido a menos de 2 horas de esta hora, en este u otro torneo. Elige otra hora u otro árbitro.',
    GAME_REVISION_CONFLICT:
      'Alguien más cambió este partido mientras lo editabas. Recarga la página para ver cómo quedó.',
    GAME_STATUS_TRANSITION_INVALID: 'El partido no puede pasar a ese estado. Recarga la página y revisa su estado.',
    GAME_CANCELLED: 'El partido está cancelado y ya no acepta cambios.',
    GAME_RESULT_LOCKED:
      'Este partido ya tiene un resultado enviado o publicado: ya no puedes cambiar su fecha, estadio, equipos, árbitros, anotador ni estado.',
    GAME_SCORER_INVALID:
      'Esa cuenta no es anotadora activa de la liga. Recarga la página y elige otro anotador, o deja el partido sin anotador.',
    GAME_NOT_CAPTURABLE:
      'Este partido ya no se puede capturar: está pospuesto, cancelado, enviado o publicado. Recarga para ver cómo quedó.',
    GAME_NOT_STARTED: 'El partido aún no se juega. Podrás capturarlo a partir del día del partido.',
    GAME_REPORT_NOT_FOUND: 'Este partido todavía no tiene resultado capturado.',
    GAME_REPORT_REVISION_CONFLICT:
      'Alguien más guardó este borrador mientras lo editabas. Recarga para ver la última versión antes de guardar.',
    GAME_RESULT_TIED: 'El partido no puede quedar empatado: elige qué equipo ganó el volado.',
    GAME_TIEBREAK_NOT_ALLOWED:
      'Este torneo no decide empates por volado: el partido debe seguir en entradas extra hasta que haya ganador.',
    GAME_PARTICIPANTS_INVALID:
      'Marca al menos un jugador de cada equipo y no repitas a ninguno: un jugador que cambió de equipo juega solo con uno.',
    GAME_PARTICIPANT_INVALID:
      'Uno de los jugadores marcados ya no puede jugar este partido con su equipo. Recarga la nómina y quítalo.',
    GAME_CORRECTION_UNCHANGED:
      'La corrección es igual al resultado publicado: cambia el marcador, las entradas, el volado o los jugadores.',
  } satisfies Readonly<Record<BaseballErrorCode, string>>,
});

export type Messages = typeof es;
