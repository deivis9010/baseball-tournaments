import type { PlatformRole } from '@baseball-tournaments/contracts/core';

import type { WebErrorCode } from '../../http/error-codes';

/** Names of the platform roles: one per role of the contracts. */
type PlatformRoleNames = Readonly<Record<PlatformRole, string>>;

/** Keys of the `errors` group: one text per known code, the generic fallback and the support reference. */
type ErrorTexts = Readonly<Record<WebErrorCode | 'UNKNOWN' | 'reference', string>>;

/** Generic (core) texts in Spanish. This object defines the shape every core locale must have. */
export const coreEs = {
  language: {
    label: 'Idioma',
    // Language names are written in their own language, so they are the same in every locale.
    names: {
      es: 'Español',
      en: 'English',
    },
  },
  layout: {
    skipToContent: 'Saltar al contenido',
    publicNav: 'Navegación principal',
    publicBottomNav: 'Accesos rápidos',
    adminNav: 'Navegación de administración',
    adminBottomNav: 'Accesos rápidos de administración',
    adminNotice: 'Área de administración',
  },
  session: {
    loading: 'Cargando tu sesión…',
    retry: 'Intentar de nuevo',
    signOut: 'Cerrar sesión',
  },
  auth: {
    signIn: {
      title: 'Iniciar sesión',
      email: 'Correo electrónico',
      password: 'Contraseña',
      submit: 'Iniciar sesión',
      submitting: 'Iniciando sesión…',
      emailRequired: 'Escribe tu correo electrónico.',
      passwordRequired: 'Escribe tu contraseña.',
      expired: 'Tu sesión expiró. Inicia sesión de nuevo para continuar.',
      passwordReset: 'Tu contraseña se guardó. Inicia sesión con la contraseña nueva.',
    },
    account: {
      title: 'Mi cuenta',
      email: 'Correo electrónico',
      name: 'Nombre',
      noName: 'Sin nombre',
      platformRoles: 'Roles de la plataforma',
      organizations: 'Ligas',
      noOrganizations: 'Tu cuenta no tiene roles en ninguna liga.',
      unknownRole: 'Rol no reconocido ({role})',
      changePassword: 'Cambiar contraseña',
      passwordChanged: 'Tu contraseña se cambió. Cerramos tus sesiones en los demás dispositivos.',
      // `satisfies` makes a platform role without a name (or an extra key) fail typecheck.
      platformRoleNames: {
        superAdmin: 'Superadministrador',
      } satisfies PlatformRoleNames,
    },
    password: {
      newPassword: 'Contraseña nueva',
      confirmPassword: 'Confirma la contraseña nueva',
      help: 'Usa entre {min} y {max} caracteres. Una frase larga que recuerdes fácilmente es una buena opción.',
      newRequired: 'Escribe la contraseña nueva.',
      confirmRequired: 'Escribe otra vez la contraseña nueva.',
      mismatch: 'Las contraseñas no coinciden.',
      // Keys of the API constraints on `newPassword` (`details.fields[].constraints`).
      constraints: {
        minLength: 'La contraseña debe tener al menos {min} caracteres.',
        maxLength: 'La contraseña debe tener como máximo {max} caracteres.',
        differsFromEmail: 'La contraseña no puede ser tu correo electrónico.',
        differsFromCurrent: 'La contraseña nueva debe ser distinta de la actual.',
      },
    },
    changePassword: {
      title: 'Cambiar contraseña',
      required: 'Debes cambiar tu contraseña antes de continuar.',
      currentPassword: 'Contraseña actual',
      currentRequired: 'Escribe tu contraseña actual.',
      submit: 'Guardar contraseña',
      submitting: 'Guardando…',
      cancel: 'Volver a mi cuenta',
    },
    resetPassword: {
      title: 'Crear contraseña',
      intro: 'Escribe la contraseña con la que iniciarás sesión.',
      submit: 'Guardar contraseña',
      submitting: 'Guardando…',
      missingToken:
        'Este enlace está incompleto. Abre el enlace completo que recibiste o pide uno nuevo a quien administra la plataforma.',
      goToSignIn: 'Ir a iniciar sesión',
    },
  },
  accounts: {
    title: 'Cuentas',
    description: 'Las cuentas que pueden iniciar sesión en la plataforma, ordenadas por correo.',
    loading: 'Cargando las cuentas…',
    retry: 'Intentar de nuevo',
    empty: 'Aún no hay cuentas en la plataforma.',
    active: 'Activa',
    inactive: 'Desactivada',
    search: {
      label: 'Buscar por correo',
      help: 'Escribe al menos 3 letras del inicio del correo, por ejemplo «ana». La lista se filtra mientras escribes.',
      clear: 'Ver todas',
      results: 'Cuentas cuyo correo empieza con «{query}»: {total}',
      noResults: 'Ninguna cuenta tiene un correo que empiece con «{query}».',
    },
    pagination: {
      label: 'Páginas de cuentas',
      previous: 'Anterior',
      next: 'Siguiente',
      status: 'Página {page} de {pages}',
    },
    create: {
      open: 'Nueva cuenta',
      title: 'Nueva cuenta',
      email: 'Correo',
      emailHelp: 'La persona inicia sesión con él. Ella pondrá su contraseña con el enlace de invitación.',
      displayName: 'Nombre para mostrar (opcional)',
      displayNameHelp: 'Cómo se ve la cuenta en las listas. Hasta {max} caracteres.',
      submit: 'Crear cuenta',
      submitting: 'Creando…',
      cancel: 'Cancelar',
      problems: {
        emailRequired: 'Escribe el correo.',
        emailInvalid: 'Escribe un correo válido, por ejemplo nombre@example.com.',
        emailMaxLength: 'El correo puede tener hasta {max} caracteres.',
        displayNameMaxLength: 'El nombre para mostrar puede tener hasta {max} caracteres.',
      },
    },
    link: {
      title: 'Enlace de invitación para {name}',
      description:
        'La cuenta se creó. Envía este enlace para que la persona ponga su contraseña. Solo se muestra ahora.',
      warning:
        'Quien tenga este enlace puede poner la contraseña de la cuenta. Envíalo solo a esa persona, por un canal privado.',
      label: 'Enlace de invitación',
      expires: 'Funciona una sola vez, hasta el {date}.',
      copy: 'Copiar enlace',
      copied: 'Enlace copiado.',
      copyByHand: 'No se pudo copiar el enlace. Está seleccionado: cópialo a mano.',
      done: 'Listo',
    },
    newLink: {
      action: 'Nuevo enlace',
      actionFor: 'Nuevo enlace para {name}',
      question:
        '¿Crear un nuevo enlace de contraseña para {name}? Los enlaces creados antes para esta cuenta dejarán de funcionar.',
      confirm: 'Crear enlace',
      creating: 'Creando…',
      cancel: 'Cancelar',
      title: 'Nuevo enlace para {name}',
      description:
        'Envía este enlace para que la persona ponga una contraseña nueva. Los enlaces creados antes ya no funcionan. Solo se muestra ahora.',
      label: 'Enlace de contraseña',
      notFound: 'Esa cuenta ya no existe, así que no se creó ningún enlace. La lista se cargó de nuevo.',
      inactive: 'Esa cuenta está desactivada, así que no se creó ningún enlace. La lista se cargó de nuevo.',
    },
    status: {
      deactivate: 'Desactivar',
      deactivateFor: 'Desactivar a {name}',
      reactivate: 'Reactivar',
      reactivateFor: 'Reactivar a {name}',
      deactivateQuestion:
        '¿Desactivar a {name}? Se cerrarán todas sus sesiones y sus enlaces de contraseña dejarán de funcionar.',
      deactivateSelfQuestion:
        '¿Desactivar tu propia cuenta? Se cerrarán todas tus sesiones, también esta: saldrás de la plataforma ahora. Tus enlaces de contraseña dejarán de funcionar.',
      confirm: 'Desactivar',
      deactivating: 'Desactivando…',
      reactivating: 'Reactivando…',
      cancel: 'Cancelar',
      deactivated: 'Cuenta de {name} desactivada. Se cerraron sus sesiones y sus enlaces ya no funcionan.',
      reactivated:
        'La cuenta de {name} está activa de nuevo. Sus sesiones y enlaces anteriores no vuelven: si la persona aún no ha puesto una contraseña, envíale un enlace nuevo.',
      notFound: 'Esa cuenta ya no existe, así que no se cambió nada. La lista se cargó de nuevo.',
    },
    card: {
      title: 'Cuentas',
      description: 'Consulta y busca las cuentas que pueden iniciar sesión.',
    },
  },
  // The platform calls its organizations "ligas" everywhere in the UI (product decision); the code and
  // the keys keep the generic name. A template for another domain rewords only these values.
  organizations: {
    title: 'Ligas',
    description: 'Todas las ligas de la plataforma. Crea una nueva o cambia el nombre y el identificador de una.',
    loading: 'Cargando las ligas…',
    retry: 'Intentar de nuevo',
    empty: 'Aún no hay ligas en la plataforma.',
    inactive: 'Inactiva',
    create: {
      open: 'Nueva liga',
    },
    edit: {
      action: 'Editar',
      actionFor: 'Editar {name}',
    },
    open: 'Ir a la liga',
    openFor: 'Ir a la liga {name}',
    form: {
      createTitle: 'Nueva liga',
      editTitle: 'Editar liga',
      name: 'Nombre',
      nameHelp: 'El nombre con el que se ve la liga. Hasta {max} caracteres.',
      slug: 'Identificador',
      slugHelp:
        'De {min} a {max} caracteres: letras minúsculas sin acentos, números y guiones, por ejemplo «liga-norte». Las mayúsculas se cambian a minúsculas al escribir.',
      slugChangeWarning:
        'El identificador forma parte de las direcciones de la liga. Si lo cambias, las direcciones con el identificador anterior dejan de funcionar.',
      create: 'Crear liga',
      creating: 'Creando…',
      save: 'Guardar cambios',
      saving: 'Guardando…',
      cancel: 'Cancelar',
      problems: {
        nameRequired: 'Escribe el nombre de la liga.',
        nameMaxLength: 'El nombre debe tener como máximo {max} caracteres.',
        slugRequired: 'Escribe el identificador de la liga.',
        slugMinLength: 'El identificador debe tener al menos {min} caracteres.',
        slugMaxLength: 'El identificador debe tener como máximo {max} caracteres.',
        slugPattern: 'Usa solo letras minúsculas sin acentos, números y guiones entre ellos.',
        slugTaken: 'Ya existe una liga con ese identificador. Elige otro.',
      },
    },
    done: {
      created: 'Se creó la liga {name}.',
      updated: 'Se guardó la liga {name}.',
    },
    card: {
      title: 'Ligas',
      description: 'Crea ligas y cambia su nombre o su identificador.',
    },
  },
  pages: {
    notFound: {
      title: 'Página no encontrada',
      description: 'La página que buscas no existe o cambió de dirección.',
      home: 'Ir al inicio',
    },
    forbidden: {
      title: 'Sin acceso',
      description:
        'Tu cuenta no tiene permiso para ver esta sección. Si crees que es un error, pide acceso a quien administra la plataforma.',
      home: 'Ir al inicio',
    },
    error: {
      title: 'Algo salió mal',
      description: 'No pudimos mostrar esta página. Recárgala o vuelve al inicio.',
      reload: 'Recargar la página',
      home: 'Ir al inicio',
    },
  },
  // `satisfies` makes a code of `WEB_ERROR_CODES` without a text (or an extra key) fail typecheck.
  errors: {
    INTERNAL_ERROR: 'Algo salió mal. Inténtalo de nuevo en unos minutos.',
    VALIDATION_FAILED: 'Algunos datos no son válidos. Revísalos e inténtalo de nuevo.',
    REQUEST_MALFORMED: 'No pudimos procesar la solicitud. Recarga la página e inténtalo de nuevo.',
    REQUEST_REJECTED: 'No pudimos completar la solicitud. Inténtalo de nuevo.',
    UNAUTHENTICATED: 'Tu sesión expiró. Inicia sesión de nuevo.',
    FORBIDDEN: 'No tienes permiso para hacer esto.',
    CONFLICT: 'Los datos cambiaron o ya existen. Recarga la página e inténtalo de nuevo.',
    ROUTE_NOT_FOUND: 'No encontramos lo que buscas. Vuelve al inicio.',
    PAYLOAD_TOO_LARGE: 'La información enviada es demasiado grande. Reduce el tamaño e inténtalo de nuevo.',
    RATE_LIMIT_EXCEEDED: 'Demasiadas solicitudes. Espera un momento e inténtalo de nuevo.',
    SERVICE_UNAVAILABLE: 'El servicio no está disponible por ahora. Inténtalo de nuevo más tarde.',
    EXAMPLE_NOT_FOUND: 'No encontramos el ejemplo. Es posible que se haya eliminado.',
    EXAMPLE_NAME_TAKEN: 'Ya existe un ejemplo con ese nombre. Elige otro.',
    INVALID_CREDENTIALS:
      'El correo o la contraseña no son correctos, o la cuenta está bloqueada temporalmente. Revisa tus datos o espera unos minutos e inténtalo de nuevo.',
    CSRF_CHECK_FAILED: 'No pudimos verificar la solicitud. Recarga la página e inténtalo de nuevo.',
    CURRENT_PASSWORD_INCORRECT: 'La contraseña actual no es correcta.',
    PASSWORD_CHANGE_REQUIRED: 'Debes cambiar tu contraseña antes de continuar.',
    PASSWORD_CHANGE_CONFLICT:
      'Tu contraseña se cambió al mismo tiempo desde otro lugar. Vuelve a iniciar sesión y revísala antes de intentarlo otra vez.',
    PASSWORD_SETUP_TOKEN_INVALID:
      'El enlace para crear la contraseña no es válido, ya se usó o expiró. Pide uno nuevo a quien administra la plataforma.',
    USER_NOT_FOUND: 'No encontramos al usuario. Es posible que se haya eliminado.',
    USER_EMAIL_TAKEN: 'Ya existe un usuario con ese correo. Usa otro.',
    LAST_SUPER_ADMIN: 'No puedes desactivar al último superadministrador activo. Activa o nombra otro primero.',
    USER_INACTIVE: 'Esa cuenta está desactivada. Reactívala antes de crear un enlace.',
    ORGANIZATION_NOT_FOUND: 'No encontramos la liga. Es posible que se haya eliminado.',
    ORGANIZATION_SLUG_TAKEN: 'Ya existe una liga con ese identificador. Elige otro.',
    MEMBERSHIP_NOT_FOUND: 'No encontramos ese rol en la liga. Es posible que se haya quitado.',
    MEMBERSHIP_EXISTS: 'El usuario ya tiene ese rol en la liga.',
    NETWORK_ERROR: 'No hay conexión con el servidor. Revisa tu conexión a internet e inténtalo de nuevo.',
    UNEXPECTED_RESPONSE: 'El servidor respondió de forma inesperada. Inténtalo de nuevo más tarde.',
    LOGOUT_UNCONFIRMED:
      'Cerramos tu sesión en este dispositivo, pero no pudimos confirmarlo con el servidor. Lo intentaremos de nuevo la próxima vez que abras la aplicación en esta pestaña.',
    UNKNOWN: 'Ocurrió un error inesperado. Inténtalo de nuevo.',
    reference: 'Referencia: {id}',
  } satisfies ErrorTexts,
};

export type CoreMessages = typeof coreEs;
