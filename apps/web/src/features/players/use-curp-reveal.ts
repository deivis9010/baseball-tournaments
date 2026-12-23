import { useCallback, useEffect, useRef, useState } from 'react';

/** Seconds the full CURP stays on screen after "Show CURP". */
export const CURP_REVEAL_SECONDS = 30;

/** What the screen reader is told last: that the CURP is shown, or that it is hidden again. */
export type CurpRevealAnnouncement = 'shown' | 'hidden';

export interface CurpReveal {
  /** The full CURP while it is shown; `null` otherwise. */
  readonly curp: string | null;
  readonly secondsLeft: number;
  /** The request is on its way. */
  readonly pending: boolean;
  /** Why the last request failed, or `null`. */
  readonly error: unknown;
  readonly announcement: CurpRevealAnnouncement | null;
  /** Asks for the CURP; a second call while one is on its way does nothing. */
  readonly show: () => Promise<void>;
  readonly hide: () => void;
}

/**
 * Shows a full CURP for `CURP_REVEAL_SECONDS` and masks it again. It is hidden earlier by `hide`, when the
 * tab becomes hidden and when the component goes away (leaving the page or opening another player). The
 * value lives only in this state: no store, storage, address or title. An answer that arrives after the
 * CURP was hidden (or the tab was hidden, or the screen left) is dropped.
 */
export function useCurpReveal(reveal: () => Promise<string>): CurpReveal {
  const [curp, setCurp] = useState<string | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(CURP_REVEAL_SECONDS);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [announcement, setAnnouncement] = useState<CurpRevealAnnouncement | null>(null);
  // State updates only show on the next render; the ref stops a second fast click at once.
  const pendingRef = useRef(false);
  /** Grows with every request and every hide, so a late answer can tell it is no longer wanted. */
  const generationRef = useRef(0);
  const shownRef = useRef(false);

  const hide = useCallback(() => {
    generationRef.current += 1;
    setCurp(null);
    if (shownRef.current) {
      shownRef.current = false;
      setAnnouncement('hidden');
    }
  }, []);

  useEffect(() => {
    if (curp === null) {
      return undefined;
    }
    const tick = window.setInterval(() => {
      setSecondsLeft((current) => Math.max(0, current - 1));
    }, 1000);
    const timeout = window.setTimeout(hide, CURP_REVEAL_SECONDS * 1000);
    return () => {
      window.clearInterval(tick);
      window.clearTimeout(timeout);
    };
  }, [curp, hide]);

  useEffect(() => {
    function onVisibilityChange() {
      if (document.visibilityState === 'hidden') {
        hide();
      }
    }
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      // Leaving: an answer still on its way must not be kept.
      generationRef.current += 1;
    };
  }, [hide]);

  const show = useCallback(async () => {
    if (pendingRef.current) {
      return;
    }
    pendingRef.current = true;
    setPending(true);
    setError(null);
    setAnnouncement(null);
    generationRef.current += 1;
    const generation = generationRef.current;
    try {
      const value = await reveal();
      if (generation === generationRef.current && document.visibilityState !== 'hidden') {
        shownRef.current = true;
        setSecondsLeft(CURP_REVEAL_SECONDS);
        setCurp(value);
        setAnnouncement('shown');
      }
    } catch (caught: unknown) {
      if (generation === generationRef.current) {
        setError(caught);
      }
    } finally {
      pendingRef.current = false;
      setPending(false);
    }
  }, [reveal]);

  return { curp, secondsLeft, pending, error, announcement, show, hide };
}
