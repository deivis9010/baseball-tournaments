/** Spanish texts of the league roles feature, merged into the app messages as the `leagueRoles` group. */
export const leagueRolesEs = {
  title: 'Roles de la liga',
  back: 'Volver a la liga',
  description: 'Quién forma la directiva y quién anota los juegos en esta liga.',
  managers: 'Los managers se asignan en cada equipo.',
  managersLink: 'Ir a Equipos',
  loading: 'Cargando los roles…',
  retry: 'Intentar de nuevo',
  inactiveAccount: 'Cuenta desactivada',
  groups: {
    board: 'Directiva',
    scorer: 'Anotadores',
  },
  empty: {
    board: 'Esta liga aún no tiene directivos.',
    scorer: 'Esta liga aún no tiene anotadores.',
  },
  assign: 'Asignar rol',
  remove: 'Quitar',
  removeFor: 'Quitar {role} a {name}',
  confirmRemove: {
    question: '¿Quitar el rol {role} a {name}? Dejará de poder usarlo de inmediato.',
    lastBoard:
      'Es el último directivo de la liga: nadie de la liga podrá administrar sus equipos y torneos hasta que asignes otro.',
    confirm: 'Confirmar',
    removing: 'Quitando…',
    cancel: 'Cancelar',
  },
  form: {
    title: 'Asignar un rol',
    search: 'Correo de la cuenta',
    searchHelp: 'Escribe el inicio del correo y pulsa Buscar. La persona ya debe tener una cuenta.',
    searchSubmit: 'Buscar',
    searching: 'Buscando cuentas…',
    noResults: 'Ninguna cuenta tiene un correo que empiece así. Revisa la búsqueda.',
    found: 'Encontramos {count} cuentas.',
    moreResults: 'Solo se muestran las primeras {count}. Escribe más del correo para acotar.',
    accounts: 'Cuenta',
    accountRequired: 'Busca y elige una cuenta activa.',
    role: 'Rol',
    roleRequired: 'Elige un rol.',
    submit: 'Asignar',
    submitting: 'Asignando…',
    cancel: 'Cancelar',
    // Keys of the API constraints on `role` (`details.fields[].constraints`).
    constraints: {
      isOrganizationRole: 'Ese rol no existe en la liga. Elige Directivo o Anotador.',
    },
  },
  done: {
    assigned: '{name} ahora tiene el rol {role} en la liga. Lo verá la próxima vez que inicie sesión.',
    removed:
      'Se quitó el rol {role} a {name}. Ya no puede usarlo; si tiene la app abierta, la verá al día en su próximo inicio de sesión.',
    alreadyRemoved: '{name} ya no tenía el rol {role}. Actualizamos la lista.',
  },
  errors: {
    MEMBERSHIP_EXISTS: 'Esa cuenta ya tiene ese rol en la liga.',
    USER_NOT_FOUND: 'No encontramos esa cuenta. Búscala de nuevo.',
    USER_INACTIVE: 'Esa cuenta está desactivada. Reactívala en Cuentas antes de darle un rol.',
  },
  card: {
    title: 'Roles de la liga',
    description: 'La directiva y los anotadores, con su cuenta.',
  },
};

export type LeagueRolesMessages = typeof leagueRolesEs;
