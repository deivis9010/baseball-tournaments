import Spinner from 'react-bootstrap/Spinner';

export interface LoadingStatusProps {
  /** Translated text that says what is loading; it is visible and announced. */
  label: string;
}

/** Polite live region with a decorative spinner and a visible text, for content that is loading. */
export function LoadingStatus({ label }: LoadingStatusProps) {
  return (
    <div role="status" className="d-flex align-items-center gap-2 py-3">
      <Spinner animation="border" size="sm" aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}
