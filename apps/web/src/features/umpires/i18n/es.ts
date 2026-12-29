/** Spanish texts of the umpires feature, merged into the app messages as the `umpires` group. */
export const umpiresEs = {
  description: 'Los árbitros de la liga. Un árbitro se desactiva en lugar de eliminarse.',
  readOnly: 'Puedes consultar los árbitros; solo la directiva puede cambiarlos.',
  loading: 'Cargando los árbitros…',
  retry: 'Intentar de nuevo',
  empty: 'No hay árbitros que mostrar.',
  inactive: 'Inactivo',
  filter: {
    label: 'Mostrar',
    all: 'Todos',
    active: 'Activos',
    inactive: 'Inactivos',
  },
  pagination: {
    label: 'Páginas de árbitros',
    previous: 'Anterior',
    next: 'Siguiente',
    status: 'Página {page} de {pages}',
  },
  actions: {
    create: 'Nuevo árbitro',
    edit: 'Editar',
    deactivate: 'Desactivar',
    reactivate: 'Reactivar',
  },
  form: {
    createTitle: 'Nuevo árbitro',
    editTitle: 'Editar árbitro',
    name: 'Nombre',
    nameHelp: 'Solo el nombre; sin teléfono ni datos personales. Obligatorio, hasta {max} caracteres.',
    save: 'Guardar',
    saving: 'Guardando…',
    cancel: 'Cancelar',
    problems: {
      nameRequired: 'Escribe el nombre del árbitro.',
      nameMaxLength: 'El nombre puede tener hasta {max} caracteres.',
    },
  },
  done: {
    created: 'Se creó el árbitro «{name}».',
    updated: 'Se guardó el árbitro «{name}».',
    deactivated: 'Se desactivó el árbitro «{name}».',
    reactivated: 'Se reactivó el árbitro «{name}».',
  },
};

export type UmpiresMessages = typeof umpiresEs;
