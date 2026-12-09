import Button from 'react-bootstrap/Button';
import Container from 'react-bootstrap/Container';

import { useTranslation } from '../../core/i18n/use-translation';
import { useDocumentTitle } from '../../core/routing/use-document-title';
import { useSession } from '../../core/session/use-session';

/**
 * Placeholder of the password change page (`/account/password`), where an account with
 * `mustChangePassword` is sent. The form comes in the next task; meanwhile the user can sign out
 * (always effective on this device; an unconfirmed logout is reported on the sign in page).
 */
export function AccountPasswordPage() {
  const { t } = useTranslation();
  const { signOut } = useSession();
  useDocumentTitle(t('account.password.title'), t('app.name'));

  return (
    <Container>
      <h1>{t('account.password.title')}</h1>
      <p>{t('account.password.pending')}</p>
      <Button size="lg" variant="outline-primary" onClick={() => void signOut()}>
        {t('session.signOut')}
      </Button>
    </Container>
  );
}
