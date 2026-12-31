import { GAME_REPORT_LIMITS } from '@baseball-tournaments/contracts/baseball';
import { useId } from 'react';
import Button from 'react-bootstrap/Button';
import Form from 'react-bootstrap/Form';

import { useTranslation } from '../../../core/i18n/use-translation';
import { ActionIcon } from '../../../core/ui/ActionIcon';
import { clampRuns } from '../game-capture-form';

interface RunsStepperProps {
  /** The team's name, read in the labels. */
  team: string;
  /** "Local" or "Visitante", shown above the number. */
  side: string;
  value: number;
  onChange: (runs: number) => void;
}

/**
 * The runs of one team: a number field between a "−" and a "+" button (44 px targets), so a thumb can
 * count runs without the keyboard. The field takes typed runs too, kept within 0–99.
 */
function RunsStepper({ team, side, value, onChange }: RunsStepperProps) {
  const { t } = useTranslation();
  const id = useId();
  const { min, max } = GAME_REPORT_LIMITS.runs;
  return (
    <div className="capture-stepper">
      <label htmlFor={id} className="form-label mb-1">
        <span className="d-block small text-body-secondary">{side}</span>
        <span className="d-block fw-semibold text-break">{t('gameCapture.score.runs', { team })}</span>
      </label>
      <div className="d-flex align-items-center gap-2">
        <Button
          variant="outline-primary"
          className="capture-stepper-button"
          aria-label={t('gameCapture.score.decrease', { team })}
          aria-controls={id}
          disabled={value <= min}
          onClick={() => {
            onChange(clampRuns(value - 1));
          }}
        >
          <ActionIcon name="minus" />
        </Button>
        <Form.Control
          id={id}
          type="number"
          inputMode="numeric"
          min={min}
          max={max}
          step={1}
          size="lg"
          className="capture-runs text-center"
          value={String(value)}
          onChange={(event) => {
            const typed = Number(event.target.value);
            onChange(Number.isFinite(typed) ? clampRuns(typed) : min);
          }}
        />
        <Button
          variant="outline-primary"
          className="capture-stepper-button"
          aria-label={t('gameCapture.score.increase', { team })}
          aria-controls={id}
          disabled={value >= max}
          onClick={() => {
            onChange(clampRuns(value + 1));
          }}
        >
          <ActionIcon name="plus" />
        </Button>
      </div>
    </div>
  );
}

export interface ScoreFieldsProps {
  homeTeam: string;
  awayTeam: string;
  homeRuns: number;
  awayRuns: number;
  innings: string;
  /** The text shown next to the innings when they are not valid; absent when they are. */
  inningsProblem?: string;
  onHomeRuns: (runs: number) => void;
  onAwayRuns: (runs: number) => void;
  onInnings: (text: string) => void;
  /** The id of the innings field, so the page can move the focus to it. */
  inningsId: string;
}

/** The score: the runs of the away and the home team (in the order of a scoreboard) and the innings played. */
export function ScoreFields({
  homeTeam,
  awayTeam,
  homeRuns,
  awayRuns,
  innings,
  inningsProblem,
  onHomeRuns,
  onAwayRuns,
  onInnings,
  inningsId,
}: ScoreFieldsProps) {
  const { t } = useTranslation();
  const helpId = `${inningsId}-help`;
  const errorId = `${inningsId}-error`;
  const { min, max } = GAME_REPORT_LIMITS.innings;
  return (
    <fieldset className="mb-4">
      <legend className="h4">{t('gameCapture.score.legend')}</legend>
      <div className="capture-score mb-3">
        <RunsStepper team={awayTeam} side={t('gameCapture.away')} value={awayRuns} onChange={onAwayRuns} />
        <RunsStepper team={homeTeam} side={t('gameCapture.home')} value={homeRuns} onChange={onHomeRuns} />
      </div>
      <Form.Group controlId={inningsId}>
        <Form.Label>{t('gameCapture.score.innings')}</Form.Label>
        <Form.Control
          type="number"
          inputMode="numeric"
          min={min}
          max={max}
          step={1}
          size="lg"
          className="capture-innings"
          value={innings}
          isInvalid={inningsProblem !== undefined}
          aria-invalid={inningsProblem !== undefined}
          aria-describedby={inningsProblem === undefined ? helpId : `${errorId} ${helpId}`}
          onChange={(event) => {
            onInnings(event.target.value);
          }}
        />
        <Form.Control.Feedback type="invalid" id={errorId}>
          {inningsProblem}
        </Form.Control.Feedback>
        <Form.Text id={helpId}>{t('gameCapture.score.inningsHelp', { min, max })}</Form.Text>
      </Form.Group>
    </fieldset>
  );
}
