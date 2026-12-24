import '../rosters.css';

import {
  type ChangeRosterEntryStatusRequest,
  ROSTER_ENTRY_STATUSES,
  ROSTER_STATUS_CHANGES,
  type RosterEntryResponse,
  type RosterStatusChange,
} from '@baseball-tournaments/contracts/baseball';
import { useEffect, useRef, useState } from 'react';
import Badge from 'react-bootstrap/Badge';

import { useTranslation } from '../../../core/i18n/use-translation';
import { ActionButton } from '../../../core/ui/ActionButton';
import { rosterDatesText } from '../roster-dates';
import { POSITION_TEXTS, ROSTER_STATUS_BADGES, ROSTER_STATUS_TEXTS } from '../roster-labels';
import { RosterDecisionPanel } from './RosterDecisionPanel';

export interface RosterEntryItemProps {
  entry: RosterEntryResponse;
  /** Offers "add CURP" for a player without one (board or the team's manager). */
  onAddCurp?: (target: RosterCurpTarget) => void;
  /** Offers "approve" and "reject" on a proposed entry (the board, while the tournament is open). */
  onDecide?: (entry: RosterEntryResponse, body: ChangeRosterEntryStatusRequest) => Promise<void>;
  /** Offers "release" on an approved entry (the board or the team's manager, while the tournament is open). */
  onRelease?: (entry: RosterEntryResponse, body: ChangeRosterEntryStatusRequest) => Promise<void>;
  /** Reloads the roster after a conflict in a status change. */
  onReload?: () => void;
  /** Tells the page whether a confirmation is open, so it hides the other actions meanwhile. */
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
 * approves it) says so instead of a name. A rejected or released entry shows the reason the team was
 * given, and the board sees the reason of an approval without a CURP. The dates on the team (approval,
 * release) are shown when the entry has them. On a proposed entry the board may approve or reject in
 * place; on an approved one the board or the team's manager may release the player.
 */
export function RosterEntryItem({ entry, onAddCurp, onDecide, onRelease, onReload, onDeciding }: RosterEntryItemProps) {
  const { t, locale } = useTranslation();
  const [decision, setDecision] = useState<RosterStatusChange | null>(null);
  // After a cancel, the focus goes back to the button that opened the panel (WCAG 2.4.3).
  const [returnTo, setReturnTo] = useState<RosterStatusChange | null>(null);
  const approveRef = useRef<HTMLButtonElement>(null);
  const rejectRef = useRef<HTMLButtonElement>(null);
  const releaseRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (decision !== null || returnTo === null) return;
    const refs = {
      [ROSTER_STATUS_CHANGES.APPROVED]: approveRef,
      [ROSTER_STATUS_CHANGES.REJECTED]: rejectRef,
      [ROSTER_STATUS_CHANGES.RELEASED]: releaseRef,
    };
    refs[returnTo].current?.focus();
  }, [decision, returnTo]);
  const onChange =
    entry.status === ROSTER_ENTRY_STATUSES.PROPOSED
      ? onDecide
      : entry.status === ROSTER_ENTRY_STATUSES.APPROVED
        ? onRelease
        : undefined;
  const dates = rosterDatesText(entry, locale, t);

  function open(change: RosterStatusChange) {
    setDecision(change);
    onDeciding?.(true);
  }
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
          {dates === null ? null : <p className="mb-0 small text-body-secondary">{dates}</p>}
          {entry.rejectionReason === null ? null : (
            <p className="mb-0 small text-break">{t('rosters.rejectionReason', { reason: entry.rejectionReason })}</p>
          )}
          {entry.releaseReason === null ? null : (
            <p className="mb-0 small text-break">{t('rosters.releaseReason', { reason: entry.releaseReason })}</p>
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
          {onChange !== undefined && decision === null && entry.status === ROSTER_ENTRY_STATUSES.PROPOSED ? (
            <div role="group" aria-label={t('rosters.decision.actionsFor', { name })} className="action-group mt-2">
              <ActionButton
                ref={approveRef}
                icon="check"
                onClick={() => {
                  open(ROSTER_STATUS_CHANGES.APPROVED);
                }}
              >
                {t('rosters.decision.approve')}
              </ActionButton>
              <ActionButton
                ref={rejectRef}
                icon="close"
                onClick={() => {
                  open(ROSTER_STATUS_CHANGES.REJECTED);
                }}
              >
                {t('rosters.decision.reject')}
              </ActionButton>
            </div>
          ) : null}
          {onChange !== undefined && decision === null && entry.status === ROSTER_ENTRY_STATUSES.APPROVED ? (
            <ActionButton
              ref={releaseRef}
              icon="logout"
              className="mt-2"
              aria-label={t('rosters.release.actionFor', { name })}
              onClick={() => {
                open(ROSTER_STATUS_CHANGES.RELEASED);
              }}
            >
              {t('rosters.release.action')}
            </ActionButton>
          ) : null}
          {onChange !== undefined && decision !== null ? (
            <RosterDecisionPanel
              decision={decision}
              name={name}
              number={entry.number}
              hasCurp={player?.hasCurp ?? false}
              revision={entry.revision}
              onSubmit={async (body) => {
                await onChange(entry, body);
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
          ) : null}
        </div>
      </div>
    </li>
  );
}
