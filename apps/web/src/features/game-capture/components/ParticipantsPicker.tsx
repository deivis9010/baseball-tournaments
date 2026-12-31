import { GAME_REPORT_LIMITS } from '@baseball-tournaments/contracts/baseball';
import Form from 'react-bootstrap/Form';

import { useTranslation } from '../../../core/i18n/use-translation';
import type { CheckedParticipant, PickerPlayer } from '../game-capture-form';

export interface ParticipantsPickerProps {
  /** Base of the ids of the fields; the first checkbox is `${idBase}-first`, so the page can focus it. */
  idBase: string;
  /** "Local" or "Visitante". */
  side: string;
  team: string;
  entryId: string;
  players: readonly PickerPlayer[];
  checked: Readonly<Record<string, CheckedParticipant>>;
  /** The text shown when this side has nobody checked; absent otherwise. */
  problem?: string;
  /** Roster entry ids whose sheet number is too long. */
  longSheetNumbers: readonly string[];
  onToggle: (rosterEntryId: string, teamEntryId: string, checked: boolean) => void;
  onSheetNumber: (rosterEntryId: string, text: string) => void;
}

/**
 * The players of one team, in a fieldset named by the side and the team: a checkbox per roster entry
 * (team number and name, or the "pending approval" text of a hidden player), 44 px rows, and under each
 * checked one an optional field for the number as written on the sheet. A saved participant that may no
 * longer play stays listed, checked, with a note, so the scorer removes it. Without players it says so.
 */
export function ParticipantsPicker({
  idBase,
  side,
  team,
  entryId,
  players,
  checked,
  problem,
  longSheetNumbers,
  onToggle,
  onSheetNumber,
}: ParticipantsPickerProps) {
  const { t } = useTranslation();
  const helpId = `${idBase}-help`;
  const errorId = `${idBase}-error`;
  const count = players.filter(({ rosterEntryId }) => checked[rosterEntryId] !== undefined).length;
  return (
    <fieldset className="mb-4" aria-describedby={problem === undefined ? helpId : `${errorId} ${helpId}`}>
      <legend className="h4 text-break">{t('gameCapture.participants.legend', { side, team })}</legend>
      <p id={helpId} className="small text-body-secondary mb-2">
        {t('gameCapture.participants.help', { count })}
      </p>
      {problem === undefined ? null : (
        <p id={errorId} className="text-danger fw-semibold mb-2">
          {problem}
        </p>
      )}
      {players.length === 0 ? <p className="list-empty">{t('gameCapture.participants.empty')}</p> : null}
      <ul className="list-unstyled mb-0">
        {players.map((player, index) => {
          const checkId = index === 0 ? `${idBase}-first` : `${idBase}-${player.rosterEntryId}`;
          const current = checked[player.rosterEntryId];
          const sheetId = `${idBase}-${player.rosterEntryId}-sheet`;
          const tooLong = longSheetNumbers.includes(player.rosterEntryId);
          const name =
            player.player === null
              ? t('gameCapture.participants.hiddenPlayer')
              : `${player.player.firstName} ${player.player.lastName}`;
          return (
            <li key={player.rosterEntryId} className="capture-participant">
              <Form.Check
                type="checkbox"
                id={checkId}
                className="capture-check"
                checked={current !== undefined}
                onChange={(event) => {
                  onToggle(player.rosterEntryId, entryId, event.target.checked);
                }}
                label={
                  <>
                    <span className="fw-semibold capture-number">
                      {t('gameCapture.participants.number', { number: player.number })}
                    </span>{' '}
                    <span className="text-break">{name}</span>
                    {player.stale ? (
                      <span className="d-block small fw-semibold text-danger">
                        {t('gameCapture.participants.stale')}
                      </span>
                    ) : null}
                  </>
                }
              />
              {current === undefined ? null : (
                <Form.Group controlId={sheetId} className="capture-sheet mb-2">
                  <Form.Label className="small mb-1">
                    {t('gameCapture.participants.sheetNumber', { number: player.number })}
                  </Form.Label>
                  <Form.Control
                    type="text"
                    inputMode="text"
                    autoComplete="off"
                    value={current.sheetNumber}
                    isInvalid={tooLong}
                    aria-invalid={tooLong}
                    aria-describedby={tooLong ? `${sheetId}-error ${sheetId}-help` : `${sheetId}-help`}
                    onChange={(event) => {
                      onSheetNumber(player.rosterEntryId, event.target.value);
                    }}
                  />
                  <Form.Control.Feedback type="invalid" id={`${sheetId}-error`}>
                    {t('gameCapture.participants.sheetNumberTooLong', {
                      max: GAME_REPORT_LIMITS.sheetNumber.maxLength,
                    })}
                  </Form.Control.Feedback>
                  <Form.Text id={`${sheetId}-help`}>{t('gameCapture.participants.sheetNumberHelp')}</Form.Text>
                </Form.Group>
              )}
            </li>
          );
        })}
      </ul>
    </fieldset>
  );
}
