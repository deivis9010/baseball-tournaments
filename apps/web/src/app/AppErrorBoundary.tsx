import type { ReactNode } from 'react';
import Container from 'react-bootstrap/Container';

import { useTranslation } from '../core/i18n/use-translation';
import { useDocumentTitle } from '../core/routing/use-document-title';
import { MAIN_CONTENT_ID } from '../core/layout/main-content-id';
import { ActionButton } from '../core/ui/ActionButton';
import { ActionIcon } from '../core/ui/ActionIcon';

export interface AppErrorBoundaryProps {
  /**
   * True when it replaces the whole page (a layout failed), so it brings its own `main` landmark.
   * False when it renders inside a layout, whose `main` already wraps it.
   */
  standalone?: boolean;
}

function reloadPage() {
  window.location.reload();
}

/**
 * Route error boundary. It shows a generic translated text and two ways out; it never shows the
 * error message or the stack (they can reveal internals). React still reports the error to the
 * console in development.
 */
export function AppErrorBoundary({ standalone = false }: AppErrorBoundaryProps) {
  const { t } = useTranslation();
  useDocumentTitle(t('pages.error.title'), t('app.name'));

  const content: ReactNode = (
    <Container>
      <h1>{t('pages.error.title')}</h1>
      <p>{t('pages.error.description')}</p>
      <div className="d-flex flex-wrap gap-2">
        <ActionButton icon="refresh" variant="primary" onClick={reloadPage}>
          {t('pages.error.reload')}
        </ActionButton>
        {/* A plain link (full page load) instead of a router link: it also resets the app state
            that may have caused the failure. Not `Button as="a"`, which would announce it as a button. */}
        <a href="/" className="btn btn-lg btn-outline-primary action-button">
          <ActionIcon name="home" />
          <span>{t('pages.error.home')}</span>
        </a>
      </div>
    </Container>
  );

  return standalone ? (
    <main id={MAIN_CONTENT_ID} tabIndex={-1} className="app-main py-3">
      {content}
    </main>
  ) : (
    content
  );
}
