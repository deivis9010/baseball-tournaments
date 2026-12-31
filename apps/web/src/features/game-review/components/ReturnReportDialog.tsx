import { GAME_REPORT_LIMITS } from '@baseball-tournaments/contracts/baseball';
import { useId, useRef, useState } from 'react';
import Form from 'react-bootstrap/Form';

import { useTranslation } from '../../../core/i18n/use-translation';
import { returnCommentProblem } from '../review-warnings';
import { ReviewDialog } from './ReviewDialog';

export interface ReturnReportDialogProps {
  /** Sends the trimmed comment. A rejection is shown in the dialog; on success the page closes it. */
  onReturn: (comment: string) => Promise<void>;
  onClose: () => void;
  onReload: () => void;
}

/**
 * "Devolver al anotador": the comment is required (trimmed, up to `GAME_REPORT_LIMITS.reviewComment`
 * characters). An empty or too long one is shown next to the field, which takes the focus, and nothing is
 * sent. The field gets the focus when the dialog opens, so the board can type at once.
 */
export function ReturnReportDialog({ onReturn, onClose, onReload }: ReturnReportDialogProps) {
  const { t } = useTranslation();
  const id = useId();
  const [comment, setComment] = useState('');
  const [problem, setProblem] = useState<'required' | 'tooLong' | undefined>(undefined);
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  const max = GAME_REPORT_LIMITS.reviewComment.maxLength;
  const helpId = `${id}-help`;
  const errorId = `${id}-error`;
  const problemText =
    problem === 'required'
      ? t('gameReview.return.commentRequired')
      : problem === 'tooLong'
        ? t('gameReview.return.commentTooLong', { max })
        : undefined;

  function validate(): boolean {
    const found = returnCommentProblem(comment);
    setProblem(found);
    if (found !== undefined) {
      fieldRef.current?.focus();
      return false;
    }
    return true;
  }

  return (
    <ReviewDialog
      title={t('gameReview.return.title')}
      confirmLabel={t('gameReview.return.confirm')}
      sendingLabel={t('gameReview.return.sending')}
      confirmIcon="previous"
      validate={validate}
      onConfirm={() => onReturn(comment.trim())}
      onClose={onClose}
      onReload={onReload}
      onShown={() => {
        fieldRef.current?.focus();
      }}
    >
      <p>{t('gameReview.return.explain')}</p>
      <Form.Group controlId={`${id}-comment`}>
        <Form.Label>{t('gameReview.return.comment')}</Form.Label>
        <Form.Control
          ref={fieldRef}
          as="textarea"
          rows={4}
          size="lg"
          value={comment}
          isInvalid={problemText !== undefined}
          aria-invalid={problemText !== undefined}
          aria-describedby={problemText === undefined ? helpId : `${errorId} ${helpId}`}
          onChange={(event) => {
            setComment(event.target.value);
            setProblem(undefined);
          }}
        />
        <Form.Control.Feedback type="invalid" id={errorId}>
          {problemText}
        </Form.Control.Feedback>
        <Form.Text id={helpId}>{t('gameReview.return.commentHelp', { max })}</Form.Text>
      </Form.Group>
    </ReviewDialog>
  );
}
