import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router';

export interface FocusOnNavigateProps {
  /** Id of the element that holds the page content (the layouts' `main`), without `#`. */
  targetId: string;
}

/**
 * After a client-side navigation, moves the focus to the page `h1` (or to the content container
 * when the page has none), so screen reader and keyboard users start on the new page instead of
 * on the link they followed. It does nothing on the first load: the browser already starts there.
 * Only path changes count; a change in the query string (for example a filter) keeps the focus.
 */
export function FocusOnNavigate({ targetId }: FocusOnNavigateProps) {
  const { pathname } = useLocation();
  // Comparing paths (instead of a "first render" flag) also keeps StrictMode's repeated effects
  // from moving the focus on load.
  const previousPathname = useRef(pathname);

  useEffect(() => {
    if (previousPathname.current === pathname) {
      return;
    }
    previousPathname.current = pathname;

    const container = document.getElementById(targetId);
    const target = container?.querySelector('h1') ?? container;
    if (!target) {
      return;
    }
    // A heading is not focusable by default; -1 makes it focusable by script only, not by Tab.
    if (!target.hasAttribute('tabindex')) {
      target.setAttribute('tabindex', '-1');
    }
    target.focus();
  }, [pathname, targetId]);

  return null;
}
