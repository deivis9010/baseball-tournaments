# Data model

MongoDB. Everything is **[P]** unless marked **[D]**. Collection, field and value names are in English
[D]; see the [glossary](../glossary.md).

## Hierarchy

**League** → **Season** (2026) → **Tournament** (Aluminum 2026) → **TeamEntry** → **RosterEntry** and **Game**

- **[D]** Categories (Aluminum, Wood, Infantil, 2da fuerza, 1ra fuerza…) are a catalog each league
  manages, not a fixed list. A tournament references one category with `categoryId`.
- **[D]** A CURP can be on only one team per tournament.
- Playing two tournaments of the same season (Aluminum and Wood) is allowed for now. It is the optional
  rule `oneCategoryPerSeason`; when enabled, the service checks it on registration, because an index
  cannot depend on configuration.
- The `Player` is unique in the league, so the board can verify claims across tournaments.

```mermaid
erDiagram
  LEAGUE ||--o{ SEASON : has
  LEAGUE ||--o{ CATEGORY : defines
  CATEGORY ||--o{ TOURNAMENT : classifies
  SEASON ||--o{ TOURNAMENT : contains
  TOURNAMENT ||--o{ SCHEDULE : generates
  TOURNAMENT ||--o{ TEAM_ENTRY : admits
  TEAM ||--o{ TEAM_ENTRY : joins
  TEAM_ENTRY ||--o{ ROSTER_ENTRY : includes
  LEAGUE ||--o{ PLAYER : recognizes
  PLAYER ||--o| PLAYER_IDENTITY : protects
  PLAYER ||--o{ ROSTER_ENTRY : appears
  SCHEDULE ||--o{ GAME : creates
  VENUE ||--o{ GAME : hosts
  UMPIRE }o--o{ GAME : works
  GAME ||--o{ GAME_REPORT : versions
  GAME ||--o{ BOX_SCORE_LINE : publishes
  GAME ||--o{ APPEARANCE : generates
  PLAYER ||--o{ BOX_SCORE_LINE : accumulates
  PLAYER ||--o{ APPEARANCE : counts
  LEAGUE ||--o{ RULEBOOK : publishes
  USER }o--o{ LEAGUE : assigned
  GAME ||--o{ FILE : photo
```

## Collections

All of them carry `leagueId` (except `leagues` and `users`), `createdAt` and `updatedAt`.
**[D]** Domain documents store the organization id as `leagueId`. In the generic base, the league is
an `organization` and user roles are memberships `{ organizationId, role, scope? }` ([ADR 0004](../decisions/0004-generic-domain-boundary.md)).

### Organization

| Collection    | Main fields                                                                                                                                        |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `leagues`     | name, slug, logo, timeZone                                                                                                                         |
| `categories`  | name, slug (optional), description (optional), active                                                                                              |
| `seasons`     | year, name (optional), status                                                                                                                      |
| `tournaments` | seasonId, categoryId, name, slug, sport, status, startsOn, endsOn, **settings**, changeHistory[]                                                   |
| `schedules`   | tournamentId, format, rounds, groups[{name, teamEntryIds[]}], dates, slots[{venueId, weekday, times}], blackoutDates[], status (draft / published) |
| `rulebooks`   | tournamentId (optional), title, version, effectiveFrom, content or fileId, published                                                               |

`tournaments.settings`: `minAppearances` (5) · `oneCategoryPerSeason` (false) · `rainMinInnings` ·
`innings` · `rosterDeadline` {days, time} · `transfersPerPlayer` (0) · `forfeitRuns` (9) · `forfeitCredit`
(true) · `standingsTiebreakers[]` · `gameTiebreak` {method: extraInnings / coinToss /
extraInningsThenCoin, maxExtraInnings}.

