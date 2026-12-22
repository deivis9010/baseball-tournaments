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
  // The board only sees the CURP masked. The notice is version `v1` (`CURP_NOTICE_VERSION` of the contracts):
  // when its meaning changes in any language, change the version too.
  identity: {
    title: 'Identidad',
    loading: 'Cargando la CURP…',
    empty: 'Este jugador aún no tiene CURP registrada.',
    curp: 'CURP',
    maskedReading: 'Oculta, termina en {ending}',
    noticeAccepted: 'Aviso de privacidad aceptado',
    noticeAcceptedValue: 'Versión {version}, el {date}',
    actions: {
      add: 'Agregar CURP',
      correct: 'Corregir CURP',
    },
    notice: {
      title: 'Aviso de privacidad',
      text: 'Tu CURP se usa únicamente para identificarte como jugador y evitar registros duplicados entre torneos. No se publica, no se comparte con otros equipos y no se usa para ningún otro fin.',
      accept: 'El jugador leyó y acepta este aviso de privacidad.',
    },
    form: {
      addTitle: 'Agregar CURP',
      correctTitle: 'Corregir CURP',
      correctHelp: 'Escribe la CURP completa. Reemplazará a la registrada.',
      curp: 'CURP',
      curpHelp: 'Los {length} caracteres, como aparecen en el documento. Después de guardarla solo se verá el final.',
      save: 'Guardar CURP',
      problems: {
        required: 'Escribe la CURP del jugador.',
        notice: 'Para guardar la CURP, el jugador debe aceptar el aviso de privacidad.',
      },
    },
    done: {
      added: 'Se guardó la CURP.',
      corrected: 'Se corrigió la CURP.',
    },
  },
  done: {
    created: 'Se agregó a «{name}».',
    updated: 'Se guardaron los datos de «{name}».',
  },
};

export type PlayersMessages = typeof playersEs;
