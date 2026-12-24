/** Spanish texts of the team entries feature, merged into the app messages as the `teamEntries` group. */
export const teamEntriesEs = {
  title: 'Equipos de {name}',
  titleLoading: 'Equipos del torneo',
  back: 'Volver a los torneos',
  description: 'Los equipos inscritos en el torneo. Cada equipo se inscribe una sola vez.',
  readOnly: 'Puedes consultar los equipos inscritos; solo la directiva puede inscribir equipos.',
  closedFinished: 'El torneo está terminado: ya no se pueden inscribir equipos.',
  closedCancelled: 'El torneo está cancelado: ya no se pueden inscribir equipos.',
  loading: 'Cargando los equipos del torneo…',
  retry: 'Intentar de nuevo',
  empty: 'Aún no hay equipos inscritos en este torneo.',
  emptyWriter: 'Aún no hay equipos inscritos en este torneo. Inscribe el primero.',
  joinedOn: 'Inscrito el {date}',
  roster: 'Ver nómina',
  register: 'Inscribir equipo',
  form: {
    title: 'Inscribir equipo',
    team: 'Equipo',
    choose: 'Elige un equipo',
    help: 'Solo aparecen los equipos activos que aún no están inscritos en el torneo.',
    required: 'Elige el equipo que quieres inscribir.',
    noneAvailable: 'Todos los equipos activos ya están inscritos. Para inscribir otro, créalo o reactívalo en Equipos.',
    submit: 'Inscribir',
    submitting: 'Inscribiendo…',
    cancel: 'Cancelar',
  },
  done: 'Se inscribió el equipo «{name}».',
};

export type TeamEntriesMessages = typeof teamEntriesEs;
