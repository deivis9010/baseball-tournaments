import type { MouseEvent } from 'react';

import { useTranslation } from '../i18n/use-translation';

export interface SkipLinkProps {
  /** Id of the element that receives the focus, without `#`. */
  targetId: string;
}

/** First focusable element of every layout: lets keyboard users jump over the header. Visible on focus. */
export function SkipLink({ targetId }: SkipLinkProps) {
  const { t } = useTranslation();

  // Focus is moved explicitly: the router owns the URL, and not every browser moves the focus on a
  // same-page fragment link.
  function handleClick(event: MouseEvent<HTMLAnchorElement>) {
    const target = document.getElementById(targetId);
    if (target) {
      event.preventDefault();
      target.focus();
    }
  }

  return (
    <a href={`#${targetId}`} className="skip-link visually-hidden-focusable" onClick={handleClick}>
      {t('layout.skipToContent')}
    </a>
  );
}
