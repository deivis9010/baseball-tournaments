import type { ReactNode } from 'react';

import type { ErrorTextResolver } from '../http/translate-error';
import { ErrorTextContext } from './error-text-context';

export interface ErrorTextProviderProps {
  /** Texts of the domain error codes, composed by the app (core never imports them). */
  resolve: ErrorTextResolver;
  children: ReactNode;
}

/** Gives every `ErrorAlert` (and `useTranslateError`) below it the app's domain error texts. */
export function ErrorTextProvider({ resolve, children }: ErrorTextProviderProps) {
  return <ErrorTextContext value={resolve}>{children}</ErrorTextContext>;
}
