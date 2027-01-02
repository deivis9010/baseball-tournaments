import type { GameParticipantInput, GameResultInput } from '@baseball-tournaments/contracts/baseball';
import { describe, expect, it } from '@jest/globals';
import {
  correctedFields,
  findIneligibleParticipant,
  findRepeatedPlayer,
  findReportRuleViolation,
  mayPlayOn,
  type ParticipantRosterEntry,
  type ReportRuleInput,
  winnerOf,
} from '../../../../src/modules/game-reports/report-rules';

const HOME = '665f1c2e8a1b2c3d4e5f6a01';
const AWAY = '665f1c2e8a1b2c3d4e5f6a02';
const OTHER = '665f1c2e8a1b2c3d4e5f6a03';
const SIDES = { homeEntryId: HOME, awayEntryId: AWAY };
const GAME_DATE = '2027-03-07';

function participant(teamEntryId: string, rosterEntryId: string): GameParticipantInput {
  return { teamEntryId, rosterEntryId };
}

const BOTH_SIDES = [participant(HOME, 'r1'), participant(AWAY, 'r2')];

function input(result: Partial<GameResultInput> = {}, participants = BOTH_SIDES): ReportRuleInput {
  return { result: { homeRuns: 5, awayRuns: 3, inningsPlayed: 7, type: 'regular', ...result }, participants };
}

const COIN_FOR_HOME = { method: 'coinToss', winnerEntryId: HOME } as const;

describe('findReportRuleViolation', () => {
  it('accepts a decided game with participants on both sides', () => {
    expect(findReportRuleViolation(input(), SIDES, 'extraInnings')).toBeNull();
  });

  it('accepts a tie decided by a coin toss won by one of the sides', () => {
    const tied = input({ homeRuns: 4, awayRuns: 4, tiebreak: { method: 'coinToss', winnerEntryId: AWAY } });

    expect(findReportRuleViolation(tied, SIDES, 'extraInningsThenCoin')).toBeNull();
    expect(findReportRuleViolation(tied, SIDES, 'coinToss')).toBeNull();
  });

  it('refuses a tiebreak when the runs differ', () => {
    expect(findReportRuleViolation(input({ tiebreak: COIN_FOR_HOME }), SIDES, 'coinToss')).toBe('tiebreakWithoutTie');
  });

  it('refuses a tie without a tiebreak', () => {
    expect(findReportRuleViolation(input({ homeRuns: 2, awayRuns: 2 }), SIDES, 'coinToss')).toBe('tied');
  });

  it('refuses a tie won by a team entry that is neither side', () => {
    const tied = input({ homeRuns: 0, awayRuns: 0, tiebreak: { method: 'coinToss', winnerEntryId: OTHER } });

    expect(findReportRuleViolation(tied, SIDES, 'coinToss')).toBe('tied');
  });

  it('refuses a coin toss when the tournament only plays extra innings, after the input rules', () => {
    const tied = input({ homeRuns: 1, awayRuns: 1, tiebreak: COIN_FOR_HOME });

    expect(findReportRuleViolation(tied, SIDES, 'extraInnings')).toBe('tiebreakNotAllowed');
    expect(findReportRuleViolation({ ...tied, participants: [] }, SIDES, 'extraInnings')).toBe('participantsInvalid');
  });

  it.each([
    ['no participants', []],
    ['only the home side', [participant(HOME, 'r1')]],
    ['only the away side', [participant(AWAY, 'r2')]],
    ['a participant of another team entry', [...BOTH_SIDES, participant(OTHER, 'r3')]],
    ['a roster entry twice', [...BOTH_SIDES, participant(HOME, 'r1')]],
    ['a roster entry on both sides', [...BOTH_SIDES, participant(AWAY, 'r1')]],
  ])('refuses %s', (_case, participants) => {
    expect(findReportRuleViolation(input({}, participants), SIDES, 'coinToss')).toBe('participantsInvalid');
  });
});

describe('mayPlayOn', () => {
  it.each(['proposed', 'approved'] as const)('lets a %s entry play', (status) => {
    expect(mayPlayOn({ status }, GAME_DATE)).toBe(true);
  });

  it.each(['rejected', 'provisional'] as const)('never lets a %s entry play', (status) => {
    expect(mayPlayOn({ status }, GAME_DATE)).toBe(false);
  });

  it('lets an entry released on the game day or later play', () => {
    expect(mayPlayOn({ status: 'released', to: GAME_DATE }, GAME_DATE)).toBe(true);
    expect(mayPlayOn({ status: 'released', to: '2027-03-08' }, GAME_DATE)).toBe(true);
  });

  it('refuses an entry released before the game day, or without a release date', () => {
    expect(mayPlayOn({ status: 'released', to: '2027-03-06' }, GAME_DATE)).toBe(false);
    expect(mayPlayOn({ status: 'released' }, GAME_DATE)).toBe(false);
  });
});

