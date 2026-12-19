import './alert-icon.css';

export interface AlertIconProps {
  variant: 'success' | 'warning';
}

/**
 * The icon of a notice: a check for success, a triangle with an exclamation mark for a warning. It is
 * decorative (the text says the same), so it is hidden from screen readers and takes the text color.
 */
export function AlertIcon({ variant }: AlertIconProps) {
  return (
    <svg
      className="alert-icon flex-shrink-0"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {variant === 'success' ? (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="m8 12.5 2.5 2.5L16 9.5" />
        </>
      ) : (
        <>
          <path d="M10.3 4.2 2.6 17.5A2 2 0 0 0 4.3 20.5h15.4a2 2 0 0 0 1.7-3L13.7 4.2a2 2 0 0 0-3.4 0z" />
          <path d="M12 9v4M12 17h.01" />
        </>
      )}
    </svg>
  );
}
