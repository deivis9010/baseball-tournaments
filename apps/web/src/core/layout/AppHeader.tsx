import type { ReactNode } from 'react';
import Container from 'react-bootstrap/Container';
import Nav from 'react-bootstrap/Nav';
import Navbar from 'react-bootstrap/Navbar';
import { Link, NavLink } from 'react-router';

import { LanguageSelector } from '../i18n/LanguageSelector';
import type { TranslationKey } from '../i18n/types';
import { useTranslation } from '../i18n/use-translation';
import type { NavItem } from './nav-item';

export interface AppHeaderProps {
  /** Translation key of the brand text. The app passes it, so core does not import app keys. */
  brandKey: TranslationKey;
  /** Path the brand links to. */
  homePath: string;
  items: readonly NavItem[];
  /** Translation key of the accessible name of the header navigation. */
  navLabelKey: TranslationKey;
  /** Optional controls next to the language selector (for example the sign out button). */
  actions?: ReactNode;
  /** Optional content under the bar, inside the banner (for example the admin area notice). */
  children?: ReactNode;
}

/** Page banner: brand, section links from md up (the bottom bar covers smaller screens) and language. */
export function AppHeader({ brandKey, homePath, items, navLabelKey, actions, children }: AppHeaderProps) {
  const { t } = useTranslation();

  return (
    <header className="app-header">
      {/* The bar is a plain container (Navbar adds role="navigation" to a div unless a role is given):
          the only navigation landmark is the named `Nav` below. */}
      <Navbar as="div" role="none" expand="md" className="app-navbar border-bottom">
        <Container className="gap-2">
          <Navbar.Brand as={Link} to={homePath} className="app-brand">
            {t(brandKey)}
          </Navbar.Brand>
          {items.length > 0 ? (
            <Nav as="nav" aria-label={t(navLabelKey)} className="d-none d-md-flex me-auto">
              {items.map((item) => (
                <Nav.Link key={item.to} as={NavLink} to={item.to} end={item.end} className="app-header-link">
                  {t(item.labelKey)}
                </Nav.Link>
              ))}
            </Nav>
          ) : null}
          <div className="ms-auto d-flex align-items-center gap-2">
            <LanguageSelector />
            {actions}
          </div>
        </Container>
      </Navbar>
      {children}
    </header>
  );
}
