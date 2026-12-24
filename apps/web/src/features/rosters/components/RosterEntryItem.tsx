import '../rosters.css';

import {
  type DecideRosterEntryRequest,
  ROSTER_DECISIONS,
  ROSTER_ENTRY_STATUSES,
  type RosterDecision,
  type RosterEntryResponse,
} from '@baseball-tournaments/contracts/baseball';
import { useEffect, useRef, useState } from 'react';
import Badge from 'react-bootstrap/Badge';

import { useTranslation } from '../../../core/i18n/use-translation';
import { ActionButton } from '../../../core/ui/ActionButton';
import { POSITION_TEXTS, ROSTER_STATUS_BADGES, ROSTER_STATUS_TEXTS } from '../roster-labels';
import { RosterDecisionPanel } from './RosterDecisionPanel';

export interface RosterEntryItemProps {
  entry: RosterEntryResponse;
  /** Offers "add CURP" for a player without one (board or the team's manager). */
  onAddCurp?: (target: RosterCurpTarget) => void;
  /** Offers "approve" and "reject" on a proposed entry (the board, while the tournament is open). */
  onDecide?: (entry: RosterEntryResponse, body: DecideRosterEntryRequest) => Promise<void>;
  /** Reloads the roster after a conflict in a decision. */
  onReload?: () => void;
  /** Tells the page whether a decision is open, so it hides the other actions meanwhile. */
  onDeciding?: (open: boolean) => void;
}

/** The player whose first CURP is added from the roster. */
export interface RosterCurpTarget {
  readonly playerId: string;
  readonly name: string;
}

/**
 * One player of the roster: the number in a large tabular figure, the name, the positions and the status
 * as a badge with its text (the color is never the only sign). A player without a CURP shows it in text,
 * and a writer may add it. An entry whose player the API does not name (linked by CURP, before the board
 * approves it) says so instead of a name. A rejected entry shows the board's reason, and the board sees the
 * reason of an approval without a CURP. On a proposed entry the board may approve or reject in place.
 */
export function RosterEntryItem({ entry, onAddCurp, onDecide, onReload, onDeciding }: RosterEntryItemProps) {
  const { t } = useTranslation();
  const [decision, setDecision] = useState<RosterDecision | null>(null);
  // After a cancel, the focus goes back to the button that opened the panel (WCAG 2.4.3).
  const [returnTo, setReturnTo] = useState<RosterDecision | null>(null);
  const approveRef = useRef<HTMLButtonElement>(null);
  const rejectRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (decision !== null || returnTo === null) return;
    (returnTo === ROSTER_DECISIONS.APPROVED ? approveRef : rejectRef).current?.focus();
  }, [decision, returnTo]);
  const { player, playerId } = entry;
  const name = player === null ? t('rosters.hiddenPlayer') : `${player.firstName} ${player.lastName}`;
  const positions =
    entry.positions.length === 0
      ? t('rosters.noPositions')
      : entry.positions.map((position) => t(POSITION_TEXTS[position])).join(', ');

  return (
    <li className="list-group-item py-3">
      <div className="d-flex align-items-start gap-3">
        <span className="roster-number fw-bold">
          <span aria-hidden="true">{entry.number}</span>
          <span className="visually-hidden">{t('rosters.numberLabel', { number: entry.number })}</span>
        </span>
        <div className="flex-grow-1 min-w-0">
          <div className="d-flex flex-wrap align-items-center gap-2">
            <span className="fw-semibold text-break">{name}</span>{' '}
            <Badge bg={ROSTER_STATUS_BADGES[entry.status]} text={entry.status === 'provisional' ? 'dark' : undefined}>
              {t(ROSTER_STATUS_TEXTS[entry.status])}
            </Badge>{' '}
            {player === null || player.hasCurp ? null : (
              <Badge bg="light" text="dark" className="border">
                {t('rosters.noCurp')}
              </Badge>
            )}
          </div>
          <p className="mb-0 small text-body-secondary">{positions}</p>
          {player === null ? <p className="mb-0 small text-body-secondary">{t('rosters.hiddenPlayerHelp')}</p> : null}
          {entry.rejectionReason === null ? null : (
            <p className="mb-0 small text-break">{t('rosters.rejectionReason', { reason: entry.rejectionReason })}</p>
          )}
          {entry.curpExceptionReason === null ? null : (
            <p className="mb-0 small text-break">{t('rosters.curpException', { reason: entry.curpExceptionReason })}</p>
          )}
          {onAddCurp !== undefined && player !== null && playerId !== null && !player.hasCurp && entry.active ? (
            <ActionButton
              icon="key"
              className="mt-2"
              aria-label={t('rosters.addCurpFor', { name })}
              onClick={() => {
                onAddCurp({ playerId, name });
              }}
            >
              {t('rosters.addCurp')}
            </ActionButton>
          ) : null}
          {onDecide !== undefined && entry.status === ROSTER_ENTRY_STATUSES.PROPOSED ? (
            decision === null ? (
              <div role="group" aria-label={t('rosters.decision.actionsFor', { name })} className="action-group mt-2">
                <ActionButton
                  ref={approveRef}
                  icon="check"
                  onClick={() => {
                    setDecision(ROSTER_DECISIONS.APPROVED);
                    onDeciding?.(true);
                  }}
                >
                  {t('rosters.decision.approve')}
                </ActionButton>
                <ActionButton
                  ref={rejectRef}
                  icon="close"
                  onClick={() => {
                    setDecision(ROSTER_DECISIONS.REJECTED);
                    onDeciding?.(true);
                  }}
                >
                  {t('rosters.decision.reject')}
                </ActionButton>
              </div>
            ) : (
              <RosterDecisionPanel
                decision={decision}
                name={name}
                number={entry.number}
                hasCurp={player?.hasCurp ?? false}
                revision={entry.revision}
                onSubmit={async (body) => {
                  await onDecide(entry, body);
                  setDecision(null);
                  onDeciding?.(false);
                }}
                onCancel={() => {
                  setReturnTo(decision);
                  setDecision(null);
                  onDeciding?.(false);
                }}
                onReload={() => {
                  onReload?.();
                }}
              />
            )
          ) : null}
        </div>
      </div>
    </li>
  );
}
