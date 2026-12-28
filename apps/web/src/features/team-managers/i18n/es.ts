/** Spanish texts of the team managers feature, merged into the app messages as the `teamManagers` group. */
export const teamManagersEs = {
  title: 'Managers de {name}',
  titleLoading: 'Managers del equipo',
  back: 'Volver a los equipos',
  description:
    'Los managers ven su equipo en el inicio de la liga. Asigna una cuenta que ya exista; las cuentas las crea el administrador de la plataforma.',
  inactiveTeam: 'El equipo está desactivado: no se le pueden asignar managers. Puedes quitar los que tiene.',
  loading: 'Cargando los managers…',
  retry: 'Intentar de nuevo',
  empty: 'Este equipo aún no tiene managers.',
  emptyActive: 'Este equipo aún no tiene managers. Asigna el primero.',
  assign: 'Asignar manager',
  inactiveAccount: 'Cuenta desactivada',
  since: 'Asignado: {date}',
  remove: 'Quitar',
  confirmRemove: {
    question: '¿Quitar a {name} como manager de {team}? Dejará de ver el equipo en su siguiente acción.',
    confirm: 'Sí, quitar',
    removing: 'Quitando…',
    cancel: 'Cancelar',
  },
  form: {
    title: 'Asignar manager',
    email: 'Correo de la cuenta',
    help: 'El correo exacto con el que la persona inicia sesión.',
    required: 'Escribe el correo de la cuenta.',
    invalid: 'Escribe un correo válido, por ejemplo nombre@dominio.mx.',
    search: 'Buscar',
    searching: 'Buscando la cuenta…',
    valid: 'Cuenta válida: {name}. Puedes asignarla.',
    notValid: 'No hay una cuenta activa con ese correo. No se puede asignar.',
    submit: 'Asignar',
    submitting: 'Asignando…',
    cancel: 'Cancelar',
  },
  errors: {
    USER_NOT_FOUND: 'No hay una cuenta activa con ese correo. Revisa el correo o pide que creen la cuenta.',
    MEMBERSHIP_EXISTS: 'Esa cuenta ya es manager de este equipo.',
    TEAM_INACTIVE: 'El equipo está desactivado. Reactívalo en Equipos para asignarle managers.',
  },
  done: {
    assigned: 'Se asignó a {name} como manager.',
    removed: 'Se quitó a {name} como manager.',
    alreadyRemoved: 'Ese manager ya no estaba asignado. Actualizamos la lista.',
  },
};

export type TeamManagersMessages = typeof teamManagersEs;
