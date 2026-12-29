/** Spanish texts of the leagues feature, merged into the app messages as the `leagues` group. */
export const leaguesEs = {
  picker: {
    title: 'Elige una liga',
    description: 'Selecciona la liga que quieres administrar.',
    loading: 'Cargando las ligas…',
    empty: 'Todavía no hay ligas registradas.',
    inactive: 'Inactiva',
    retry: 'Intentar de nuevo',
  },
  home: {
    loading: 'Cargando la liga…',
    description: 'Elige qué quieres administrar en esta liga.',
    sections: 'Secciones de la liga',
    // Shown only when the API lets the account in but the web has no name for the league.
    fallbackName: 'Liga',
  },
  sections: {
    categories: 'Categorías',
    seasons: 'Temporadas',
    tournaments: 'Torneos',
    venues: 'Estadios',
    umpires: 'Árbitros',
    teams: 'Equipos',
    players: 'Jugadores',
  },
  myTeams: {
    title: 'Mi equipo',
    loading: 'Cargando tus equipos…',
    retry: 'Intentar de nuevo',
    empty: 'Todavía no tienes equipos asignados en esta liga. Pide a la directiva que te asigne.',
    noTournaments: 'Aún no está inscrito en un torneo abierto.',
    tournaments: 'Torneos de {name}',
    roster: 'Nómina',
  },
  unavailable: {
    title: 'No pudimos abrir la liga',
    back: 'Elegir otra liga',
  },
};

export type LeaguesMessages = typeof leaguesEs;