- `seasons` [D]: one per calendar year (for example "Season 2026"). The year identifies the season;
  `name` is an optional label, not unique (for example "Temporada 2026 – Copa Gobernador"). Without one,
  the web shows a translated default built from the year; the API never stores a generated name.
  `seasons.status`: `planned` → `active` → `finished`, no way back. The board closes a season by hand; nothing closes it on its own.
- `tournaments.status` [D]: `draft` → `active` → `finished`, plus `cancelled` from `draft` or `active`.
  No way back.
- A tournament is deleted only while it is a `draft` without team entries (`409 TOURNAMENT_HAS_TEAMS`
  otherwise, through the `TOURNAMENT_TEAM_USAGE` port that team entries provide). The check runs in the
  delete transaction, and a registration locks the tournament, so the two conflict and never leave an entry
  without its tournament.
- `tournaments.startsOn` and `endsOn` are dates `YYYY-MM-DD`. [D] A tournament belongs to the season of
  the year it starts in; `endsOn` may fall in the next year. No tournament is created in, or moved to, a
  `finished` season ([seasons and tournament dates](rules.md#seasons-and-tournament-dates-d)).
- The "year has ended" alert for a season not yet `finished` is computed from `year` and today's date in
  the league's time zone, not stored.
- `tournaments.changeHistory[]`: `{at, actorId, field, from, to, reason}`, one item per settings change,
  so the visible rules can show date, previous value and reason. `field` is a top-level setting name
  (`minAppearances`, `rosterDeadline`...); `from` and `to` hold its whole value (an object for
  `rosterDeadline` and `gameTiebreak`), `null` when the setting was absent or is removed. All items of
  one request share `at`. The audit log entry (`tournament.settingsChanged`) only names the settings
  and never holds values or the reason text.
- `categories`: deactivated (`active: false`) instead of deleted when a tournament references them.

### Teams and players

| Collection         | Main fields                                                                                                                                                                                                                       |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `teams`            | name, slug, colors, active, logo                                                                                                                                                                                                  |
| `teamEntries`      | tournamentId, teamId, joinedOn, status (active); withdrawnOn and `disqualified` come with withdrawals                                                                                                                             |
| `players`          | firstName, lastName, normalizedName, bats (optional), throws (optional), revision, rosterRevision, photoId, photoConsent, mergedInto                                                                                              |
| `playerIdentities` | playerId, curpEncrypted, curpHash, noticeVersion, noticeAcceptedAt                                                                                                                                                                |
| `privacyNotices`   | version, text, effectiveFrom                                                                                                                                                                                                      |
| `rosterEntries`    | seasonId, tournamentId, teamEntryId, teamId, playerId, number, positions[], status, active, linkedByCurp, proposedAt, proposedBy, resolvedAt, resolvedBy, reason, curpExceptionReason, revision, from, to, releasedAt, releasedBy |

- `teams.active`: a team is deactivated, never deleted. `logo` is deferred until there is file storage.
- Team managers are not a collection: each one is a core membership `{ organizationId, userId, role: 'manager', scope: { type: 'team', id: teamId } }` (unique per account, league, role and scope), assigned by the board.
- `teams.slug`: chosen by the board (`SLUG_PATTERN`), never generated.
- `teams.revision` and `tournaments.revision`: internal counters, never returned. Registering a team in a
  tournament increases both in its transaction (without moving `updatedAt`), so a concurrent deactivation
  of the team, or a status change, settings change or delete of the tournament, conflicts with the
  registration instead of both committing.
- `teamEntries` [D]: a team of the league registered in a tournament of the same league. Only an `active`
  team joins a `draft` or `active` tournament (`409 TEAM_INACTIVE` / `TOURNAMENT_CLOSED`). `joinedOn` is
  the calendar date `YYYY-MM-DD` of the registration in the league's time zone (`leagueToday`). `status`
  is `active` for now; the enum grows with `disqualified` and `withdrawnOn` when withdrawals exist, so no
  stored value changes. The list answers each entry with its team's name, slug and colors, read with one
  query per page. There is no delete or withdrawal yet.
- `teams.colors`: `{ primary, secondary? }`, each `#rrggbb` stored in lowercase, so `#AABBCC` and
  `#aabbcc` are the same value. An update sends the whole object: colors without `secondary` remove it.
- `players`: never deleted, and two players of a league may share a name. `photoId`, `photoConsent` and
  `mergedInto` are deferred until photos and merging exist.
- `players.normalizedName`: first and last name in lowercase, without accents and with single spaces. It
  serves the search and the order of the list, and the API never returns it.
- `players.bats` and `players.throws`: `right` / `left` / `switch`, absent when unknown.
- `players.revision`: starts at 1 and grows by one with every change. An update sends the revision it is
  based on; an older one answers `409 PLAYER_REVISION_CONFLICT`, so nobody overwrites a change they have
  not seen.
- `players.rosterRevision`: internal counter, never returned and apart from `revision` (an edit of the
  player is not blocked by a proposal). Each roster proposal increases it in its transaction, so two
  proposals of the same player conflict and the retry sees the first one.
- `rosterEntries.status`: `provisional` / `proposed` / `approved` / `rejected` / `released`.
- `active` is true for `proposed` and `approved`, false otherwise.
- `rosterEntries.linkedByCurp`: `true` when a new player's CURP was already registered and the entry
  points to that player. Until the entry is approved, the API names that player only to the board.
- `rosterEntries.teamId`: copied from the team entry, so the manager check needs no extra read.
  `number`: integer 0–99. `positions`: distinct values of `PLAYER_POSITIONS`, at most 10. `revision`:
  starts at 1 and grows with each status change (decision or release); a change sends the one it read (an
  older one → `409 ROSTER_ENTRY_REVISION_CONFLICT`). `proposedBy`, `resolvedBy` and `releasedBy` are never
  returned.
- `rosterEntries.from` / `to`: calendar dates `YYYY-MM-DD` in the league time zone (`America/Merida`),
  stored as strings like the tournament dates: `from` is set by the approval, `to` by the release.
  Entries approved before `from` existed have none (no backfill). `releasedAt` / `releasedBy`: when and
  who (board or the team's manager) released it.
- `rosterEntries.resolvedAt` / `resolvedBy`: when and which board member approved or rejected it.
  `reason`: the reason of a rejection or a release, written for the team (1–300 characters, no personal
  data), returned as `rejectionReason` or `releaseReason` by status (both statuses are final, so an entry
  has at most one). `curpExceptionReason`: why a player without a CURP was approved
  (same limits), returned only to the board; it is stored on the entry, not on the identity, because the
  exception is a decision about this roster and the player still has no CURP.
- `playerIdentities` is a separate collection so no ordinary query loads the CURP. At most one per player;
  the board's CURP exception lives on the roster entry (`curpExceptionReason`), not here.
- `playerIdentities.curpEncrypted`: the normalized CURP, encrypted with the AAD
  `player-identity:<leagueId>:<playerId>` (the lowercase ids of the stored player, never the text of the
  route), so copied to another document it does not decrypt. `curpHash`: its
  fingerprint with the purpose `player.curp:<leagueId>`, only for the unique index
  ([ADR 0014](../decisions/0014-field-encryption.md)) and the search by CURP. The API returns neither. It
  decrypts to mask and, for the board, to reveal the full CURP (`POST .../identity/reveal`), which records
  `playerIdentity.revealed` before answering.
- Search by CURP (`POST .../players/search-by-curp`, board): exact match on `{leagueId, curpHash}`, never
  a decryption loop or a pattern. It records `player.searchedByCurp` with `reason` `found` (and the
  player as `entityId`) or `notFound`, never the CURP or its fingerprint; a text that is not a CURP is
  rejected before the lookup and records nothing.
- `playerIdentities.noticeVersion` and `noticeAcceptedAt`: the privacy notice accepted with the stored CURP.
  Correcting the CURP requires accepting it again and overwrites both.

### Games

| Collection      | Main fields                                                                                                                                                                                                            |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `venues`        | name, address, location, active, revision (internal)                                                                                                                                                                   |
| `umpires`       | name, active, revision (internal)                                                                                                                                                                                      |
| `games`         | tournamentId, scheduleId, group, round, matchday, startsAt, venueId, homeEntryId, awayEntryId, umpires[umpireId], scorerId, status, revision, changeHistory, **result**, rosterDeadlineAt, rosterReview, replaysGameId |
| `gameReports`   | gameId, version, source (manual / ai), level (quick / full), status, result, participants[], linescore, lines[], photos[], submittedBy, approvedBy, reviewComment, correctionReason                                    |
| `boxScoreLines` | gameId, tournamentId, playerId, rosterEntryId, teamEntryId, number, sheetNumber, battingOrder, positions[], ineligible, **batting**, **pitching**                                                                      |
| `appearances`   | tournamentId, gameId, playerId, teamEntryId, type (scoresheet / lineup / credit), reason, by                                                                                                                           |
| `gameIssues`    | gameId, authorId, text, status, response                                                                                                                                                                               |
| `files`         | kind, storageKey, size, visibility, uploadedBy                                                                                                                                                                         |
| `auditLogs`     | actorId, action, entity, entityId, before, after, reason, at                                                                                                                                                           |

- `venues.active`: a venue is deactivated, never deleted. An internal `revision` (never returned) locks a venue while a game is scheduled at it, so a concurrent deactivation conflicts instead of both committing.
- `umpires`: only a name per league (no account, contact data or position: umpires rotate); deactivated, never deleted. An internal `revision` (never returned) locks an umpire while a game assignment is written.
- `games` **[D] built in B3:** `leagueId`, `tournamentId`, `homeEntryId`, `awayEntryId`, `venueId`,
  `startsAt`, `umpires`, `scorerId`, `status`, `revision`, `changeHistory`. **Planned, left out of B3:**
  `scheduleId`, `group`, `round` and `matchday` (with the schedule generator), `result` (built in B4, below), `rosterDeadlineAt`,
  `rosterReview` and `replaysGameId` (with the capture and the game decisions). `scorerId` is optional: the account of an active `scorer` membership when assigned (a removed
  membership leaves it in place, see [scorer assignment](rules.md#scorer-assignment-d)), returned as
  `scorer` only to the board and the super admin.
  `startsAt` is a UTC instant; the API returns it with `startDate`/`startTime` on the league's wall clock
  (`America/Merida`, offset resolved with `Intl`: −06:00 today, but −05:00 in summers up to October
  2022, so historical games keep their real wall time). The league date must be within the tournament's
  `startsOn`–`endsOn` (both required on a tournament); past dates are allowed. New: `revision` (starts at 1,
  returned, optimistic concurrency like `players.revision`) and `changeHistory`.
- `games.changeHistory[]`: `{at, actorId, field, from, to, reason}`, one item per changed field of an
  edit or status change ([editing games](rules.md#editing-games-d), [game status
  changes](rules.md#game-status-changes-d)). `field` is `startsAt`, `venueId`, `homeEntryId`, `awayEntryId`
  or `status`; `from` and `to` are strings: an ISO 8601 instant in UTC for `startsAt`, a game status for
  `status`, an id for the others. All items of one request share `at` and `reason` (1–300 characters). `actorId` is stored and
  never returned; the audit log entries (`game.updated`, `game.statusChanged`) only name the fields.
- `games.umpires`: a plain list of 0 to 4 distinct umpire ids, no position (umpires rotate), in the order
  assigned ([umpire assignment](rules.md#umpire-assignment-d)). The API returns each with its name.
- `games.status`: `scheduled` / `postponed` / `cancelled` (schedule, `GAME_STATUS_TRANSITIONS`) and
  `submitted` / `returned` / `published` (result, `GAME_RESULT_TRANSITIONS`; values introduced in B4 task
  2, set by the capture and the review of B4 tasks 5–6). `returned` replaces the earlier proposed `inReview`;
  `suspended` is not modeled. A game in a result status has its schedule locked
  (`409 GAME_RESULT_LOCKED`; only the scorer of a `returned` game may still change) and no longer counts
  for double booking.
- `gameReports` **[D] built in B4 (draft, submission, review and correction):** `leagueId`, `tournamentId`, `gameId`, `version`
  (absent on the draft; 1, 2… on submitted versions), `source` (`manual`), `level` (`quick`), `status`
  (`draft` / `submitted` / `returned` / `approved` / `superseded`), `result` (`type` `regular`, `homeRuns`, `awayRuns` 0–99,
  `inningsPlayed` 1–20, optional `tiebreak` `{method: coinToss, winnerEntryId}`), `participants[]`
  (`teamEntryId`, `rosterEntryId`, `playerId`, `number`, optional `sheetNumber` text of 1–10 characters),
  `submittedBy` and `submittedAt` (set by the submission), `reviewComment` (1–500 characters, set by a
  return), `approvedBy` and `approvedAt` (set by the approval; never returned), `revision`
  (starts at 1, optimistic concurrency of the draft; the submission adds one), timestamps. One draft per
  game, whoever the scorer is: a scorer assigned later continues it. Status flow: the `draft` becomes the
  next version (`version` = highest + 1), `submitted` and immutable, with `result.winnerEntryId` set;
  a return makes it `returned` (with the comment) and an approval `approved`. A board correction of a
  published game (B4 task 7) adds the next version directly `approved`, with `correctionReason` (1–300
  characters) and the board account as both `submittedBy` and `approvedBy` (same instant as `submittedAt`
  and `approvedAt`), and turns the approved version it replaces into `superseded` (kept). A returned game
  gets a new draft, which is shown with the comment of the returned version.
  `playerId` and `number` are copied from the roster entry, never sent by the client; `leagueId`,
  `source`, `level`, `playerId` and `submittedBy` are never returned. `linescore`, `lines[]` and
  `photos[]` come with the full capture.
- `games.result` **[D] built in B4 task 6:** set when the board publishes (and replaced by a correction,
  task 7, with the new `reportId`, `version` and `publishedAt`): `type` (`regular`), `homeRuns`,
  `awayRuns`, `inningsPlayed`, `winnerEntryId`, optional `tiebreak` `{method: coinToss, winnerEntryId}`,
  plus `reportId`, `version` and `publishedAt` (stored, never returned). Every member sees the score.
  Later: offenderEntryId, decidedBy, reason.
- `appearances` **[D] built in B4 task 6:** `leagueId`, `tournamentId`, `gameId`, `reportId`,
  `teamEntryId`, `rosterEntryId`, `playerId`, `number`, `type` (`scoresheet` for now), `gameDate` (league
  date `YYYY-MM-DD`), `createdAt`. One per participant of the approved version, written in the
  publication's transaction; a correction deletes the game's appearances and writes those of the new
  approved version in its own transaction.
- `result.type`: `regular` / `rainShortened` / `forfeitedByOffense` / `forfeit` / `doubleForfeit` / `voided`. No ties [D].
- `result.tiebreak`: method (`extraInnings` / `coinToss`), decidedBy, reason.
- `batting`: PA, AB, R, H, 2B, 3B, HR, RBI, BB, HBP, SO, SH, SF, SB, CS (in code with full names:
  `plateAppearances`, `atBats`…, see [naming](../standards/naming.md)).
- `pitching`: **outs**, H, R, ER, BB, HBP, SO, HR, decision. Outs are stored instead of decimal innings.
- `batting` and `pitching` are empty in a quick capture.
- `number` is the team number of the roster entry at the time of the game; `sheetNumber` is the
  optional text written on the sheet (for example `23/7`), only for review ([scoring](scoring.md#player-numbers-d)).
- The audit log never contains a CURP, not even encrypted.

## Indexes that protect rules

| Rule                            | Index (unique unless marked)                                                |
| ------------------------------- | --------------------------------------------------------------------------- |
| CURP unique in the league       | `playerIdentities {leagueId, curpHash}`, partial when `curpHash` exists     |
| One team per tournament [D]     | `rosterEntries {leagueId, tournamentId, playerId}`, partial `active: true`  |
| Unique number in the team       | `rosterEntries {leagueId, teamEntryId, number}`, partial `status: approved` |
| Team registered once            | `teamEntries {leagueId, tournamentId, teamId}`                              |
| One line per player and game    | `boxScoreLines {gameId, playerId}`                                          |
| One appearance per game         | `appearances {leagueId, gameId, playerId}` (built)                          |
| Capture version                 | `gameReports {leagueId, gameId, version}`, partial when `version` exists    |
| One draft per game              | `gameReports {leagueId, gameId}`, partial `status: draft`                   |
| Unique email                    | `users {email}`                                                             |
| Category name in the league     | `categories {leagueId, name}`, name collation                               |
| Category slug in the league     | `categories {leagueId, slug}`, partial when `slug` exists                   |
| Tournament slug in the league   | `tournaments {leagueId, slug}`                                              |
| Tournament name in the season   | `tournaments {leagueId, seasonId, name}`, name collation                    |
| Team slug in the league         | `teams {leagueId, slug}`                                                    |
| Venue name in the league        | `venues {leagueId, name}`, name collation                                   |
| Umpire name in the league       | `umpires {leagueId, name}`, name collation                                  |
| Team name in the league         | `teams {leagueId, name}`, name collation                                    |
| One season per year [D]         | `seasons {leagueId, year}`                                                  |
| One identity per player         | `playerIdentities {playerId}`                                               |
| No two games at a venue at once | `games {leagueId, venueId, startsAt}`, partial `status: scheduled`          |
| Umpire not booked twice (read)  | `games {leagueId, umpires, startsAt}`, multikey, partial, **not unique**    |
| Games of a tournament (read)    | `games {leagueId, tournamentId, startsAt, _id}`, **not unique**             |
| Games of a scorer (read)        | `games {leagueId, scorerId, startsAt, _id}`, partial, **not unique**        |

Games have a non-unique `{leagueId, tournamentId, startsAt, _id}` index for the list of a tournament's games
in start order; it also serves the "team busy" check (a range on `startsAt`, the entries filtered on it).
The partial unique venue index serves the "venue busy" check, whose query repeats `status: scheduled`.
It only rejects the exact same start; the 120-minute gap is checked by the service under the venue lock
([rules](rules.md#scheduling-conflicts-d)).
A non-unique multikey `{leagueId, umpires, startsAt}` index, partial on `status: scheduled`, serves the
"umpire busy" check (one index range per umpire); the gap is checked by the service under the umpire
locks ([rules](rules.md#umpire-assignment-d)).
A non-unique `{leagueId, scorerId, startsAt, _id}` index, partial on `scorerId` existing (a game
without a scorer adds no key), serves the scorer's "my games" across the league's tournaments in start
order; the status filter runs on the scorer's few games ([rules](rules.md#my-games-scorer)).

Tournaments also have a non-unique `{leagueId, categoryId}` index for the "category in use" check and the
list filtered by category. The "season has tournaments" check and the list filtered by season use the
`{leagueId, seasonId}` prefix of the name index, so there is no separate index for them.

Team entries lead with `leagueId` like every other domain index, so the tenant filter of every query
uses it; the `{leagueId, tournamentId}` prefix of the unique index serves the list of a tournament's
entries, sorted by `_id` (registration order) in memory: a tournament has a few dozen teams at most.

Roster entries have two read indexes: `{leagueId, teamEntryId, number, _id}` serves the paginated roster
of a team (sorted by number) and the "number in use" check; `{leagueId, playerId, tournamentId}` serves
the rules of a proposal (the player's entries in the league).

Players have a non-unique `{leagueId, normalizedName, _id}` index with the name collation: it serves the
list, sorted by name and then `_id` (the tiebreaker between namesakes), without a sort in memory. The search looks for each word anywhere in `normalizedName`, so it scans the names of
the whole league.

**Name collation.** Names of categories, venues, umpires and teams are unique per league ignoring case (tournament
names per season): their `{leagueId, name}` index uses the collation `{ locale: 'es', strength: 2 }` (`NAME_COLLATION` in
`apps/api/src/modules/league/name-collation.ts`), so "Aluminio" and "ALUMINIO" clash while accents
still count ("Alumínio" is another name). Lists sorted by name use the same collation. Slugs keep the
binary comparison: `SLUG_PATTERN` only allows lowercase.

## Computed, not stored

- **Standings:** from published games, ordered by winning percentage (PCT) and tie-breakers. Runs of a
  9-0 forfeit do not count in tie-breakers [D].
- **Appearance counter:** number of `appearances` of the player in the tournament, credits (`credit`) shown apart.
- **Eligibility:** counter ≥ `minAppearances` with an approved roster entry, or a recorded exception.
- **Leaders and averages:** sum of `boxScoreLines`, with the number of games with a full capture.

If any of these gets slow, add a cache that can be regenerated.

## Operations in a transaction

1. **Publish:** approved capture → `boxScoreLines` + `appearances` + result + audit log.
2. **Correct a published game [D] (built for the quick capture):** new approved version, the previous one
   `superseded`; replaces that game's appearances (and later its lines), its result, a history item and the
   audit entry `game.resultCorrected`.
3. **Withdraw a team:** entry `disqualified`, roster entries `released`, pending games `cancelled`. Played games do not change.
4. **Merge players:** moves roster entries, lines and appearances; if both appear in the same game it stops and the board decides.
5. **Forfeit by offense:** result 9-0, the player is marked `ineligible`; their lines are kept but excluded from totals, and their appearance removed.
6. **Forfeit (no show):** `lineup` appearances + `credit` to the rest of the roster as it was before the game.

## Cases checked against the rules

| Case                                       | How it is handled                                                                              |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| Occasional player                          | `provisional` roster entry created on capture; normal line and appearance                      |
| Tuesday deadline                           | `games.rosterDeadlineAt`; when it passes, `rosterReview = possiblyIneligible`                  |
| Extension or exception                     | New deadline or a decision with reason in the audit log                                        |
| Player freed when the team withdraws       | Roster entry no longer `active`; can register elsewhere and keeps appearances                  |
| Lower the minimum                          | Change `settings.minAppearances`; eligibility is recomputed                                    |
| Tie                                        | Cannot be published without `result.tiebreak`                                                  |
| Generate schedule                          | Draft in `schedules`; publishing creates `games`                                               |
| Regenerate                                 | Only future games without a result                                                             |
| Not enough innings in rain                 | Result `voided`; new game with `replaysGameId`                                                 |
| Nobody shows up                            | `doubleForfeit` (both lose) or a new game with `replaysGameId`; no appearances                 |
| Claim about a player in another tournament | The board searches by CURP in the league and sees active roster entries; the search is audited |
| Number changed                             | The team number at the time stays on the game line                                             |
| Jersey number differs from the team number | The line is linked by roster entry; the sheet number is kept only as `sheetNumber`             |
| Future AI                                  | `gameReports.source = ai`; nothing else changes                                                |

## Size

Assumption: 120 games × 40 lines × ~0.5 KB ≈ 2.4 MB of lines per season, plus appearances, captures and
indexes. It fits easily in Atlas' free 0.5 GB; photos are stored outside the database.

## Decisions

- CURP unique per tournament to register; player unique in the league to recognize the person.
- **[D]** A provisional player never regularized: appearance visible, not eligible until approved.
