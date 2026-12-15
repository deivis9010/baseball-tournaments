import { createContext } from 'react';

import type { ErrorTextResolver } from '../http/translate-error';

/**
 * The app's resolver of domain error texts, provided by `ErrorTextProvider`. `null` when the app
 * provides none: then only core codes have a text. Read it with `useTranslateError`.
 */
export const ErrorTextContext = createContext<ErrorTextResolver | null>(null);
