import { useEffect, useRef } from 'react';

import { ActionButton } from './ActionButton';

export interface ListPaginationProps {
  /** 1-based page shown now. */
  page: number;
  /** Number of pages, at least 1. */
  pages: number;
  onPageChange: (page: number) => void;
  /** The page is loading: the buttons keep the focus but do nothing, so a second press skips no page. */
  busy?: boolean;
  /** Translated texts: the name of the landmark, "page x of y" and the two buttons. */
  label: string;
  status: string;
  previousLabel: string;
  nextLabel: string;
}

/**
 * "Previous / next" of a paged list. It renders nothing for a single page, but stays on an empty later
 * page (the list shrank meanwhile), so there is always a way back.
 *
 * Keep it mounted while a page loads (`busy`), so the pressed button keeps the focus. When that button
 * is disabled because it reached the first or last page, the focus moves to "page x of y", next to the
 * other button, instead of being lost.
 */
export function ListPagination({
  page,
  pages,
  onPageChange,
  busy = false,
  label,
  status,
  previousLabel,
  nextLabel,
}: ListPaginationProps) {
  const statusRef = useRef<HTMLSpanElement>(null);
  /** The button pressed last, to know whether the focus was on it when it got disabled. */
  const pressedRef = useRef<HTMLButtonElement | null>(null);
  const isFirst = page <= 1;
  const isLast = page >= pages;

  useEffect(() => {
    const pressed = pressedRef.current;
    const active = document.activeElement;
    // Browsers differ: a button disabled while focused stays the active element or leaves `body`.
    if (pressed?.disabled === true && (active === pressed || active === document.body)) {
      statusRef.current?.focus();
    }
    if (pressed?.disabled === true) {
      pressedRef.current = null;
    }
  }, [isFirst, isLast]);

  function goTo(target: number, button: HTMLButtonElement) {
    if (busy) {
      return;
    }
    pressedRef.current = button;
    onPageChange(target);
  }

  if (pages <= 1 && page <= 1) {
    return null;
  }
  return (
    <nav aria-label={label} className="d-flex align-items-center gap-2">
      <ActionButton
        icon="previous"
        disabled={isFirst}
        aria-disabled={busy}
        onClick={(event) => {
          goTo(page - 1, event.currentTarget);
        }}
      >
        {previousLabel}
      </ActionButton>
      <span ref={statusRef} tabIndex={-1} aria-live="polite" className="flex-grow-1 text-center">
        {status}
      </span>
      <ActionButton
        icon="next"
        disabled={isLast}
        aria-disabled={busy}
        onClick={(event) => {
          goTo(page + 1, event.currentTarget);
        }}
      >
        {nextLabel}
      </ActionButton>
    </nav>
  );
}
