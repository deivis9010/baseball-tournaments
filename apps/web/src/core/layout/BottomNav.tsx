import Nav from 'react-bootstrap/Nav';
import { NavLink } from 'react-router';

import type { TranslationKey } from '../i18n/types';
import { useTranslation } from '../i18n/use-translation';
import type { NavItem } from './nav-item';

export interface BottomNavProps {
  items: readonly NavItem[];
  /** Translation key of the accessible name of the bar. */
  labelKey: TranslationKey;
}

/** Tab bar fixed at the bottom on phones (hidden from md up, where the header shows the links). */
export function BottomNav({ items, labelKey }: BottomNavProps) {
  const { t } = useTranslation();

  if (items.length === 0) {
    return null;
  }

  return (
    <nav aria-label={t(labelKey)} className="bottom-nav fixed-bottom d-md-none">
      <Nav as="ul" justify className="flex-nowrap">
        {items.map((item) => (
          <Nav.Item as="li" key={item.to}>
            <Nav.Link as={NavLink} to={item.to} end={item.end} className="bottom-nav-link">
              <span className="bottom-nav-icon" aria-hidden="true">
                {item.icon}
              </span>
              <span>{t(item.labelKey)}</span>
            </Nav.Link>
          </Nav.Item>
        ))}
      </Nav>
    </nav>
  );
}
