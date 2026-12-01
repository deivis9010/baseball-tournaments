/** Languages the UI supports. The first one is the default. */
export const SUPPORTED_LOCALES = ['es', 'en'] as const;

export type Locale = (typeof SUPPORTED_LOCALES)[number];

export const DEFAULT_LOCALE: Locale = 'es';

/** Narrows any value (for example one read from storage) to a supported locale. */
export function isLocale(value: unknown): value is Locale {
  return SUPPORTED_LOCALES.some((locale) => locale === value);
}

/** A nested object of translated texts. Leaves are strings; `{name}` marks a parameter. */
export interface MessageTree {
  readonly [key: string]: string | MessageTree;
}

/** Values that can replace a `{name}` placeholder. They are rendered as plain text. */
export type TranslationParams = Readonly<Record<string, string | number>>;

/**
 * The app registers its composed messages here with module augmentation, so `t()` is typed
 * without core importing app code:
 *
 * declare module '../core/i18n/types' { interface I18nRegister { messages: Messages } }
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- filled by module augmentation.
export interface I18nRegister {}

/** The messages type the app registered, or a plain tree when none is registered. */
export type RegisteredMessages = I18nRegister extends { messages: infer M extends MessageTree } ? M : MessageTree;

/** Dot paths to the string leaves of a message tree: `{ a: { b: 'x' } }` gives `'a.b'`. */
export type LeafPaths<T> = {
  [K in keyof T & string]: T[K] extends string ? K : `${K}.${LeafPaths<T[K]>}`;
}[keyof T & string];

/** A key accepted by `t()`. Any string until the app registers its messages. */
export type TranslationKey = I18nRegister extends { messages: infer M extends MessageTree } ? LeafPaths<M> : string;

export type TranslateFunction = (key: TranslationKey, params?: TranslationParams) => string;
