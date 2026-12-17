/** Spanish texts of the venues feature, merged into the app messages as the `venues` group. */
export const venuesEs = {
  description: 'Los estadios donde la liga juega sus partidos. Un estadio se desactiva en lugar de eliminarse.',
  readOnly: 'Puedes consultar los estadios; solo la directiva puede cambiarlos.',
  loading: 'Cargando los estadios…',
  retry: 'Intentar de nuevo',
  empty: 'No hay estadios que mostrar.',
  inactive: 'Inactivo',
  map: 'Ver en el mapa',
  newTab: '(se abre en una pestaña nueva)',
  filter: {
    label: 'Mostrar',
    all: 'Todos',
    active: 'Activos',
    inactive: 'Inactivos',
  },
  pagination: {
    label: 'Páginas de estadios',
    previous: 'Anterior',
    next: 'Siguiente',
    status: 'Página {page} de {pages}',
  },
  actions: {
    create: 'Nuevo estadio',
    edit: 'Editar',
    deactivate: 'Desactivar',
    reactivate: 'Reactivar',
  },
  form: {
    createTitle: 'Nuevo estadio',
    editTitle: 'Editar estadio',
    name: 'Nombre',
    nameHelp: 'Obligatorio, hasta {max} caracteres.',
    address: 'Dirección (opcional)',
    addressHelp: 'Hasta {max} caracteres.',
    locationLegend: 'Ubicación en el mapa (opcional)',
    locationHelp:
      'Las dos coordenadas juntas, en grados decimales. Puedes copiarlas de una app de mapas. Déjalas vacías para quitar la ubicación.',
    latitude: 'Latitud',
    latitudeHelp: 'De {min} a {max}. Por ejemplo: 20.97',
    longitude: 'Longitud',
    longitudeHelp: 'De {min} a {max}. Por ejemplo: -89.62',
    save: 'Guardar',
    saving: 'Guardando…',
    cancel: 'Cancelar',
    problems: {
      nameRequired: 'Escribe el nombre del estadio.',
      nameMaxLength: 'El nombre puede tener hasta {max} caracteres.',
      addressMaxLength: 'La dirección puede tener hasta {max} caracteres.',
      latitudeInvalid: 'Escribe la latitud como un número decimal entre {min} y {max}.',
      longitudeInvalid: 'Escribe la longitud como un número decimal entre {min} y {max}.',
      coordinatesTogether: 'Escribe las dos coordenadas o deja ambas vacías.',
    },
  },
  done: {
    created: 'Se creó el estadio «{name}».',
    updated: 'Se guardó el estadio «{name}».',
    deactivated: 'Se desactivó el estadio «{name}».',
    reactivated: 'Se reactivó el estadio «{name}».',
  },
};

export type VenuesMessages = typeof venuesEs;
