# Screens

Everything is **[P]** unless marked **[D]**. Designed for the phone first [D]: board members and scorers
use the app mostly at the field.

## Principles

1. **One app, two faces:** public portal and signed-in admin (`/admin`).
2. **The tournament is the context:** the portal opens on the active tournament; switching is always visible.
3. **Admin by pending work:** each role lands on a list of what it must do, not on a menu of tables.
4. **No sensitive data in the portal:** never CURP, contact data or full birth date.
5. **Readable routes:** `/<league-slug>/<tournament-slug>/standings` (route words in English; league and
   tournament names are data), easy to share on WhatsApp.

## Portal (visitors, no account) [D]

Phone navigation: bottom bar with **Home · Schedule · Standings · Leaders · More**. "More" leads to teams,
venues, rules and search.

| #   | Screen               | Content                                                                                        | MVP   |
| --- | -------------------- | ---------------------------------------------------------------------------------------------- | ----- |
| P1  | Tournament home      | Tournament selector, upcoming games, latest results, top 3 leaders, notices                    | Yes   |
| P2  | Schedule and results | Games by matchday; filters by team, venue and state                                            | Yes   |
| P3  | Game                 | Score, runs by inning, box score, venue, umpires, state ("roster under review", "forfeit 9-0") | Yes   |
| P4  | Standings            | By group: GP, W, L, PCT, GB; withdrawn teams marked as disqualified                            | Yes   |
| P5  | Leaders              | Batting and pitching with minimum plate appearances or innings; shows games with full capture  | Yes   |
| P6  | Teams                | List with logo and record                                                                      | Yes   |
| P7  | Team                 | Roster (name, number, position), games and stats                                               | Yes   |
| P8  | Player               | Tournament stats, public appearances ("3 of 5") [D], history by tournament                     | Yes   |
| P9  | Venues               | Name, address and map link                                                                     | Yes   |
| P10 | Tournament rules [D] | Current settings, change history and written rulebook [D]                                      | Yes   |
| P11 | Player search        | By name within the league                                                                      | Later |

Public player data: name, authorized photo, team, number, position, bats/throws and stats. The portal
never shows the score sheet photo; the board, the scorer and the game's managers can see it [D].

## Admin (signed in)

### Common

| #   | Screen                   | Content                     |
| --- | ------------------------ | --------------------------- |
| A1  | Sign in / reset password | Email and password [D]      |
| A2  | Pending work             | List by role and tournament |
| A3  | My account               | Name, password, roles       |

### Board

| #   | Screen                  | Content                                                                                                                                                         |
| --- | ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | Pending work            | Games to review, additions to approve, possibly ineligible players, deadlines, reported mistakes                                                                |
| D2  | Seasons and tournaments | Create annual seasons and close them by hand, with the alert when the year has ended; create tournaments; the tournament picks an active category (D15); status |
| D3  | Tournament settings     | Minimum appearances, roster deadline, rain inning, forfeit, game and standings tie-breakers; each change with a reason                                          |
| D4  | Teams and entries       | Register, assign manager, withdraw with disqualification                                                                                                        |
| D5  | Rosters to approve      | Proposed and provisional players with deadline; approve or reject with a reason                                                                                 |
| D6  | Player (admin)          | Profile, roster entries in the league, CURP search [D], merge duplicates, exceptions                                                                            |
| D7  | Schedule generator [D]  | Wizard: format, rounds, groups, dates and slots → draft → adjust → publish                                                                                      |
| D8  | Games                   | List; schedule, reschedule, assign venue, umpires and scorer                                                                                                    |
| D9  | Game review [D]         | Score sheet photo next to the capture, validations, approve and publish or return with a comment                                                                |
| D10 | Game decisions          | Forfeit, double forfeit, rain, coin toss; always with a reason                                                                                                  |
| D11 | Venues and umpires      | Catalogs [D]                                                                                                                                                    |
| D12 | Users                   | Create scorers and managers; assign roles                                                                                                                       |
| D13 | Rulebook                | Upload or write, version and effective date                                                                                                                     |
| D14 | Audit log               | Who changed what and why, with filters                                                                                                                          |
| D15 | Categories              | League catalog [D]: list, create and edit, deactivate and reactivate; delete only when no tournament uses it                                                    |

