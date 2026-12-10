import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '@baseball-tournaments/contracts/core';
import { useId } from 'react';
import type { Ref } from 'react';
import Form from 'react-bootstrap/Form';

import { useTranslation } from '../i18n/use-translation';

export interface NewPasswordFieldsProps {
  newPassword: string;
  confirmation: string;
  onNewPasswordChange: (value: string) => void;
  onConfirmationChange: (value: string) => void;
  /** Translated problem of the new password, shown next to it; `undefined` when there is none. */
  newPasswordError?: string;
  /** Translated problem of the confirmation, shown next to it; `undefined` when there is none. */
  confirmationError?: string;
  newPasswordRef?: Ref<HTMLInputElement>;
  confirmationRef?: Ref<HTMLInputElement>;
}

/**
 * The new password and its confirmation, shared by the change and the reset pages. The policy of the
 * contracts is shown as help text linked to the field; a problem is shown in text next to its field.
 * Both use `autocomplete="new-password"`, so password managers offer to generate and save it.
 */
export function NewPasswordFields({
  newPassword,
  confirmation,
  onNewPasswordChange,
  onConfirmationChange,
  newPasswordError,
  confirmationError,
  newPasswordRef,
  confirmationRef,
}: NewPasswordFieldsProps) {
  const { t } = useTranslation();
  const newPasswordId = useId();
  const confirmationId = useId();
  const helpId = `${newPasswordId}-help`;
  const newPasswordErrorId = `${newPasswordId}-error`;
  const confirmationErrorId = `${confirmationId}-error`;
  const newPasswordInvalid = newPasswordError !== undefined;
  const confirmationInvalid = confirmationError !== undefined;

  return (
    <>
      <Form.Group className="mb-3" controlId={newPasswordId}>
        <Form.Label>{t('auth.password.newPassword')}</Form.Label>
        <Form.Control
          ref={newPasswordRef}
          type="password"
          name="newPassword"
          size="lg"
          autoComplete="new-password"
          value={newPassword}
          onChange={(event) => {
            onNewPasswordChange(event.target.value);
          }}
          isInvalid={newPasswordInvalid}
          aria-invalid={newPasswordInvalid}
          aria-describedby={newPasswordInvalid ? `${newPasswordErrorId} ${helpId}` : helpId}
        />
        <Form.Text id={helpId}>
          {t('auth.password.help', { min: PASSWORD_MIN_LENGTH, max: PASSWORD_MAX_LENGTH })}
        </Form.Text>
        <Form.Control.Feedback type="invalid" id={newPasswordErrorId}>
          {newPasswordError}
        </Form.Control.Feedback>
      </Form.Group>
      <Form.Group className="mb-3" controlId={confirmationId}>
        <Form.Label>{t('auth.password.confirmPassword')}</Form.Label>
        <Form.Control
          ref={confirmationRef}
          type="password"
          name="confirmPassword"
          size="lg"
          autoComplete="new-password"
          value={confirmation}
          onChange={(event) => {
            onConfirmationChange(event.target.value);
          }}
          isInvalid={confirmationInvalid}
          aria-invalid={confirmationInvalid}
          aria-describedby={confirmationInvalid ? confirmationErrorId : undefined}
        />
        <Form.Control.Feedback type="invalid" id={confirmationErrorId}>
          {confirmationError}
        </Form.Control.Feedback>
      </Form.Group>
    </>
  );
}
