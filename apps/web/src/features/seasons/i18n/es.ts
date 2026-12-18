/** Spanish texts of the seasons feature, merged into the app messages as the `seasons` group. */
export const seasonsEs = {
  description:
    'Las temporadas de la liga, una por año. La directiva cierra cada temporada a mano cuando terminan sus juegos; una temporada cerrada no acepta torneos nuevos.',
  readOnly: 'Puedes consultar las temporadas; solo la directiva puede cambiarlas.',
  loading: 'Cargando las temporadas…',
  retry: 'Intentar de nuevo',
  empty: 'Todavía no hay temporadas.',
  // Shown when a season has no name of its own; never sent to the API.
  defaultName: 'Temporada {year}',
  year: 'Año {year}',
  keep: 'Cancelar',
  status: {
    planned: 'Planeada',
    active: 'Activa',
    finished: 'Cerrada',
  },
  yearEnded: {
    board: 'El año {year} ya terminó. Cierra la temporada cuando se jueguen sus partidos pendientes.',
    readOnly: 'El año {year} ya terminó. La directiva cerrará la temporada cuando se jueguen sus partidos pendientes.',
  },
  pagination: {
    label: 'Páginas de temporadas',
    previous: 'Anterior',
    next: 'Siguiente',
    status: 'Página {page} de {pages}',
  },
  actions: {
    create: 'Nueva temporada',
    edit: 'Cambiar nombre',
    activate: 'Activar',
    finish: 'Cerrar temporada',
    delete: 'Eliminar',
  },
  form: {
    createTitle: 'Nueva temporada',
    editTitle: 'Cambiar nombre de la temporada',
    year: 'Año',
    yearHelp: 'Entre {min} y {max}. No se puede cambiar después.',
    fixedYear: 'Año {year} (no se puede cambiar).',
    name: 'Nombre (opcional)',
    nameHelp: 'Hasta {max} caracteres. Sin nombre se muestra «{label}».',
    save: 'Guardar',
    saving: 'Guardando…',
    cancel: 'Cancelar',
    problems: {
      yearRequired: 'Escribe el año de la temporada.',
      yearRange: 'Escribe un año entero entre {min} y {max}.',
      nameMaxLength: 'El nombre puede tener hasta {max} caracteres.',
    },
  },
  confirmFinish: {
    question: '¿Cerrar la «{name}»? Ya no aceptará torneos nuevos y no se puede volver a abrir.',
    confirm: 'Sí, cerrar',
    finishing: 'Cerrando…',
  },
  confirmDelete: {
    question: '¿Eliminar la «{name}»? No se puede deshacer.',
    confirm: 'Sí, eliminar',
    deleting: 'Eliminando…',
  },
  done: {
    created: 'Se creó la «{name}».',
    updated: 'Se guardó la «{name}».',
    activated: 'Se activó la «{name}».',
    finished: 'Se cerró la «{name}».',
    deleted: 'Se eliminó la «{name}».',
  },
};

export type SeasonsMessages = typeof seasonsEs;