Built so far for D8 and D11 (B3, 2026-12-29). **D11:** the league home has "Estadios" and "Árbitros":
each catalog lists, creates, renames, deactivates and reactivates (names only for umpires, no contact
data or position); every member reads them, only the board writes. **D8:** "Partidos de …" (from
"Torneos") lists a tournament's games by league date with their status, teams, venue, umpires and a
"Historial de cambios" disclosure, visible to every member; the scorer shows only to the board. The board
schedules and edits a game in one form (teams, date, time, venue, up to 4 umpires, optional scorer, and a
reason when the start, the venue or a team changes) and postpones, reschedules or cancels it in a dialog
that always asks for a reason. A clash in the form names the conflict with "Ver partido", which focuses
the other game (the reschedule dialog shows the error without the link yet).
Not built: assigning games in bulk and the D7 generator.

### Scorer

| #   | Screen       | Content                                                                                                                      |
| --- | ------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| N1  | My games     | Assigned, to capture and returned                                                                                            |
| N2  | Game capture | **Quick:** score, innings, umpires, participants. **Full:** box score per player. Score sheet photo [D]. Provisional players |

Built for N1 (B4, task 3): the league home shows a "Mis partidos" card only to a scorer of the league;
it opens the list of the games the board assigned to them in every open tournament (games of a finished
or cancelled tournament are hidden), grouped under "Por
capturar" (scheduled), "Devueltos" and "Enviados", each with its empty state. Each game shows its league
date and time, both teams, the venue and the tournament. Anyone else opening the address gets the 403
page. Not built yet: the published games. "Capturar" also shows on a game whose day has not come; the
capture page then says from which day it can be captured.

Built for N2 (B4, task 4, quick capture as a draft): "Capturar" on a game to capture or returned opens
the game (teams, date, time, venue), the runs of each team with − and + buttons (44 px) and a typed
field, the innings played, a "Desempate" block with the coin-toss winner only while the runs are equal,
and a fieldset per team with a checkbox per player who may play that day and, under each checked one,
the optional number as written on the sheet. "Guardar borrador" checks the form first (the focus goes
to the first problem), then saves and announces the time; a returned game shows the board's comment; a
conflict or a changed game offers "Recargar". A game that can no longer be captured, or whose day has
not come, shows a notice instead of the form.

Built for N2 (B4, task 5, submission): under "Guardar borrador", "Enviar a revisión" is enabled only
with a saved draft and no unsaved change (its help says to save first). It opens a dialog (focus kept
inside, Esc or "Volver" return the focus to the button) with the score, the innings, the coin-toss winner
on a tie, the players per team and "Una vez enviado no podrás cambiarlo…"; "Sí, enviar" sends it. A
refusal shows in the dialog, with "Recargar" when the game or the draft changed. On success the page is
read-only: "Enviado a revisión el …" (announced, with the focus) and the summary; a submitted game
opened later shows the same. In the game's history ("Partidos de …") the status change reads "El anotador envió el
resultado a revisión". Not built yet: umpires, the photo and the full capture.

Built for D9 (B4, task 6, review): on the games of the tournament the board sees "Revisar" (a link,
primary) only on `submitted` games. The review page shows who plays, when the scorer sent it, the
summary, a warnings notice (a proposed player, a different sheet number, a player the roster no longer
allows; informational only), the players of each team with the sheet number, then "Aprobar y publicar"
(primary) and "Devolver al anotador". Approving confirms in a dialog ("lo verá toda la liga y cada
jugador sumará una aparición"); returning asks for a required comment (the field takes the focus when
empty or too long). A refusal shows in the dialog, with "Recargar" when the screen is out of date. On
success the page says what happened (announced, with the focus) and links back to the games. A game
not waiting for review shows a notice instead. A published game in the list shows the score, the
innings and the coin-toss winner of a tie to every member, and "Ver jugadores" (`aria-expanded`, loads
on first open) to the board, the scorers and the managers of either team. The history reads "La
directiva devolvió el resultado al anotador" and "La directiva aprobó y publicó el resultado". On a
`returned` game the board sees only "Cambiar anotador" (open tournament): a dialog names the game, says
the new scorer continues the saved draft and the old one loses it, and offers the league's active
scorers (the current one preselected, marked if no longer a scorer; no "Sin anotador", no reason). The
same scorer closes without sending; a refusal shows in the dialog, with "Recargar" when the screen is out
of date; success is announced. Not built
yet: the photo next to the capture and the runs by inning. When an approval is refused because of the
players (`GAME_PARTICIPANTS_INVALID`, `GAME_PARTICIPANT_INVALID`) the dialog adds that approving again will
not fix it and points to "Devolver al anotador".

