/** Spanish texts of the scorer's "my games" feature, merged into the app messages as the `myGames` group. */
export const myGamesEs = {
  title: 'Mis partidos',
  back: 'Volver a la liga',
  description: 'Los partidos que la directiva te asignó para anotar, en todos los torneos de la liga.',
  loading: 'Cargando tus partidos…',
  retry: 'Intentar de nuevo',
  card: {
    title: 'Mis partidos',
    description: 'Los partidos que te toca anotar, los devueltos y los enviados.',
  },
  groups: {
    toCapture: 'Por capturar',
    returned: 'Devueltos',
    submitted: 'Enviados',
  },
  empty: {
    toCapture: 'No tienes partidos por capturar.',
    returned: 'No tienes partidos devueltos por la directiva.',
    submitted: 'No tienes partidos enviados esperando revisión.',
  },
  when: '{date}, {time}',
  home: 'Local',
  away: 'Visitante',
  venue: 'Estadio: {name}',
  capture: 'Capturar',
  captureLabel: 'Capturar {away} en {home}, {date}',
  tournament: 'Torneo: {name}',
};

export type MyGamesMessages = typeof myGamesEs;
