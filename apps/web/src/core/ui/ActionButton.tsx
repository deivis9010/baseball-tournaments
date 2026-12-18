import type { ReactNode, Ref } from 'react';
import Button from 'react-bootstrap/Button';
import type { ButtonProps } from 'react-bootstrap/Button';
import { Link } from 'react-router';
import type { LinkProps } from 'react-router';

import './action-button.css';
import { ActionIcon } from './ActionIcon';
import type { ActionIconName } from './ActionIcon';

/**
 * Two looks only. `primary` (solid) is the one main action of a screen or form (save, sign in, change
 * password). `outline` is every other action. The meaning comes from the icon and the text, not a color.
 */
export type ActionVariant = 'primary' | 'outline';

export interface ActionButtonProps extends Omit<ButtonProps, 'variant' | 'size'> {
  /** The icon of the action. The same for every action of the app, so all buttons look alike. */
  icon: ActionIconName;
  /** The visible text, which names the action (it is the accessible name too). */
  children: ReactNode;
  /** Defaults to `outline`. */
  variant?: ActionVariant;
  /** Focus target of the caller (for example after an action). React 19 passes `ref` as a prop. */
  ref?: Ref<HTMLButtonElement>;
}

function actionClasses(className: string | undefined): string {
  return ['action-button', className].filter((name) => name !== undefined).join(' ');
}

/**
 * The one button style of the app: an icon, the text and the same size. Used for create, edit,
 * activate, deactivate, delete, confirm, cancel, sign in and the rest. Within a group (`action-group`
 * or `action-stack`) the buttons share their width.
 */
export function ActionButton({ icon, children, className, variant = 'outline', ref, ...props }: ActionButtonProps) {
  return (
    <Button
      ref={ref}
      size="lg"
      variant={variant === 'primary' ? 'primary' : 'outline-primary'}
      className={actionClasses(className)}
      {...props}
    >
      <ActionIcon name={icon} />
      <span>{children}</span>
    </Button>
  );
}

export interface ActionLinkProps extends Omit<LinkProps, 'className'> {
  icon: ActionIconName;
  children: ReactNode;
  variant?: ActionVariant;
  className?: string;
}

/** The same look as `ActionButton`, for an address (a link keeps the link role for screen readers). */
export function ActionLink({ icon, children, variant = 'outline', className, ...props }: ActionLinkProps) {
  const variantClass = variant === 'primary' ? 'btn-primary' : 'btn-outline-primary';
  return (
    <Link {...props} className={`btn btn-lg ${variantClass} ${actionClasses(className)}`}>
      <ActionIcon name={icon} />
      <span>{children}</span>
    </Link>
  );
}
