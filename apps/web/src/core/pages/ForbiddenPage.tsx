import Container from 'react-bootstrap/Container';

import type { TranslationKey } from '../i18n/types';
import { useTranslation } from '../i18n/use-translation';
import { useDocumentTitle } from '../routing/use-document-title';
import { ActionLink } from '../ui/ActionButton';

export interface ForbiddenPageProps {
  /** Translation key of the app name, used in the tab title. The app passes it, so core does not import app keys. */
  appNameKey: TranslationKey;
  /** Path the "go home" link points to. */
  homePath?: string;
}

/** Page for a signed-in account without access to a section (403): says so plainly and offers a way out. */
export function ForbiddenPage({ appNameKey, homePath = '/' }: ForbiddenPageProps) {
  const { t } = useTranslation();
  useDocumentTitle(t('pages.forbidden.title'), t(appNameKey));

  return (
    <Container>
      <h1>{t('pages.forbidden.title')}</h1>
      <p>{t('pages.forbidden.description')}</p>
      <ActionLink to={homePath} icon="home" variant="primary">
        {t('pages.forbidden.home')}
      </ActionLink>
    </Container>
  );
}
