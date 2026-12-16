/** Spanish texts of the categories feature, merged into the app messages as the `categories` group. */
export const categoriesEs = {
  description:
    'Las categorías de la liga, por ejemplo Aluminio o Madera. Una categoría que usa un torneo se desactiva en lugar de eliminarse.',
  readOnly: 'Puedes consultar las categorías; solo la directiva puede cambiarlas.',
  loading: 'Cargando las categorías…',
  retry: 'Intentar de nuevo',
  empty: 'No hay categorías que mostrar.',
  inactive: 'Inactiva',
  filter: {
    label: 'Mostrar',
    all: 'Todas',
    active: 'Activas',
    inactive: 'Inactivas',
  },
  pagination: {
    label: 'Páginas de categorías',
    previous: 'Anterior',
    next: 'Siguiente',
    status: 'Página {page} de {pages}',
  },
  actions: {
    create: 'Nueva categoría',
    edit: 'Editar',
    deactivate: 'Desactivar',
    reactivate: 'Reactivar',
    delete: 'Eliminar',
  },
  form: {
    createTitle: 'Nueva categoría',
    editTitle: 'Editar categoría',
    name: 'Nombre',
    nameHelp: 'Obligatorio, hasta {max} caracteres.',
    slug: 'Identificador (opcional)',
    slugHelp: 'Para direcciones web: minúsculas, números y guiones, de 2 a 60 caracteres. Por ejemplo: aluminio-2027.',
    description: 'Descripción (opcional)',
    descriptionHelp: 'Hasta {max} caracteres.',
    save: 'Guardar',
    saving: 'Guardando…',
    cancel: 'Cancelar',
    problems: {
      nameRequired: 'Escribe el nombre de la categoría.',
      nameMaxLength: 'El nombre puede tener hasta {max} caracteres.',
      slugPattern:
        'Usa de 2 a 60 minúsculas sin acentos, números y guiones, sin guion al inicio ni al final. Por ejemplo: aluminio-2027.',
      descriptionMaxLength: 'La descripción puede tener hasta {max} caracteres.',
    },
  },
  confirmDelete: {
    question: '¿Eliminar la categoría «{name}»? No se puede deshacer.',
    confirm: 'Sí, eliminar',
    deleting: 'Eliminando…',
    deactivateInstead: 'Desactivarla',
    deactivating: 'Desactivando…',
    cancel: 'Cancelar',
  },
  done: {
    created: 'Se creó la categoría «{name}».',
    updated: 'Se guardó la categoría «{name}».',
    deactivated: 'Se desactivó la categoría «{name}».',
    reactivated: 'Se reactivó la categoría «{name}».',
    deleted: 'Se eliminó la categoría «{name}».',
  },
};

export type CategoriesMessages = typeof categoriesEs;
