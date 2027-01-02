# Tournament rules

Everything here is configurable per tournament unless it says otherwise. **[D]** decided · **[P]** proposed.

## Rosters

### Decided rules [D]

1. The manager proposes players and the board approves them.
2. The roster can be updated after each game, within a deadline (games on Sunday, deadline Tuesday).
3. The manager or the scorer updates it.
4. If it is not updated in time, there may be an ineligible player and the game may be forfeited.
5. A board member can make exceptions.
6. A CURP can be on only one team per tournament. Playing Aluminum and Wood in the same season is allowed
   for now (optional rule).
7. No transfers between teams for now (`transfersPerPlayer` = 0). No deadline for additions and no maximum roster size.

### Proposing players [D] (built)

- The board or a manager of the team proposes a player for a team registered in a `draft` or `active`
  tournament (`409 TOURNAMENT_CLOSED` otherwise). A manager of another team gets `403 FORBIDDEN`; a team
  entry of another league answers `404`. The entry starts `proposed` (active); the board approves later.
- The player is an existing one of the league, or a new one with names and an optional CURP (with the
  privacy notice accepted). The player, its identity and the roster entry are written in one transaction.
- **A new player whose CURP is already in the league is linked to the player who has it**: no duplicate
  is created, the entry is stored with `linkedByCurp`, and the answer says so (`playerSource:
matchedByCurp`). Only the board sees who that player is until it approves the entry; see
  [CURP privacy](#curp-privacy).
- The number is an integer 0–99, unique among the team's active entries (`409 ROSTER_NUMBER_TAKEN`). It
  is checked before the CURP is looked up, so a taken number answers the same whoever the CURP belongs to.
  Order of the checks: number 0–99 and CURP format/notice (400), tournament and entry (404), team scope
  (403), open tournament (409), number in use (409), then the player and its rules (409).
- A player already active in the tournament → `409 ROSTER_PLAYER_ALREADY_REGISTERED`. Only the board gets
  `details.teamEntryId` (the team where it is); a manager sees only "already registered".
- `transfersPerPlayer`: the distinct teams of a player in the tournament (entries not `rejected`) may not
  exceed setting + 1 (`409 ROSTER_TRANSFER_LIMIT_REACHED`); with 0, a player released from one team cannot
  join another.
- `oneCategoryPerSeason`: when on, a player active in another tournament of the same season is refused
  (`409 ROSTER_ONE_CATEGORY_PER_SEASON`).
- Concurrent proposals: the transaction bumps the tournament revision and an internal
  `players.rosterRevision` of the player, so two proposals of the same player serialize and the second
  sees the first; the unique indexes are the last barrier. Two new players with the same new CURP: the
  loser retries once and is linked to the winner's player.
- Reading a roster: the board, the scorers and the team's managers (`403` for another manager).
- A manager may save the **first** CURP of a player active on one of its teams (`PUT .../identity`
  without `replace`); correcting a stored CURP and reading it stay board only.
- Audit: `rosterEntry.proposed` with `reason` `existing` / `created` / `matchedByCurp`; a proposal of a new
  player with a CURP that ends in a 409 records `rosterEntry.proposalRejected` (see CURP privacy). Never a
  CURP or its fingerprint in logs, audit or error details.

### Board decisions [D] (built)

- Only the board (or a super admin) approves or rejects a `proposed` entry, in place on the roster
  (`PATCH .../roster-entries/:id/status`), while the tournament is `draft` or `active`
  (`409 TOURNAMENT_CLOSED` otherwise). Managers and scorers get `403`; an entry of another team entry or
  league answers `404 ROSTER_ENTRY_NOT_FOUND`.
- Each decision sends the `revision` it read: an older one → `409 ROSTER_ENTRY_REVISION_CONFLICT` (the
  screen offers to reload); an entry that is no longer `proposed` → `409 ROSTER_STATUS_TRANSITION_INVALID`.
  The only other transition is the release (below).
- **Approve:** the player needs a CURP, or the board writes the reason of an exception
  (`409 ROSTER_CURP_REQUIRED` otherwise); the exception is stored on the entry and only the board sees
  its text. The rules are checked again, because the state may have changed since the proposal
  (transfers, one category per season), and the number must be free among the team's approved players
  (`409 ROSTER_NUMBER_TAKEN`; the unique index of approved numbers is the last barrier). The decision locks
  the tournament and the player like a proposal, so it serializes with proposals and other decisions.
- **Reject:** needs a reason for the team; the entry becomes `rejected` (inactive), so the player is free
  for another team and the entry does not count as a team change.
- **Who sees the reasons:** the reason of a rejection is written for the team, so everyone who reads the
  roster sees it (board, scorers, the team's managers). The reason of a CURP exception is board only.
  Both are short texts (1–300 characters) and the screen asks not to write personal data in them; the
  audit entries (`rosterEntry.approved` with `reason` `withCurp` / `curpException`, `rosterEntry.rejected`)
  name the changed fields, never the texts.
- **Dates on the team:** an approval stores `from`, the league date (`America/Merida`) of the day it
  happened. Entries approved before this existed have no `from`; nothing is backfilled.
- **Roster deadline:** not applied to decisions. Rules say the proposal date counts, not the approval
  date, and there is no deadline for additions yet; the deadline belongs to the score sheet flow
  (provisional players), which is not built.

### Releases and history [D] (built)

- **Who releases:** the board (or a super admin) and the **manager of that team**, on an `approved` entry,
  with the same route (`PATCH .../roster-entries/:id/status`, `status: released`). A scorer may not
  (`403`): the scorer records games, not roster changes. A manager of another team gets `403`; another
  league or entry `404`. A manager still cannot approve or reject (`403`).
- **Rules:** needs a reason for the team (1–300 characters, no personal data); sends the `revision` it
  read (`409 ROSTER_ENTRY_REVISION_CONFLICT`); only while the tournament is `draft` or `active`
  (`409 TOURNAMENT_CLOSED`); runs in one transaction that locks the tournament and the player.
- **Effect:** `released`, inactive, `to` = the league date of the release. The number is free again and
  the player may be proposed again. The released entry still counts as a team in `transfersPerPlayer`:
  with 0 the player may come back to the **same** team, not join another one.
- **Final:** `rejected` and `released` never change again (`409 ROSTER_STATUS_TRANSITION_INVALID`).
- **Audit:** `rosterEntry.released` with `changedFields` `status`, `reason`, `to`; never the text.
- **Hidden players:** an entry linked by CURP hides its player only while the board never approved it
  (`proposed`, `rejected`). Once approved the team already knew who it is, so a released entry keeps the
  player's name for managers and scorers.
- **Roster history (screen):** the roster lists rejected and released entries apart, under "History",
  with the dates on the team and the reason.
- **Player history** (`GET /organizations/:id/players/:playerId/roster-entries`, newest first, paginated):
  the board sees every entry; a scorer every entry except the hidden ones; a manager only the entries of
  its own teams, except the hidden ones (so it may be empty). A player of another league → `404
PLAYER_NOT_FOUND`. Shown on the player's page with tournament, team, number, status and dates.

### Settings

| Setting                            | Initial value                                         |
| ---------------------------------- | ----------------------------------------------------- |
| Roster deadline                    | Tuesday 23:59 (league time zone) for Sunday games [P] |
| Minimum appearances for playoffs   | 5 [D, configurable]                                   |
| What counts as an appearance       | Being on the score sheet [D]                          |
| Teams per player in the tournament | 1 [D]                                                 |
| One category per season            | No, for now [D]                                       |
| Team changes per player            | 0 [D]                                                 |

### Flow [P]

1. **Game:** the scorer captures everyone who played. Anyone not on the roster enters as **provisional** (name and number).
2. **Until the deadline:** manager or scorer completes the provisional player's data or links them to an existing player.
3. **Proposed:** the board approves or rejects. The proposal date counts, not the approval date, so a slow board does not punish the team.
4. **Deadline passed without completing:** the system flags a **possibly ineligible player** and notifies the board.
5. **The board decides:** forfeit, extension or exception. Never automatic; the reason is required and audited.

Roster entry states: `provisional` → `proposed` → `approved`, or `rejected` / `released`.

The board can publish the score before the deadline; the game shows "roster under review" until it closes.

### Risks

- Adding players after the game could register someone who did not play. Mitigation: the scorer writes the
  name during the game and the late registration must match; the score sheet photo is the evidence.
- Frequent extensions: show the board how many each team has had.

## Eligibility for playoffs [P]

- Automatic counter per player: "3 of 5 games". Public on the player page [D].
- Appearances count in published games with an approved player.
- A board member can enable a player with a reason (exception).
- Being on the roster is not playing: the player must appear on the score sheet [D].
- The counter belongs to the player and follows them if they change teams [D]. Total = appearances +
  credits, computed, not editable.

**Consequence:** the quick capture must include the **list of participants** of both teams; without it
there is no eligibility control.

### Team that joins mid-tournament [D]

No debut credits. If needed, the minimum is lowered **for the whole tournament**: one value, the same
for everyone. The board changes it with a reason [P]; raising it mid-tournament shows a warning because it
may exclude players who were already eligible [P].

## Player identity

- **[D]** Today the league identifies players only by name. The app uses the **CURP** (unique across
  teams) and the **number** (identifies within the team). Lineups are given with name and number.
- [D] The number is unique among the team's active players and belongs to the roster entry (the team
  number). Players may wear other jerseys, so the number on the score sheet is not an identifier; see
  [player numbers](scoring.md#player-numbers-d).
- [P] CURP is required to approve, not to play: the provisional player completes it before the deadline.
- [P] Format and check digit are validated. That does not prove it belongs to the person. The contracts
  package (`isValidCurp`) checks the RENAPO structure, a birth date that exists (century from the
  differentiator), the state code and the check digit, on the value normalized by `normalizeCurp`
  (trimmed, uppercase, Unicode NFC). Sex `X` and `Ñ` are accepted.
- [P] No CURP: board exception with a reason.
- [P] The CURP reveals birth date, sex and state. It is stored encrypted, plus a keyed fingerprint (HMAC)
  for the unique index; masked on screen; never in the portal, printed lineups, logs or URLs.
- [P] The manager enters it and afterwards only sees it masked; the board can see it and the access is audited.
  Built for the board: "Ver CURP" shows the full value for 30 seconds (`playerIdentity.revealed`), and
  "Buscar por CURP" finds the player of the league who has it (`player.searchedByCurp`). If the audit entry
  cannot be written, the CURP or the player is not returned.
- [P] If it is already registered, the manager only sees "already registered in the tournament"; the board sees the detail.
- [D] Before a claim, the board can search the CURP in other tournaments of the league; the search is audited.

### Duplicate players [P]

- Unique index: one CURP, one active team per tournament. The database prevents it.
- The CURP makes the player unique [D]. Provisional players without CURP get a warning about similar names.
- The board resolves and can merge duplicates.

## Special games

### Forfeits [D]

- The score is 9-0 for the team that did not commit the offense; the offending team loses.
- The 9-0 runs count in the score, not in player stats, and not in tie-breakers.

| Case                                     | Appearances                                                                                        | Stats                                     |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| Played and forfeited (ineligible player) | Those on the score sheet, except the ineligible player [D]                                         | Count, except the ineligible player's [D] |
| Not played; one team showed up           | It hands in a lineup: those players get an appearance and the rest of the roster gets a credit [D] | None                                      |
| Not played; the absent team              | None [P]                                                                                           | None                                      |
| Nobody showed up                         | None [D]; the board decides whether it is replayed or both lose                                    | None                                      |

[P] The credit only reaches players on the roster before the game (proposed or approved; counts once approved).

### Rain [D]

A game is valid after a configurable inning; otherwise it is replayed. [P] The score sheet of the voided
game is kept but adds no stats or appearances.

### Ties [D]

- No ties for now; a winner must be decided: extra innings or a coin toss. Built for the quick
  capture: equal runs need the coin-toss winner, refused when the tournament only plays extra innings
  ([result capture](#result-capture-scorer-d-built-draft-and-submission)).
- [P] Configurable per tournament: extra innings up to a limit, then a coin toss; optional runner on second.
- [P] The result records the method (`extraInnings` or `coinToss`), who decided and why. Extra-inning stats
  count; the coin only decides the winner.

### Team that withdraws [D]

- Disqualified. Its wins and losses are frozen, and so are its rivals' in games already played.
- Its pending games do not count. [P] They become `cancelled`; the team appears in standings as disqualified, without a place.
- [P] Stats and appearances from played games are kept.
- Its players become free to join another team and keep their counter.

## Standings [P]

Teams may end with a different number of games: order by winning percentage (PCT) and show GP, W, L and
games behind. Tie-breakers: pending with the league.

## Seasons and tournament dates [D]

- Seasons are annual: one per calendar year, for example "Season 2026".
- A tournament belongs to the season of the year it **starts** in: its `startsOn` falls inside the
  season's year, and its `endsOn` may go into the next year. A tournament from December 2026 to January
  2027 belongs to season 2026.
- [P] `endsOn` is no later than the end of the following year, a guard against typos.
- The board closes a season by hand (`active` → `finished`); nothing closes it on its own. Until then,
  games can still be replayed or made up after December 31 (rain, postponed).
- When the calendar year has ended and the season is not `finished`, the admin shows an alert: the year
  has ended, close the season when its games are done. It is computed from the year and today's date in
  the league's time zone, not stored.
- No tournament can be created in, or moved to, a `finished` season. Its optional name can still be
  edited (it is only a label), so a typo can be fixed after closing.
- A tournament that already belongs to a `finished` season can still be edited (name, slug, category,
  dates, with the same date rules): only creating into the season is blocked, and the season of a
  tournament never changes.
- Season states: `planned` → `active` → `finished`. Tournament states: `draft` → `active` → `finished`,
  or `cancelled` from `draft` or `active`. No way back in either.
- Only a `draft` tournament is deleted (`TOURNAMENT_NOT_DRAFT` otherwise), and only while no team is
  registered in it (`TOURNAMENT_HAS_TEAMS`); otherwise it is cancelled. Teams join only a `draft` or
  `active` tournament, and only while they are active (`TEAM_INACTIVE`). A team deactivated after it
  joined keeps its entry: the check applies when it joins, not afterwards.

## Scheduling games [D] (built)

Built in B3 (PR2 and PR3). The board schedules a game by hand (`POST …/tournaments/:id/games`), edits it,
postpones, reschedules or cancels it; every member of the league lists the games of a tournament and sees
their statuses, umpires and history. The schedule generator comes later ([schedule
generation](#schedule-generation)).

- **What a game is:** two different team entries of the tournament (home and away), an active venue of
  the league, and a start given as the league's date and time (`America/Merida`), stored as a UTC instant.
  Optional: up to 4 umpires ([umpire assignment](#umpire-assignment-d)) and one scorer ([scorer
  assignment](#scorer-assignment-d)).
- **Date rule (option A):** the league date of the start must be within the tournament's `startsOn`–`endsOn`
  (`400 GAME_DATE_OUTSIDE_TOURNAMENT`); past dates are allowed, so a game can be recorded late. On an edit
  it is checked only when the start changes; a reschedule always checks it.
- **Open tournament only:** a `finished` or `cancelled` tournament answers `409 TOURNAMENT_CLOSED` to every
  game write.
- **Statuses:** a game starts `scheduled` and moves along `GAME_STATUS_TRANSITIONS`: `scheduled` →
  `postponed` or `cancelled`, `postponed` → `scheduled` (reschedule) or `cancelled`, `cancelled` is final.
  Postponing needs no date ([game status changes](#game-status-changes-d)).
- **Result statuses (introduced in B4, task 2; capture, review and correction built in tasks 4–7):**
  `submitted` (the assigned scorer sent the result), `returned` (the board sent it back with a comment)
  and `published` (the board approved it). They move along their own `GAME_RESULT_TRANSITIONS`
  (`scheduled` → `submitted`, `submitted` → `returned` or `published`, `returned` → `submitted`,
  `published` final), apart from the board's schedule moves, so capturing and approving stay separate
  steps. `PATCH …/status` never reaches or leaves them: a result status as the target →
  `409 GAME_STATUS_TRANSITION_INVALID`.
- **Result lock:** once a game is `submitted`, `returned` or `published` its schedule is locked: an edit
  (start, venue, teams, umpires or scorer, even a request that changes nothing) or a status change →
  `409 GAME_RESULT_LOCKED`. A cancelled game keeps its own `409 GAME_CANCELLED`. One exception: the
  board may **replace the scorer of a `returned` game** ([a new scorer for a returned
  game](#scorer-assignment-d)), so a game whose scorer lost the role is not stuck waiting for a
  resubmission nobody can send.
- **Reasons and history:** a change of the start, the venue or a team, and every status change, needs a
  reason (1–300 characters) and adds `changeHistory` items ([editing games](#editing-games-d)). Changes of
  the umpires or the scorer need no reason and add no history item.
- **Conflicts:** only `scheduled` games count (a game whose result is in review or published no longer
  blocks its slot), with a gap of `GAME_MIN_GAP_MINUTES` (120, exactly 120
  allowed): teams inside the tournament, venues and umpires across the league; the game itself is left
  out on an edit ([scheduling conflicts](#scheduling-conflicts-d)).
- **Concurrency:** the request of an edit or a status change carries the `revision` it read
  (`409 GAME_REVISION_CONFLICT` otherwise). Every write locks the tournament, and the venue and umpires
  whose slot it checks (internal `revision` counters), so concurrent writes conflict instead of both
  committing.

**Validation order** (each step stops at its error):

1. Input shape (`400 VALIDATION_FAILED`, including a date that does not exist) and the umpire list
   (`400 GAME_UMPIRES_INVALID`), before the transaction.
2. The league (`404 ORGANIZATION_NOT_FOUND`), the tournament and its lock (`404 TOURNAMENT_NOT_FOUND`,
   `409 TOURNAMENT_CLOSED`).
3. On an edit or a status change: the game (`404 GAME_NOT_FOUND`), its revision
   (`409 GAME_REVISION_CONFLICT`), then its status (`409 GAME_CANCELLED` on an edit, then
   `409 GAME_RESULT_LOCKED` on an edit or a status change, then `409 GAME_STATUS_TRANSITION_INVALID` on a
   status change) and the reason (`400 GAME_REASON_REQUIRED`, on
   an edit only when the start, the venue or a team really changes).
4. The pure rules: `400 GAME_TEAMS_SAME`, then `400 GAME_DATE_OUTSIDE_TOURNAMENT`.
5. Both entries (`404 TEAM_ENTRY_NOT_FOUND`), the venue (`404 VENUE_NOT_FOUND`, `409 VENUE_INACTIVE`),
   the umpires (`404 UMPIRE_NOT_FOUND`, `409 UMPIRE_INACTIVE`), the scorer (`409 GAME_SCORER_INVALID`).
6. Double booking: `409 GAME_TEAM_BUSY`, then `409 GAME_VENUE_BUSY`, then `409 GAME_UMPIRE_BUSY`.
7. The write and its audit entry (`game.created`, `game.updated` or `game.statusChanged`, field names
   only).

## Scheduling conflicts [D]

A new game is checked against the `scheduled` games only: a `postponed` or `cancelled` game never
blocks its old slot. Two starts clash when they are less than `GAME_MIN_GAP_MINUTES` (120) apart;
exactly 120 minutes apart is allowed.

1. **Same team** (`409 GAME_TEAM_BUSY`): inside the tournament, neither team entry may play, home or
   away, another game that starts less than 120 minutes before or after.
2. **Same venue** (`409 GAME_VENUE_BUSY`): across every tournament of the league, the venue may not
   have another game that starts less than 120 minutes before or after. Another league's games do not
   count (venues belong to one league).

The team rule is checked before the venue rule: a team clash is inside the tournament the board is
editing, and a venue clash may be in another tournament. Both answers carry `details.gameId` and
`details.tournamentId` of the clashing game, so the web links to it ("Ver partido"). Concurrent writes
are serialized by the tournament lock (teams) and the venue lock (venue, across tournaments); a partial
unique index on `{leagueId, venueId, startsAt}` of `scheduled` games is the last barrier for the exact
same start, and its duplicate key also answers `GAME_VENUE_BUSY` (without `details`).

- [P] The 120-minute slot is an assumption to confirm with the league; it may become a tournament
  setting.
- The same window applies to the umpires of a game ([umpire assignment](#umpire-assignment-d)).
- Not enforced in B3, deferred: the same club (`teamId`) in two tournaments at the same time; a scorer
  booked for two games at once; non-blocking warnings such as "this team already plays this day".

## Editing games [D]

The board changes the start (league date and time), the venue or either team of a game
(`PATCH …/games/:id`). Team changes are allowed. Past dates are allowed.

- Only a `scheduled` or `postponed` game changes: a `cancelled` one answers `409 GAME_CANCELLED`, and a
  game of a `finished` or `cancelled` tournament `409 TOURNAMENT_CLOSED`. Editing the date of a
  postponed game keeps it `postponed`; putting it back on the schedule is a status change
  ([game status changes](#game-status-changes-d)).
- The request sends the `revision` it read; another one answers `409 GAME_REVISION_CONFLICT` and the
  screen offers "Recargar". The revision is checked before the status: a screen that has not seen a
  change (even a cancellation) gets the conflict, and the reload shows the game as it is.
- `startDate` and `startTime` come together (both or neither), otherwise `400 VALIDATION_FAILED`.
- Every real change of the start, the venue or a team needs a reason (trimmed, 1–300 characters),
  otherwise `400 GAME_REASON_REQUIRED`; a reason of only spaces counts as absent. A field sent with its
  stored value is no change. A request without any real change returns the game as it is: no revision
  increase, no history and no audit entry, and its reason is ignored. A body with only the revision (or
  the revision and a reason) answers `400 VALIDATION_FAILED` (`atLeastOneField`).
- The rules of scheduling run again on the resulting game, each on what moves: two different entries of
  the tournament always; the date within the tournament only when the start changes, and an active
  venue only when the start or the venue changes. So a game left outside a shortened tournament can
  still change only its venue or teams, and a game keeps a venue deactivated since while only its teams
  change.
- Double booking ([scheduling conflicts](#scheduling-conflicts-d)) is checked without the game itself and
  only for a `scheduled` game, since a postponed game holds no slot: the teams when a team or the start
  changes, the venue when the venue or the start changes.
- Each changed field adds one `changeHistory` item (when, field, before, after, reason); the items of
  one request share the instant and the reason. Every member of the league sees the history; who made
  the change is stored but never returned. The form warns not to write personal data in the reason. The
  audit log (`game.updated`) names the fields only, never values or the reason text.

## Umpire assignment [D]

The board assigns umpires when it schedules a game (`POST …/games`, `umpireIds`) or edits one
(`PATCH …/games/:id`, `umpireIds` replaces the whole list; `[]` removes them all). Umpires rotate, so
there are no positions: a game has a plain list of distinct umpires, 0 to `GAME_LIMITS.umpires.maxItems`
(4). Every member of the league sees their names on the game.

- More than 4 or the same umpire twice → `400 GAME_UMPIRES_INVALID` (a rule of the service, like
  `GAME_TEAMS_SAME`; a value that is not an id is `400 VALIDATION_FAILED`). An unknown umpire or one of
  another league → `404 UMPIRE_NOT_FOUND`.
- **A rule applies to what changes.** Only a newly added umpire must be active (`409 UMPIRE_INACTIVE`).
  An umpire deactivated after it was assigned may stay on the game; it is only refused when it is added
  again. Removing an umpire checks nothing. The order of the list is no change (no positions).
- **Busy umpire** (`409 GAME_UMPIRE_BUSY`): across every tournament of the league, an umpire may not have
  another `scheduled` game less than `GAME_MIN_GAP_MINUTES` (120) before or after; exactly 120 minutes is
  allowed, and `postponed` or `cancelled` games do not count. `details` carry the clashing `gameId`,
  its `tournamentId` and the `umpireId`, so the web links to it ("Ver partido"). Checked after the team
  and venue rules, only for a `scheduled` game (a postponed game holds no slot):
  - on a new game and on an edit, for each newly added umpire;
  - for **every** umpire of the game when its start moves (an edit of the start, or a reschedule
    `postponed` → `scheduled`), because moving the game moves the window of the umpires it keeps,
    including a deactivated one, which stays.
- Concurrency: every umpire whose window is checked is locked (its internal `revision` grows, in id
  order, inside the transaction of the game), so two writes that put the same umpire in overlapping
  games of any tournament conflict instead of both committing; a kept umpire is locked without the
  `active` check. A multikey index `{leagueId, umpires, startsAt}` (partial on `scheduled`) serves the
  window query; there is no unique barrier, an umpire may have two games at different times.
- A change of the umpires needs no reason and adds no history item; the audit log (`game.updated`)
  lists `umpires` among `changedFields`, never ids or names. If the same edit also changes the start,
  the venue or a team, the reason rule for those still applies.

## Scorer assignment [D]

The board may name one scorer per game when it schedules it (`POST …/games`, `scorerId`) or edits it
(`PATCH …/games/:id`, `scorerId`; `null` removes it). It is optional. The scorer is an account with an
active `scorer` membership in the league; only that account captures the game
([result capture](#result-capture-scorer-d-built-draft-and-submission)).

- The board picks from `GET /api/organizations/:organizationId/scorers` (board and super admin,
  `Cache-Control: no-store`): `{ userId, displayName?, email }` of every active account with the scorer
  role in the league, sorted by name (nameless last) then email. Nothing else of the account is sent.
- **A rule applies to what changes.** Setting or changing the scorer requires an active scorer membership
  in this league: a board member without the scorer role, a scorer of another league, an unknown account,
  a deactivated account or a removed membership → `409 GAME_SCORER_INVALID`. A value that is not an id
  is `400 VALIDATION_FAILED`. Removing the scorer checks nothing.
- **A stale scorer stays.** If the membership is removed or the account deactivated after the
  assignment, the game keeps its scorer until the board changes it; the web lists it marked "ya no es
  anotador de la liga". The capture checks the membership again, so a stale scorer cannot capture.
- Concurrency: no lock. The membership is checked inside the transaction of the game but not locked, so
  a role removed at the same instant may leave a stale scorer, which the previous rule already tolerates.
- **Who sees it.** Only the board and the super admin receive `scorer` on a game (lists, single game,
  edit and status change answers); scorers and managers never see it, because it carries an email.
- A change of the scorer needs no reason and adds no history item; the audit log (`game.updated`) lists
  `scorerId` among `changedFields`, never ids or emails. A cancelled game refuses it (`409 GAME_CANCELLED`).
- **A new scorer for a returned game.** A `returned` game waits for its scorer to resubmit; if that
  scorer lost the role or the account, nobody could. So the board may change the scorer of a `returned`
  game, and only the scorer: the body of `PATCH …/games/:id` must carry `revision` and a `scorerId` and
  nothing else. Any other field, even with its current value, or a `reason` → `409 GAME_RESULT_LOCKED`
  (the lock rule stays simple: the request is either a pure scorer change or locked). `scorerId: null`
  → `409 GAME_RESULT_LOCKED` too: a returned game needs someone to resubmit it. The new scorer is checked
  as any scorer change (`409 GAME_SCORER_INVALID`), the revision moves (`409 GAME_REVISION_CONFLICT` for
  a stale one), the status stays `returned`, no reason and no history item, audited as `game.updated`
  with `scorerId`. The draft belongs to the game: the new scorer reads it (with the board's comment),
  saves it and submits it; the old scorer gets `403 FORBIDDEN` on the report. The same scorer again is no
  change (nothing written). `submitted` and `published` games stay fully locked (the board returns,
  approves or corrects them instead). The web offers "Cambiar anotador" on a returned game to the board.

## Game status changes [D]

The board moves a game along `GAME_STATUS_TRANSITIONS` (`PATCH …/games/:id/status`), always with a
reason (trimmed, 1–300 characters; missing or blank → `400 GAME_REASON_REQUIRED`):

| From        | To          | Meaning                                                                                |
| ----------- | ----------- | -------------------------------------------------------------------------------------- |
| `scheduled` | `postponed` | Postpone: the date is to be defined; the old start stays in `startsAt` and the history |
| `postponed` | `scheduled` | Reschedule: a new start (date and time required), the venue optional (default: same)   |
| `scheduled` | `cancelled` | Cancel, final                                                                          |
| `postponed` | `cancelled` | Cancel, final                                                                          |

- A game whose result is `submitted`, `returned` or `published` → `409 GAME_RESULT_LOCKED`, before the
  transition.
- Anything else (the same status, anything from `cancelled`, or a result status as the target) →
  `409 GAME_STATUS_TRANSITION_INVALID`.
  The `revision` is checked first (`409 GAME_REVISION_CONFLICT`), as when editing, and the tournament
  must be open (`409 TOURNAMENT_CLOSED`).
- Postponing and cancelling take no date or venue: sending `startDate`, `startTime` or `venueId` →
  `400 VALIDATION_FAILED` (`rescheduleOnly`). A reschedule without `startDate` and `startTime` →
  `400 VALIDATION_FAILED` (`isDefined`).
- A postponed or cancelled game frees its slot. A reschedule takes a slot again, so every rule of
  scheduling runs on the new start and venue: the date within the tournament, an active venue, both
  [double booking](#scheduling-conflicts-d) rules and the busy rule for every umpire of the game
  ([umpire assignment](#umpire-assignment-d)), without the game itself.
- Each change adds a `status` history item and, on a reschedule, `startsAt` and `venueId` items when
  they change, all with the same instant and reason. The audit log (`game.statusChanged`) names the
  fields and carries the target status as its reason code, never the free text.
- A cancelled game is shown without actions; a postponed one reads "Pospuesto (fecha por definir)". A
  game whose result is in review or published reads "Enviado", "Devuelto" or "Publicado", without
  actions.

## My games (scorer)

The scorer assigned to a game finds it in "Mis partidos" (N1), the start of the capture.
`GET /api/organizations/:organizationId/my-games` (scorer role of the league; `Cache-Control: no-store`)
lists the games of the league whose `scorerId` is the caller, in every open tournament (`draft` or
`active`: a finished or cancelled tournament can no longer be captured, so its games are hidden), by start then id,
paged with `?page&limit` like every list.

- Without `status` it lists `scheduled` (to capture), `returned` (sent back by the board) and
  `submitted` (waiting for review); `?status=` takes one of those or `published`. Postponed and
  cancelled games are never listed; any other value → `400 VALIDATION_FAILED`.
- Each item carries the tournament (id and name), the start (UTC instant plus the league date and
  time), the status, the `revision`, the venue and both teams. No umpires, history or scorer: nothing of
  other people.
- The board, a manager or a scorer of another league → `403 FORBIDDEN`. The service checks again that
  the caller holds an active `scorer` membership (`hasActiveMembership`); without it the page is empty,
  not an error. A super admin passes the route in any league, so a super admin without the role, or
  whose role was removed, gets an empty page even if games still name it ([a stale scorer
  stays](#scorer-assignment-d)).
- Index: `games {leagueId, scorerId, startsAt, _id}`, partial on `scorerId` existing, not unique.

## Result capture (scorer) [D] (built: draft and submission)

From "Mis partidos" the assigned scorer opens "Capturar" on a `scheduled` or `returned` game (N2, quick
capture), saves a draft as many times as needed and submits it to the board's review
([result review](#result-review-board-d)).

- **Save the draft.** `PUT /api/organizations/:organizationId/tournaments/:tournamentId/games/:gameId/report`
  (scorer role; `Cache-Control: no-store`) with `{revision?, result, participants}`. Checks, in order:
  the tournament of the league (`404 TOURNAMENT_NOT_FOUND`), open (`409 TOURNAMENT_CLOSED`), the game
  (`404 GAME_NOT_FOUND`), the caller is the game's `scorerId` with an active `scorer` membership
  (otherwise `403 FORBIDDEN`: a stale scorer and a super admin are refused), the draft's `revision`
  (absent or `0` for the first save; a mismatch → `409 GAME_REPORT_REVISION_CONFLICT`), the game is
  `scheduled` or `returned` (`409 GAME_NOT_CAPTURABLE`) and its league date has arrived
  (`409 GAME_NOT_STARTED`). The tournament is locked in the transaction, so two saves are serialized.
- **One draft per game.** It belongs to the game, not to the person: a scorer assigned later finds and
  continues it. A draft has no version number; it gets one when it is submitted. No audit entry for a
  draft.
- **Result.** Only `type: regular` for now. Runs 0–99 per team and innings 1–20, integers
  (`400 VALIDATION_FAILED`). Equal runs need `tiebreak: {method: coinToss, winnerEntryId}` with one of
  the two teams (`400 GAME_RESULT_TIED`); a tiebreak with different runs → `400 VALIDATION_FAILED`
  (`result.tiebreak`). A coin toss in a tournament whose tiebreak is `extraInnings` →
  `409 GAME_TIEBREAK_NOT_ALLOWED` (the winner of extra innings is the one with more runs).
- **Participants.** At least one per team and each roster entry once (`400 GAME_PARTICIPANTS_INVALID`);
  each player once too: a player transferred between the two teams of the game may be on both rosters
  that day but plays for one, so two of their entries → `400 GAME_PARTICIPANTS_INVALID` with
  `details.rosterEntryIds`, checked after the eligibility (the unique appearances index only defends
  against a race); more than 100 → `400 VALIDATION_FAILED`. Each must be an entry of its side's team
  that may play on the game's date: `proposed` or `approved`, or `released` on or after that date;
  the entry may have been added after the game (decided 2026-12-31: no `from` check), but its
  appearance only counts once the player is approved at some point; anything else →
  `409 GAME_PARTICIPANT_INVALID` with `details.rosterEntryId`. The player and the team number are copied
  from the entry; the client sends only `sheetNumber` (optional text, 1–10 characters, as written on the
  sheet).
- **Submit.** `POST …/report/submission` (scorer role; `200`, `Cache-Control: no-store`) with
  `{gameRevision, reportRevision}`, the revisions the screen showed. One transaction, the tournament
  locked first and then the game written. Checks, in order: the tournament and its being open, the game,
  the assigned scorer (as when saving), the game's `revision` (`409 GAME_REVISION_CONFLICT`, before the
  status, so a stale screen reloads), the game `scheduled` or `returned` — the sources of `submitted`
  in `GAME_RESULT_TRANSITIONS` — (`409 GAME_NOT_CAPTURABLE`, the same code as saving: an already
  submitted game is no longer capturable), its date reached (`409 GAME_NOT_STARTED`), a draft
  (`404 GAME_REPORT_NOT_FOUND`) at `reportRevision` (`409 GAME_REPORT_REVISION_CONFLICT`), then every
  rule of a save again on the stored draft, with the same codes: the roster or the tournament's tiebreak
  may have changed since it was saved.
- **What a submission writes.** The draft becomes version N (the highest version of the game + 1, so 1,
  2… after each return; the unique version index backs it), `submitted` and immutable, with
  `submittedBy` (never returned), `submittedAt` and `result.winnerEntryId` (more runs, or the coin-toss
  winner). No draft remains: after a return, the next save creates a new one. The game moves to
  `submitted` with the next `revision` (so a schedule edit from the old one gets
  `409 GAME_REVISION_CONFLICT`, and one from the new one `409 GAME_RESULT_LOCKED`) and a `status` history
  item whose reason is the code `resultSubmitted` (shown translated). Audit `gameReport.submitted` with
  the field names only. Any failure rolls everything back. The answer is
  `{report, game: {status, revision}}`, so the screen needs no reload. Afterwards saving answers
  `409 GAME_NOT_CAPTURABLE` and `GET …/report` returns the submitted version.
- **Read.** `GET …/report` returns the draft or, without one, the latest version
  (`404 GAME_REPORT_NOT_FOUND` when there is neither). `GET …/report/roster` returns, per side, the
  entries that may play on the game's date. Both answer the board (and super admin) and the assigned scorer;
  anyone else of the league → `403 FORBIDDEN`. For anyone but the board a player linked by CURP and not
  approved yet is hidden (`player: null`), as on the roster ([CURP privacy](#curp-privacy)).
- **Screen.** Steppers for the runs, the innings, the coin-toss winner only while the runs are equal,
  and a checklist of players per team with the optional sheet number. A returned game shows the board's
  comment (also on the new draft that corrects it: `GET …/report` gives the draft the comment of the
  returned version, read from it, never copied). A conflict offers "Recargar". "Enviar a revisión" is enabled only with a saved draft and no
  unsaved change; it confirms in a dialog with the summary and "Una vez enviado no podrás cambiarlo",
  then the page is read-only: "Enviado a revisión el …" and the summary.

## Result review (board) [D] (built)

From the games of the tournament the board opens "Revisar" on a `submitted` game (D9): the score, the
players of each team with the sheet number, informational warnings (a `proposed` player, a sheet number
different from the team number, a player the roster no longer lets play that day), then "Aprobar y
publicar" or "Devolver al anotador", each confirmed in a dialog.

- **Endpoints.** `POST …/games/:gameId/report/return` with `{gameRevision, reportRevision, comment}` and
  `POST …/report/approval` with `{gameRevision, reportRevision}`; board (and super admin) only, `200`,
  `Cache-Control: no-store`, answer `{report, game: {status, revision}}`.
- **Checks, in order.** One transaction, the tournament locked first: the tournament of the league
  (`404 TOURNAMENT_NOT_FOUND`), open (`409 TOURNAMENT_CLOSED`), the game (`404 GAME_NOT_FOUND`), its
  `revision` (`409 GAME_REVISION_CONFLICT`), the game `submitted` (`409 GAME_STATUS_TRANSITION_INVALID`),
  the latest version `submitted` (`404 GAME_REPORT_NOT_FOUND`) at `reportRevision`
  (`409 GAME_REPORT_REVISION_CONFLICT`). Two boards deciding at once: the second gets
  `409 GAME_REVISION_CONFLICT`.
- **Return.** The comment is required once trimmed (`400 GAME_REASON_REQUIRED`, checked after the status,
  as a game's reason) and up to 500 characters (`400 VALIDATION_FAILED`). The version becomes
  `returned` with `reviewComment`; the game moves to `returned` (next `revision`, history reason
  `resultReturned`). Audit `gameReport.returned` with the field names, never the comment. The comment is
  read only by the board and the game's scorer; the scorer finds the game under "Devueltos".
- **Approve.** Every rule of a submission runs again on the version (roster eligibility on the game's
  date, the tournament's tiebreak), with the same codes. The version becomes `approved` (`approvedBy`,
  `approvedAt`; never returned); the game gets `result` (score, innings, type, winner, coin toss) and
  moves to `published` (history reason `resultPublished`); each participant gets one appearance of type
  `scoresheet`. Audit `game.published`; when the approver is the account that submitted the version,
  the entry carries the reason `selfApproved` (allowed, but visible). Write order: version, appearances,
  game, audit; any failure rolls everything back. A duplicated appearance (unique index) →
  `409 GAME_REPORT_REVISION_CONFLICT`.
- **Visibility.** `GameResponse.result` is shown to every member of the league once the game is
  `published`. `GET …/games/:gameId/participants` (`no-store`) returns who played, from the approved
  version, to the board, the scorers of the league and the managers of either team; anyone else →
  `403 FORBIDDEN`; before publication → `404 GAME_REPORT_NOT_FOUND`. The CURP privacy rule applies
  (`player: null` for a player not approved yet, except for the board).
- **Appearances.** One per player per game (`appearances {leagueId, gameId, playerId}` unique). They feed
  the playoff minimum later; counting is not built yet.

## Result correction (board) [D] (built)

A published result never goes back to the scorer: the board corrects it. From the games of the tournament
the board opens "Corregir resultado" on a `published` game: the capture form prefilled with the published
version, a required reason, and a confirmation with the score before and after ("5-3 → 6-3").

- **Endpoint.** `POST …/games/:gameId/report/correction` with `{gameRevision, result, participants,
reason}` (`result` and `participants` exactly as a draft: the same limits; the client never sends the
  player or the team number, the whitelist refuses them); board (and super admin) only, `200`,
  `Cache-Control: no-store`, answer `{report, game: {status, revision}}` as a review.
- **Tournament.** Allowed while the tournament is open **or finished** (a mistake found after the last
  game is still fixed); a `cancelled` tournament → `409 TOURNAMENT_CLOSED`. The tournament is locked first
  and then the game, as every game write.
- **Checks, in order.** The tournament of the league (`404`), not cancelled (`409 TOURNAMENT_CLOSED`), the
  game (`404`), its `revision` (`409 GAME_REVISION_CONFLICT`), the game `published`
  (`409 GAME_STATUS_TRANSITION_INVALID`, the code of a review of a game in another status), the reason
  (1–300 characters once trimmed: empty → `400 GAME_REASON_REQUIRED`, longer → `400 VALIDATION_FAILED`),
  the latest version `approved` (`404 GAME_REPORT_NOT_FOUND`, a broken invariant), then every rule of a
  save on the corrected report against the roster and the tournament **as they are now** (the same codes:
  `GAME_RESULT_TIED`, `GAME_PARTICIPANTS_INVALID` with `details.rosterEntryIds` for one player marked
  twice, `GAME_TIEBREAK_NOT_ALLOWED`, `GAME_PARTICIPANT_INVALID`), and finally that something changes: the
  runs, the innings, the coin-toss winner or the participants (side, roster entry and sheet number, in any
  order); otherwise `400 GAME_CORRECTION_UNCHANGED`.
- **What it writes, in one transaction.** The approved version becomes `superseded` (kept, readable by
  the board in the data); the correction is stored as the next version (`version` = highest + 1), `manual`,
  directly `approved`, with `correctionReason` and the board account as both `submittedBy` and
  `approvedBy`; the game's appearances are deleted and one `scoresheet` appearance per new participant is
  inserted; the game keeps `published` with the new `result` (winner by runs or coin toss, the new version)
  and a history item `{field: result, from: "5-3", to: "6-3"}` (home-away runs; a correction of only the
  innings, the coin toss or the players keeps the same score on both sides) whose reason is the code
  `resultCorrected`; then `game.resultCorrected` is audited with `changedFields` `result` and/or
  `participants`. The free-text reason is never in the history every member reads nor in the audit log: it
  stays on the version, read by the board and the game's scorer (`GET …/report`). Any failure rolls
  everything back. Two corrections at once: the second gets `409 GAME_REVISION_CONFLICT` (or
  `GAME_REPORT_REVISION_CONFLICT`).
- **Visibility.** Unchanged: `GameResponse.result` shows the corrected score to every member, the
  participants endpoint lists the new players, and `GET …/report` gives the board the corrected version.

## Schedule generation

**[D]** The system generates the games: at least round robin with a number of rounds, and by groups.

| Format                          | How it works                            | Games with n teams    |
| ------------------------------- | --------------------------------------- | --------------------- |
| Round robin                     | Each pair meets r times (rounds)        | r × n(n−1)/2          |
| Groups                          | Round robin inside each group, r rounds | Sum of each group     |
| Groups with cross games (later) | Plus games between groups               | Configurable          |
| Playoffs (later)                | Brackets, best-of-k series              | Depends on qualifiers |

With one round: 8 teams = 28 games in 7 matchdays; 12 teams = 66 in 11. With an odd number, one team rests each matchday.

**Inputs [P]:** registered teams and, with groups, their assignment (manual or draw); rounds; game days
(weekday, start date, dates without games); time slots per venue; optional home venue and unavailable times per team.

**Algorithm [P]:**

1. Pair teams with the circle method: each team plays once per matchday.
2. Alternate home and away, and swap them in the second round.
3. Assign venue and time fairly.
4. Produce a **draft**: the board sees conflicts, moves games and publishes.

**Mid-tournament changes [P]:** regenerate only future games without a result; played games are never
touched. A joining team gets games proposed in future matchdays; a withdrawing team's pending games are
cancelled; a postponed game stays pending for rescheduling.

## Visible rules

- **[D]** Rules and their settings must be readable by everyone; managers do not edit them.
- [P] A "Tournament rules" page generated from the settings, so it always matches what the system applies:
  minimum appearances and what counts, roster deadline, rain minimum inning, forfeits, game and standings
  tie-breakers, schedule format and rounds, allowed team changes.
- [P] Below it, the league's written rulebook. Each change shows date, previous value and reason.
- **[D]** The board changes the settings of a tournament with a required reason (1–500 characters).
  Every setting that really changes is kept in the tournament's history with the date, who changed it,
  the previous value, the new value and the reason; a setting sent with its current value is not
  recorded, and a change that changes nothing is rejected. Optional settings (rain minimum inning,
  regulation innings) can be removed again.
- **[D]** Only `draft` and `active` tournaments change settings. A `finished` or `cancelled` tournament
  keeps them as they were (`TOURNAMENT_CLOSED`); the status of the season does not matter.

## Team managers [D]

- A manager is an account with the `manager` role scoped to one team of the league (membership scope
  `{ type: 'team', id }`). An account may manage several teams; a team may have several managers.
- The board of the league assigns and removes the managers of its teams ("Managers de …" on each team).
  The account must already exist and be active: accounts are created only by a super admin. The board
  names it by its exact email; an unknown or deactivated account gets the same answer (`USER_NOT_FOUND`).
- A deactivated team cannot get new managers (`TEAM_INACTIVE`); its managers can still be removed.
- A manager sees its own teams on the league home ("Mi equipo") with the draft or active tournaments they
  are registered in, and acts only on its team: every endpoint that writes a team's data checks the scope
  (`TeamAccessService.assertCanManageTeam`); the board and a super admin act on every team.
- An assignment or removal takes effect on the manager's next request (memberships are read on every
  request) and is audited as `membership.created` / `membership.deleted`, without the email.
- Residual risk, accepted: the assignment answers whether an active account has an email, so a board
  member could probe emails. It is limited by board access, by its own rate limit (30 per client in
  15 minutes) and by the audit entries of the successful ones.

## CURP privacy

- **[D]** The system shows a statement: the CURP is used only to identify the player across tournaments.
- [P] It is part of the privacy notice and must be accepted before storing it, with date and notice
  version. Final text pending legal review. Draft (Spanish, as users will see it):

> Tu CURP se usa únicamente para identificarte como jugador y evitar registros duplicados entre torneos.
> No se publica, no se comparte con otros equipos y no se usa para ningún otro fin.

- **[D] What a manager learns from a CURP.** Typing a CURP must not be a way to find out whose it is
  (the search by CURP is board only and audited):
  - A new player whose CURP is already registered is linked to that player, but for anyone except the
    board the answer and the roster show "Jugador existente de la liga (pendiente de aprobación)" with no
    id or name (`playerId: null`, `player: null`) until the board approves the entry. Once approved, the
    team sees the player like any other on its roster, and its managers may act on it (for example save
    a first CURP). A rejected linked entry stays hidden.
  - One rule decides both what is shown and what a manager may touch: `isRosterPlayerHidden` in the
    contracts (linked by CURP and not approved), used by the API's redaction, and its query form
    `NAMED_TO_MANAGERS`, used by the manager's access to a player.
  - A taken number is checked before the CURP, so it answers the same for any CURP.
  - The hidden player is like any foreign player on every route a manager reaches: saving its CURP
    answers `403 FORBIDDEN` (an entry linked by CURP gives the manager no access to the player until it
    is approved), and reading a player by id answers the same for every player of the league.
  - What still answers differently, and is accepted as residual risk (noisy, rate limited, audited):
    - a proposal whose CURP belongs to a player active in the tournament answers "already registered"
      (or a transfer or category rule);
    - a manager who proposes, one by one, the players of the league list by id gets "already
      registered" for the hidden one (it is already on the manager's team);
    - a manager's first CURP save answers `409 PLAYER_CURP_TAKEN` for a CURP another player has.
  - Each of those answers is recorded after the rollback: `rosterEntry.proposalRejected` (team entry) for
    any refused proposal with a CURP and any refused proposal of an existing player by someone who is
    not the board, and `playerIdentity.setRejected` (player); `reason` the code, the actor, never the
    CURP. Proposals have their own limit of 120 per client in 15 minutes (a board captures whole rosters,
    and managers may share a field Wi-Fi or carrier NAT); saving a CURP, 30 per client in 15 minutes.
  - A manager who types somebody else's CURP to claim that player is stopped by the board's approval:
    the board sees the linked player, its other entries and the `linkedByCurp` mark before approving.
- **[P]** The CURP of a minor (under 18 today, in the league's time zone, by the birth date in the CURP)
  is rejected and not stored until the league confirms how a parent or guardian gives consent.
  Leagues do not store a time zone yet: `America/Merida` applies to all (`LEAGUE_TIME_ZONE` in the
  contracts). Someone born on February 29 turns 18 on March 1 when that year is not a leap year.
