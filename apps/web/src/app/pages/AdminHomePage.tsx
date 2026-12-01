import Container from 'react-bootstrap/Container';

import { useTranslation } from '../../core/i18n/use-translation';
import { useDocumentTitle } from '../../core/routing/use-document-title';

/** Placeholder of the administration home until the admin features exist. */
export function AdminHomePage() {
  const { t } = useTranslation();
  useDocumentTitle(t('admin.title'), t('app.name'));

  return (
    <Container>
      <h1>{t('admin.title')}</h1>
      <p>{t('admin.description')}</p>
    </Container>
  );
}
