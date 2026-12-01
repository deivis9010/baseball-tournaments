import type { ReactNode } from 'react';

import type { TranslationKey } from '../i18n/types';

/**
 * A navigation entry. The app builds the list (core does not know its sections) and the layouts
 * render it in the header (md and up) and in the bottom bar (below md).
 */
export interface NavItem {
  /** Route path the link goes to. */
  readonly to: string;
  /** Translation key of the visible link text. */
  readonly labelKey: TranslationKey;
  /** Decorative icon shown in the bottom bar (for example an inline SVG). It is hidden from screen readers. */
  readonly icon: ReactNode;
  /** Active only on the exact path, not on its children (useful for the home route `/`). */
  readonly end?: boolean;
}
