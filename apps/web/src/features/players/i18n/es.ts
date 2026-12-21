/** Spanish texts of the players feature, merged into the app messages as the `players` group. */
export const playersEs = {
  description: 'Las personas que juegan en la liga. Dos jugadores pueden llamarse igual.',
  readOnly: 'Puedes consultar los jugadores; solo la directiva puede cambiarlos.',
  loading: 'Cargando los jugadores…',
  retry: 'Intentar de nuevo',
  empty: 'Aún no hay jugadores.',
  emptyCreate: 'Aún no hay jugadores. Agrega el primero.',
  bats: 'Batea',
  throws: 'Lanza',
  unknown: 'Sin especificar',
  handedness: {
    right: 'Derecho',
    left: 'Zurdo',
    switch: 'Ambidiestro',
  },
  search: {
    label: 'Buscar por nombre',
    submit: 'Buscar',
    clear: 'Ver todos',
    results: 'Resultados de «{query}»: {total}',
    noResults: 'Ningún jugador coincide con «{query}».',
  },
  pagination: {
    label: 'Páginas de jugadores',
    previous: 'Anterior',
    next: 'Siguiente',
    status: 'Página {page} de {pages}',
  },
  actions: {
    create: 'Nuevo jugador',
    edit: 'Editar',
  },
  detail: {
    titleLoading: 'Jugador',
    loading: 'Cargando el jugador…',
    back: 'Volver a los jugadores',
  },
  form: {
    createTitle: 'Nuevo jugador',
    editTitle: 'Editar jugador',
    firstName: 'Nombre',
    lastName: 'Apellidos',
    nameHelp: 'Obligatorio, hasta {max} caracteres.',
    bats: 'Batea (opcional)',
    throws: 'Lanza (opcional)',
    save: 'Guardar',
    saving: 'Guardando…',
    cancel: 'Cancelar',
    problems: {
      firstNameRequired: 'Escribe el nombre del jugador.',
      lastNameRequired: 'Escribe los apellidos del jugador.',
      maxLength: 'Puede tener hasta {max} caracteres.',
    },
  },
  done: {
    created: 'Se agregó a «{name}».',
    updated: 'Se guardaron los datos de «{name}».',
  },
};

export type PlayersMessages = typeof playersEs;
