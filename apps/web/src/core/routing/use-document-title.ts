import { useEffect } from 'react';

/** Separator between the page title and the app name in the browser tab. */
const TITLE_SEPARATOR = ' — ';

/**
 * Sets the browser tab title to `"<page> — <app>"` while the calling page is shown.
 * Callers pass translated texts, so the title follows the language when it changes.
 * The app name is a parameter: core code does not know the app's brand.
 */
export function useDocumentTitle(pageTitle: string, appName: string): void {
  useEffect(() => {
    document.title = `${pageTitle}${TITLE_SEPARATOR}${appName}`;
  }, [pageTitle, appName]);
}
