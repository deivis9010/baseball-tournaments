/** Spanish texts of the league roles feature, merged into the app messages as the `leagueRoles` group. */
export const leagueRolesEs = {
  title: 'Roles de la liga',
  back: 'Volver a la liga',
  description: 'Quién forma la directiva y quién anota los juegos en esta liga.',
  managers: 'Los managers se asignan en cada equipo.',
  managersLink: 'Ir a Equipos',
  loading: 'Cargando los roles…',
  retry: 'Intentar de nuevo',
  inactiveAccount: 'Cuenta desactivada',
  groups: {
    board: 'Directiva',
    scorer: 'Anotadores',
  },
  empty: {
    board: 'Esta liga aún no tiene directivos.',
    scorer: 'Esta liga aún no tiene anotadores.',
  },
  card: {
    title: 'Roles de la liga',
    description: 'La directiva y los anotadores, con su cuenta.',
  },
};

export type LeagueRolesMessages = typeof leagueRolesEs;
