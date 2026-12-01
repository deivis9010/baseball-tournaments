import './layout.css';

import { Outlet } from 'react-router';

import type { TranslationKey } from '../i18n/types';
import { AppHeader } from './AppHeader';
import { BottomNav } from './BottomNav';
import { MAIN_CONTENT_ID } from './main-content-id';
import type { NavItem } from './nav-item';
import { SkipLink } from './SkipLink';

export interface PublicLayoutProps {
  /** Translation key of the brand text shown in the header. */
  brandKey: TranslationKey;
  /** Sections of the public site, in display order. */
  items: readonly NavItem[];
}

/** Layout of the public pages: skip link, header, routed content and the bottom bar on phones. */
export function PublicLayout({ brandKey, items }: PublicLayoutProps) {
  return (
    <>
      <SkipLink targetId={MAIN_CONTENT_ID} />
      <AppHeader brandKey={brandKey} homePath="/" items={items} navLabelKey="layout.publicNav" />
      <main id={MAIN_CONTENT_ID} tabIndex={-1} className="app-main">
        <Outlet />
      </main>
      <BottomNav items={items} labelKey="layout.publicBottomNav" />
    </>
  );
}
