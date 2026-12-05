import type { WebErrorCode } from '../../http/error-codes';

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
  pages: {
    notFound: {
      title: 'Página no encontrada',
      description: 'La página que buscas no existe o cambió de dirección.',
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
    NETWORK_ERROR: 'No hay conexión con el servidor. Revisa tu conexión a internet e inténtalo de nuevo.',
    UNEXPECTED_RESPONSE: 'El servidor respondió de forma inesperada. Inténtalo de nuevo más tarde.',
    UNKNOWN: 'Ocurrió un error inesperado. Inténtalo de nuevo.',
    reference: 'Referencia: {id}',
  } satisfies ErrorTexts,
};

export type CoreMessages = typeof coreEs;
