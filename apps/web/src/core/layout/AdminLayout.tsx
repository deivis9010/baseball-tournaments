import './layout.css';

import { Outlet } from 'react-router';

import type { TranslationKey } from '../i18n/types';
import { useTranslation } from '../i18n/use-translation';
import { useSession } from '../session/use-session';
import { AppHeader } from './AppHeader';
import { BottomNav } from './BottomNav';
import { MAIN_CONTENT_ID } from './main-content-id';
import type { NavItem } from './nav-item';
import { SkipLink } from './SkipLink';
import { ActionButton } from '../ui/ActionButton';

export interface AdminLayoutProps {
  /** Translation key of the brand text shown in the header. */
  brandKey: TranslationKey;
  /** Path of the administration home, where the brand links to. */
  homePath: string;
  /** Sections of the administration area, in display order. */
  items: readonly NavItem[];
}

/**
 * Sign out button, shown only with a session. Sign out always ends the session on this device; if the
 * API does not confirm it, the sign in page (where the route guard sends the user) says so.
 */
function SignOutButton() {
  const { t } = useTranslation();
  const { state, signOut } = useSession();

  if (state.status !== 'authenticated') {
    return null;
  }

  return (
    <ActionButton icon="logout" className="app-header-action" onClick={() => void signOut()}>
      {t('session.signOut')}
    </ActionButton>
  );
}

/**
 * Layout of the administration area: same structure as the public one, its own navigation names,
 * a visible notice so nobody confuses it with the public site, and the sign out button. The routes
 * inside it are guarded by `RequireSession`, which the app places around them.
 */
export function AdminLayout({ brandKey, homePath, items }: AdminLayoutProps) {
  const { t } = useTranslation();

  return (
    <>
      <SkipLink targetId={MAIN_CONTENT_ID} />
      <AppHeader
        brandKey={brandKey}
        homePath={homePath}
        items={items}
        navLabelKey="layout.adminNav"
        actions={<SignOutButton />}
      >
        <p className="admin-notice mb-0 py-2 text-center">{t('layout.adminNotice')}</p>
      </AppHeader>
      <main id={MAIN_CONTENT_ID} tabIndex={-1} className="app-main">
        <Outlet />
      </main>
      <BottomNav items={items} labelKey="layout.adminBottomNav" />
    </>
  );
}
