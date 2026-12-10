import type { ReactNode } from 'react';

export interface NoticeProps {
  /** Referenced by the `aria-describedby` of the page heading. */
  id: string;
  variant: 'success' | 'warning';
  children: ReactNode;
}

/**
 * A static notice styled as a Bootstrap alert that describes the page heading. Unlike react-bootstrap's
 * `Alert` it has no `role="alert"`: it is announced once, with the heading that receives the focus
 * (`aria-describedby`), not a second time as a live region.
 */
export function Notice({ id, variant, children }: NoticeProps) {
  return (
    <div id={id} className={`alert alert-${variant}`}>
      {children}
    </div>
  );
}
