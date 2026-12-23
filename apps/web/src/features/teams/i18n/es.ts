/** Spanish texts of the teams feature, merged into the app messages as the `teams` group. */
export const teamsEs = {
  description: 'Los equipos de la liga con sus colores. Un equipo se desactiva en lugar de eliminarse.',
  readOnly: 'Puedes consultar los equipos; solo la directiva puede cambiarlos.',
  loading: 'Cargando los equipos…',
  retry: 'Intentar de nuevo',
  empty: 'No hay equipos que mostrar.',
  inactive: 'Inactivo',
  primaryColor: 'Color principal: {color}',
  secondaryColor: 'Color secundario: {color}',
  filter: {
    label: 'Mostrar',
    all: 'Todos',
    active: 'Activos',
    inactive: 'Inactivos',
  },
  pagination: {
    label: 'Páginas de equipos',
    previous: 'Anterior',
    next: 'Siguiente',
    status: 'Página {page} de {pages}',
  },
  actions: {
    create: 'Nuevo equipo',
    edit: 'Editar',
    deactivate: 'Desactivar',
    reactivate: 'Reactivar',
    managers: 'Managers de {name}',
  },
  form: {
    createTitle: 'Nuevo equipo',
    editTitle: 'Editar equipo',
    name: 'Nombre',
    nameHelp: 'Obligatorio, hasta {max} caracteres.',
    slug: 'Identificador',
    slugHelp: 'Para direcciones web: minúsculas, números y guiones, de 2 a 60 caracteres. Por ejemplo: leones-centro.',
    primary: 'Color principal',
    primaryPicker: 'Elegir el color principal',
    secondary: 'Color secundario (opcional)',
    secondaryPicker: 'Elegir el color secundario',
    colorHelp: 'Elige el color o escríbelo como #rrggbb, por ejemplo #1a2b3c.',
    secondaryHelp: 'Elige el color o escríbelo como #rrggbb. Déjalo vacío si el equipo no tiene.',
    save: 'Guardar',
    saving: 'Guardando…',
    cancel: 'Cancelar',
    problems: {
      nameRequired: 'Escribe el nombre del equipo.',
      nameMaxLength: 'El nombre puede tener hasta {max} caracteres.',
      slugRequired: 'Escribe el identificador del equipo.',
      slugPattern:
        'Usa de 2 a 60 minúsculas sin acentos, números y guiones, sin guion al inicio ni al final. Por ejemplo: leones-centro.',
      colorRequired: 'Elige el color principal.',
      colorPattern: 'Escribe el color como # y seis dígitos hexadecimales, por ejemplo #1a2b3c.',
    },
  },
  done: {
    created: 'Se creó el equipo «{name}».',
    updated: 'Se guardó el equipo «{name}».',
    deactivated: 'Se desactivó el equipo «{name}».',
    reactivated: 'Se reactivó el equipo «{name}».',
  },
};

export type TeamsMessages = typeof teamsEs;