describe('findIneligibleParticipant', () => {
  const ENTRIES: ParticipantRosterEntry[] = [
    { id: 'r1', teamEntryId: HOME, status: 'approved' },
    { id: 'r2', teamEntryId: AWAY, status: 'proposed' },
    { id: 'r3', teamEntryId: HOME, status: 'rejected' },
  ];

  it('passes when every participant is an entry of its side that may play', () => {
    expect(findIneligibleParticipant(BOTH_SIDES, ENTRIES, GAME_DATE)).toBeNull();
  });

  it('names an entry of the other side', () => {
    expect(findIneligibleParticipant([participant(AWAY, 'r1')], ENTRIES, GAME_DATE)).toBe('r1');
  });

  it('names an unknown entry', () => {
    expect(findIneligibleParticipant([participant(HOME, 'r9')], ENTRIES, GAME_DATE)).toBe('r9');
  });

  it('names the first entry that may not play, in the order sent', () => {
    const participants = [participant(HOME, 'r1'), participant(HOME, 'r3'), participant(HOME, 'r9')];

    expect(findIneligibleParticipant(participants, ENTRIES, GAME_DATE)).toBe('r3');
  });
});

describe('findRepeatedPlayer', () => {
  // r1 (home) and r2 (away) are the same player, transferred between the two teams of the game.
  const ENTRIES = [
    { id: 'r1', playerId: 'p1' },
    { id: 'r2', playerId: 'p1' },
    { id: 'r3', playerId: 'p3' },
    { id: 'r4', playerId: 'p4' },
  ];

  it('passes when every player is marked once', () => {
    expect(findRepeatedPlayer([participant(HOME, 'r1'), participant(AWAY, 'r3')], ENTRIES)).toBeNull();
  });

  it('names the entries of a player marked on both sides, in the order sent', () => {
    const participants = [participant(AWAY, 'r3'), participant(AWAY, 'r2'), participant(HOME, 'r1')];

    expect(findRepeatedPlayer(participants, ENTRIES)).toEqual(['r2', 'r1']);
  });

  it('skips an entry it does not know', () => {
    expect(findRepeatedPlayer([participant(HOME, 'r9'), participant(HOME, 'r9b')], ENTRIES)).toBeNull();
  });
});

describe('winnerOf', () => {
  const SIDES = { homeEntryId: HOME, awayEntryId: AWAY };

  it.each([
    ['the home team with more runs', { homeRuns: 5, awayRuns: 3 }, HOME],
    ['the away team with more runs', { homeRuns: 2, awayRuns: 6 }, AWAY],
  ])('names %s', (_case, runs, winner) => {
    expect(winnerOf({ ...runs, inningsPlayed: 7, type: 'regular' }, SIDES)).toBe(winner);
  });

  it('names the coin-toss winner of a tie', () => {
    const result: GameResultInput = {
      homeRuns: 4,
      awayRuns: 4,
      inningsPlayed: 9,
      type: 'regular',
      tiebreak: { method: 'coinToss', winnerEntryId: AWAY },
    };

    expect(winnerOf(result, SIDES)).toBe(AWAY);
  });

  it('throws on a tie without a tiebreak, which the rules refuse first', () => {
    expect(() => winnerOf({ homeRuns: 1, awayRuns: 1, inningsPlayed: 7, type: 'regular' }, SIDES)).toThrow();
  });
});

describe('correctedFields', () => {
  it('finds nothing changed in the same report with the participants in another order', () => {
    const previous = input({}, [{ ...participant(HOME, 'r1'), sheetNumber: '23' }, participant(AWAY, 'r2')]);
    const next = input({}, [participant(AWAY, 'r2'), { ...participant(HOME, 'r1'), sheetNumber: '23' }]);

    expect(correctedFields(previous, next)).toEqual([]);
  });

  it.each([
    ['the runs', input(), input({ homeRuns: 6 })],
    ['the innings', input(), input({ inningsPlayed: 9 })],
    [
      'the coin-toss winner',
      input({ homeRuns: 3, tiebreak: COIN_FOR_HOME }),
      input({ homeRuns: 3, tiebreak: { method: 'coinToss', winnerEntryId: AWAY } }),
    ],
  ])('names the result when %s change', (_case, previous, next) => {
    expect(correctedFields(previous, next)).toEqual(['result']);
  });

  it.each([
    ['a player more', [...BOTH_SIDES, participant(HOME, 'r3')]],
    ['another player', [participant(HOME, 'r3'), participant(AWAY, 'r2')]],
    ['a sheet number', [{ ...participant(HOME, 'r1'), sheetNumber: '7' }, participant(AWAY, 'r2')]],
  ])('names the participants for %s', (_case, participants) => {
    expect(correctedFields(input(), input({}, participants))).toEqual(['participants']);
  });

  it('names both when the score and the players change', () => {
    expect(
      correctedFields(input(), input({ awayRuns: 4 }, [participant(HOME, 'r3'), participant(AWAY, 'r2')])),
    ).toEqual(['result', 'participants']);
  });
});
