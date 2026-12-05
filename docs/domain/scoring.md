# Score sheet and notation

How the league scores a game on paper, the single notation the app adopts, and how players are
identified on the sheet. **[D]** decided · **[P]** proposed, to confirm with the league's scorers.

There is no official notation in Mexico: each league mixes the usual position numbers and symbols (K,
BB, 6-3) with its own abbreviations. This page fixes **one legend** for this league. It is used for the
printable sheet, the capture screen, the future AI reading and the help text. It will be checked against
the full legend the league uses; until then every symbol not seen on a real sheet is [P].

## The sheet [D]

Today's sheet (printed, one per team and game) has these parts:

| Part              | Content                                                                                         |
| ----------------- | ----------------------------------------------------------------------------------------------- |
| Header            | Date, start time, end time, duration                                                            |
| Linescore         | Runs per inning (up to 12) for visitor and home, plus totals of runs, hits and errors (C H E)   |
| Lineup grid       | Position, name, number and one diamond cell per inning for each of the nine batting spots       |
| Batting totals    | Per player: hits by type (H1, H2, H3, HR) and runs batted in (CI)                               |
| Totals per inning | At bats, runs, hits, errors and runners left on base (AB, C, H, E, LOB)                         |
| Pitchers          | Number, decision (G/P/S), innings, batters, hits by type, runs, strikeouts, walks, wild pitches |
| Box score balance | The check that the team's totals add up (see below)                                             |
| Notes             | Free text: substitutions, protests, incidents                                                   |

Real sheets contain real names: **photos and transcriptions of real sheets never go into this
repository**. Examples here use fictitious data.

## Positions [D]

| Number | Position    | Number | Position          |
| ------ | ----------- | ------ | ----------------- |
| 1      | Pitcher     | 6      | Shortstop         |
| 2      | Catcher     | 7      | Left field        |
| 3      | First base  | 8      | Center field      |
| 4      | Second base | 9      | Right field       |
| 5      | Third base  | BD     | Designated hitter |

## Legend [P]

One code per event, written in the batter's diamond cell for that inning. Codes seen on the league's
sheets are marked [D].

### Batter reaches base

| Code        | Meaning (es)               | Stat                 | Example |
| ----------- | -------------------------- | -------------------- | ------- |
| H1          | Sencillo                   | H, 1B                | H1-7    |
| H2          | Doble                      | H, 2B                | H2-8    |
| H3          | Triple                     | H, 3B                | H3-9    |
| HR          | Jonrón                     | H, HR                | HR-7    |
| BB          | Base por bolas             | BB                   | BB      |
| BBI         | Base por bolas intencional | BB (intentional)     | BBI     |
| G           | Golpeado por lanzamiento   | HBP                  | G       |
| E + fielder | Error del defensor         | Reached on error     | E6      |
| JS          | Jugada de selección        | Fielder's choice, AB | JS 6-4  |
| INT         | Interferencia del receptor | Catcher interference | INT     |

The hit codes match the H1, H2, H3, HR columns of the sheet [D]. The number after the dash is the field
where the ball went, optional.

### Batter is out

| Code         | Meaning (es)                     | Stat       | Example  |
| ------------ | -------------------------------- | ---------- | -------- |
| K            | Ponche tirándole [D]             | SO         | K        |
| Kc           | Ponche cantado (K inversa)       | SO         | Kc       |
| Fielders 6-3 | Rola: who touched it, in order   | AB         | 6-3      |
| Fielder + U  | Rola sin asistencia              | AB         | 3U       |
| /8 or F8     | Elevado al jardín [D: /8]        | AB         | /8       |
| P + fielder  | Elevado al cuadro (palomita) [D] | AB         | P6       |
| L + fielder  | Línea atrapada                   | AB         | L4       |
| SH           | Toque de sacrificio              | SH (no AB) | SH 1-3   |
| SF           | Elevado de sacrificio            | SF (no AB) | SF 8     |
| DP / TP      | Doble play / triple play         | AB         | DP 6-4-3 |

### Runners

| Code           | Meaning (es)                       | Example |
| -------------- | ---------------------------------- | ------- |
| SB + base      | Base robada [D]                    | SB3     |
| AR             | Atrapado robando (caught stealing) | AR 2-6  |
| WP             | Lanzamiento descontrolado          | WP      |
| PB             | Passbol                            | PB      |
| BK             | Balk                               | BK      |
| Filled diamond | Run scored                         | —       |

Every out also carries its number in the inning (1, 2, 3), as on the paper sheet.

## Player numbers [D]

In amateur games players often bring their own jerseys, so the number on the back can change from one
weekend to the next, and the scorer may write a different number, or two numbers, on the sheet.

- **[D] Each player has one team number** in the app: the number of their roster entry, unique among the
  team's active players. The lineup is registered with this number.
- **[D] The number on the sheet is not an identifier.** It may be the jersey worn that day, the team
  number, or both.
- [P] Capture identifies each line by **roster entry** (name plus team number), never by the sheet
  number alone. The capture screen lists the team's roster to pick from.
- [P] The line can keep the number as written on the sheet (`sheetNumber`, optional free text such as
  `23` or `23/7`), only to compare with the photo during review. Stats, appearances and the portal use
  the team number.
- [P] If the sheet number does not match the roster, the scorer picks the player by name; if the player
  is not on the roster, they enter as a provisional player ([rules](rules.md#flow-p)).
- [P] The printable lineup template shows the team number and a blank column "jersey number today, if
  different", so the scorer has both from the start.

## Box score balance [D]

Every plate appearance ends in one of three ways: the batter scores, is left on base or is put out. So,
for each team:

```text
AB + BB + HBP + SH + SF + INT  =  R + LOB + opponent putouts
```

- Left side: how many times the team came to bat (plate appearances).
- Right side: how each of those ended. Putouts are the outs the other team's defense made (27 in a
  full nine-inning game, fewer for the home team if it does not bat in the ninth).
- [P] The capture screen checks it when a full capture is saved and shows the difference before the
  board publishes. A mismatch is a warning, not a block: the board can publish with a reason.

On the paper sheet the check is the "BOX SCORE BALANCE" row: `AB SH SF BB G IO SUMA` against
`C LOB PO TIE SUMA`.

## Open questions with the league's scorers

1. `G` in the box score balance and in the pitchers table: is it "golpeado" (hit by pitch)?
2. `IO` in the box score balance: interference, obstruction, or both?
3. `TIE` in the right side of the balance: what does it count?
4. `AR`: is it "atrapado robando"?
5. `AB` and `TH` in the pitchers table: batters faced, and total hits?
6. Is the uncaught third strike (batter reaches first) scored, and with which code?
7. Do they score earned runs, so the app can compute ERA?