Built for D9 (B4, task 7, correction): on a `published` game the board sees "Corregir resultado" (a
secondary link) in the games of the tournament, also when the tournament is finished, never when it is
cancelled, and never for a scorer or a manager. The correction page shows the published score and the
capture form prefilled with it (steppers, innings, coin toss on a tie, players with their sheet numbers),
then "Motivo de la corrección" (required, up to 300 characters, with a counter; `aria-invalid` and the error
tied with `aria-describedby`). "Revisar corrección" checks the form (the first field with a problem takes
the focus) and that something changed ("No cambiaste nada…"), then confirms in a dialog with "Marcador
(Fake Lions-Fake Bears): 5-3 → 6-3" (home team first), the summary and the reason. A conflict says "Alguien más cambió este partido
mientras lo corregías…" with "Recargar". On success the page says "Corregiste el resultado: 5-3 → 6-3."
(announced, with the focus). In the history the item reads "Marcador (local-visitante): 5-3 → 6-3" and "La
directiva corrigió el resultado publicado".

### Manager

| #   | Screen              | Content                                                                              |
| --- | ------------------- | ------------------------------------------------------------------------------------ |
| M1  | My team             | Upcoming games, roster pending items and deadlines                                   |
| M2  | Roster              | Propose additions and removals; complete provisional players before the deadline [D] |
| M3  | Eligibility         | Counter per player for playoffs                                                      |
| M4  | Lineup template [D] | Download blank or with the roster printed                                            |
| M5  | Report a mistake    | About a game of their team                                                           |

### Super admin

| #   | Screen           | Content                                         |
| --- | ---------------- | ----------------------------------------------- |
| S1  | Leagues          | Create and rename leagues; assign board members |
| S2  | Privacy notices  | Versions of the CURP notice                     |
| S3  | Everything above | Access to every league                          |

Built so far for S1 and D12 (admin web, 2026-12-27): the super admin creates accounts and copies their
invitation link, and gives or removes the board and scorer roles of a league (league home → "League
roles"). The super admin can rename a league or change its slug through the API
(`PATCH /api/organizations/:organizationId`), and the "Ligas" screen (B3 PR1, 2026-12-28) creates and
renames them. The board assigns managers only to accounts that exist (D4). Creating accounts from the board (D12) is left for later.

Count: portal 10 in the MVP + 1 later; admin 26.

## Key journeys

1. **Sunday after the game:** scorer N1 → N2 → quick capture + photo → submit. Board D1 → D9 → publish. Portal P3 and P4 update.
2. **Occasional player:** added as provisional in N2 → M1 warns "complete before Tuesday" → M2 adds the CURP → D5 approves.
3. **Deadline passed:** D1 flags a possibly ineligible player → D10 forfeit, extension or exception.
4. **Tournament start:** D15 → D2 → D3 → D4 → D7 → publish schedule → P2.

## Phone-first consequences

- **Full capture (N2):** one card per player, + and − counters, batting order from the roster; no wide tables.
- **Local draft:** the capture is saved on the phone while being filled, so it survives lost signal or a
  closed browser; it is sent when there is a connection.
- **Review (D9):** on a phone, toggle between capture and photo with zoom; side by side on a computer.
- **Photo:** camera straight from N2, compression before upload, warning if blurry or dark.
- **Large buttons**, main actions within thumb reach.

### Sketches (2026-11-25)

- **N2:** "Saved on the phone" state; quick/full and team selectors; a card per player with AB, H, R, RBI,
  BB and SO counters; provisional player marked with its deadline; add unregistered player; score sheet
  photos (one per team); "Submit for review".
- **D9:** runs by inning; validations in green (they add up) or yellow (warning); capture/photo toggle with
  zoom; "Return" requires a comment; "Approve and publish".
- **[D]** Warnings (provisional player, hits difference) only inform and do not block publishing; they are
  shown to the board and its decision is audited. [P] Impossible errors (more hits than at-bats) block submitting.

## Lineup template [D]

Downloadable to print; the lineup uses name and number. [P] Two versions: blank, and with team, rival,
date, venue and roster printed. Fields: batting order, number, name, position; starting pitcher; bench;
rows for new players; manager's name and signature; delivery time. No CURP. Letter size, black and white.
