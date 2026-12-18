import Container from 'react-bootstrap/Container';

import type { TranslationKey } from '../i18n/types';
import { useTranslation } from '../i18n/use-translation';
import { useDocumentTitle } from '../routing/use-document-title';
import { ActionLink } from '../ui/ActionButton';

export interface NotFoundPageProps {
  /** Translation key of the app name, used in the tab title. The app passes it, so core does not import app keys. */
  appNameKey: TranslationKey;
  /** Path the "go home" link points to. */
  homePath?: string;
  /** Translation key of the "go home" link text, to match `homePath` when it is not the site home. */
  homeLabelKey?: TranslationKey;
}

/** Page for an address that matches no route: says so plainly and offers the way back home. */
export function NotFoundPage({ appNameKey, homePath = '/', homeLabelKey = 'pages.notFound.home' }: NotFoundPageProps) {
  const { t } = useTranslation();
  useDocumentTitle(t('pages.notFound.title'), t(appNameKey));

  return (
    <Container>
      <h1>{t('pages.notFound.title')}</h1>
      <p>{t('pages.notFound.description')}</p>
      <ActionLink to={homePath} icon="home" variant="primary">
        {t(homeLabelKey)}
      </ActionLink>
    </Container>
  );
}
