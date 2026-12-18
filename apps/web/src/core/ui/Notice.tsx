import type { ReactNode } from 'react';

import { AlertIcon } from './AlertIcon';

export interface NoticeProps {
  /**
   * Referenced by the `aria-describedby` of the page heading. Optional: a notice that does not describe
   * the heading needs no id.
   */
  id?: string;
  variant: 'success' | 'warning';
  children: ReactNode;
}

/**
 * A static notice styled as a Bootstrap alert: a color, an icon and the text, so the meaning does not
 * depend on the color alone. Unlike react-bootstrap's `Alert` it has no `role="alert"`: it is announced
 * once, with the heading that receives the focus (`aria-describedby`), not a second time as a live region.
 */
export function Notice({ id, variant, children }: NoticeProps) {
  return (
    <div className={`alert alert-${variant} d-flex align-items-start gap-2`}>
      <AlertIcon variant={variant} />
      {/* The id goes on the message only, so the heading is described by the text and not the icon. */}
      <div id={id} className="min-w-0">
        {children}
      </div>
    </div>
  );
}
