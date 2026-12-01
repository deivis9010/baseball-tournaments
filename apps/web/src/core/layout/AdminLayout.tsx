import './layout.css';

import { Outlet } from 'react-router';

import type { TranslationKey } from '../i18n/types';
import { useTranslation } from '../i18n/use-translation';
import { AppHeader } from './AppHeader';
import { BottomNav } from './BottomNav';
import { MAIN_CONTENT_ID } from './main-content-id';
import type { NavItem } from './nav-item';
import { SkipLink } from './SkipLink';

export interface AdminLayoutProps {
  /** Translation key of the brand text shown in the header. */
  brandKey: TranslationKey;
  /** Path of the administration home, where the brand links to. */
  homePath: string;
  /** Sections of the administration area, in display order. */
  items: readonly NavItem[];
}

/**
 * Layout of the administration area: same structure as the public one, its own navigation names
 * and a visible notice so nobody confuses it with the public site.
 */
// TODO(H6): guard this layout with the session (redirect to sign in when there is none).
export function AdminLayout({ brandKey, homePath, items }: AdminLayoutProps) {
  const { t } = useTranslation();

  return (
    <>
      <SkipLink targetId={MAIN_CONTENT_ID} />
      <AppHeader brandKey={brandKey} homePath={homePath} items={items} navLabelKey="layout.adminNav">
        <p className="admin-notice mb-0 py-2 text-center">{t('layout.adminNotice')}</p>
      </AppHeader>
      <main id={MAIN_CONTENT_ID} tabIndex={-1} className="app-main">
        <Outlet />
      </main>
      <BottomNav items={items} labelKey="layout.adminBottomNav" />
    </>
  );
}
