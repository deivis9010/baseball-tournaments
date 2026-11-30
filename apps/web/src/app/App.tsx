import Container from 'react-bootstrap/Container';

import { LanguageSelector } from '../core/i18n/LanguageSelector';
import { useTranslation } from '../core/i18n/use-translation';

export function App() {
  const { t } = useTranslation();

  return (
    <Container as="main" className="py-4">
      {/* Temporary place: the layouts (Task 8) move the selector to the header. */}
      <LanguageSelector />
      <h1>{t('app.name')}</h1>
      <p className="lead">{t('app.tagline')}</p>
    </Container>
  );
}
