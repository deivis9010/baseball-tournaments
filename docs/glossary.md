# Glossary

The conversation happens in Spanish; code always uses the English name in this table.

| Term (es)                    | Code name             | Meaning                                                                        | Example                                            |
| ---------------------------- | --------------------- | ------------------------------------------------------------------------------ | -------------------------------------------------- |
| Liga                         | `League`              | The organization that runs tournaments; has a board                            | A neighborhood league                              |
| Temporada                    | `Season`              | One calendar year of the league; the board closes it by hand                   | 2026                                               |
| Categoría                    | `Category`            | A kind of competition the league defines; collection `categories`              | Aluminum, Wood, Infantil, 2da fuerza               |
| Torneo                       | `Tournament`          | One category in one season                                                     | Aluminum 2026                                      |
| Equipo                       | `Team`                | The club; can play several tournaments                                         | Tigers                                             |
| Inscripción de equipo        | `TeamEntry`           | A team inside a tournament                                                     | Tigers in Aluminum 2026                            |
| Nómina (cada jugador)        | `RosterEntry`         | A player on a team's roster for a tournament                                   | —                                                  |
| Manager (de equipo)          | `manager` role        | League role scoped to one team; the board assigns it                           | —                                                  |
| Baja (de la nómina)          | `released`            | An approved player taken off a team roster; the entry stays as history         | —                                                  |
| Vinculado por CURP           | `linkedByCurp`        | A new player whose CURP already exists, linked to that league player           | —                                                  |
| Jugador (ficha)              | `Player`              | The person, recognized across the league                                       | —                                                  |
| Identidad (CURP)             | `PlayerIdentity`      | Encrypted CURP and its HMAC fingerprint                                        | —                                                  |
| CURP enmascarada             | masked CURP           | `maskCurp`: only the last 4 characters visible                                 | `••••••••••••••XX09`                               |
| Calendario                   | `Schedule`            | Format and draft of games                                                      | Round robin, one round                             |
| Partido                      | `Game`                | A scheduled or played game                                                     | Tigers vs Hawks                                    |
| Pospuesto                    | `postponed`           | A game taken off the schedule; its date is to be defined again                 | Fake: lluvia                                       |
| Enviado                      | `submitted`           | A game whose result the scorer sent to the board for review; schedule locked   | —                                                  |
| Devuelto                     | `returned`            | A submitted result the board sent back to the scorer with a comment            | —                                                  |
| Publicado                    | `published`           | A game whose result the board approved; visible as final                       | —                                                  |
| Devolver (al anotador)       | return                | The board sends a submitted result back to its scorer with a required comment  | Fake: faltan las carreras de la 5a                 |
| Aprobar y publicar           | approve / publish     | The board approves the submitted version: the game gets its result, final      | 5–3, appearances recorded                          |
| Reprogramar                  | reschedule            | Put a postponed game back on the schedule (`scheduled`) at a new start         | Next Sunday 10:00                                  |
| Historial de cambios         | `changeHistory`       | Dated changes of a game or of tournament settings, each with its reason        | Fecha y hora: 10:00 → 12:00                        |
| Captura                      | `GameReport`          | One version of what was entered for a game                                     | Version 1, manual                                  |
| Borrador (de captura)        | `draft`               | The capture of a game in progress, one per game, saved by its scorer           | 5–3 in 7 innings, not submitted                    |
| Corrección (de resultado)    | `correction`          | The board's change of a published result: a new approved version, with reason  | 5-3 → 6-3, the previous version `superseded`       |
| Línea del jugador            | `BoxScoreLine`        | A player's stats in one game                                                   | 4 AB, 2 H                                          |
| Participación (aparición)    | `Appearance`          | An appearance that counts toward playoff eligibility, one per player per game  | Score sheet (`scoresheet`), later lineup or credit |
| Estadio                      | `Venue`               | Field where games are played                                                   | —                                                  |
| Árbitro                      | `Umpire`              | Umpire of the league's catalog: only a name, no contact data or position       | Fake Umpire 1                                      |
| Reglamento                   | `Rulebook`            | The league's written rules                                                     | 2026 version                                       |
| Reporte de error             | `GameIssue`           | A report of a mistake in a game's data                                         | —                                                  |
| Bitácora                     | `AuditLog`            | Who changed what, when and why                                                 | —                                                  |
| Bitácora de seguridad        | `AuditLog` (`auth.*`) | Sign ins, sign outs and failures; kept 365 days                                | `auth.login.failed`                                |
| Organización                 | `Organization`        | Generic tenant of the platform; for us, the league                             | A neighborhood league                              |
| Cuenta                       | `User`                | A person who can sign in; only the super admin creates or deactivates it       | `persona1@example.test`                            |
| Enlace de invitación         | setup link (`invite`) | One-use link to set the password, valid 24 h; shown once to the super admin    | `/reset-password#token=…`                          |
| Enlace nuevo                 | setup link (`reset`)  | A new one-use link for an account; the earlier unused ones stop working        | —                                                  |
| Membresía                    | `Membership`          | An account's role in one organization, maybe scoped                            | `board` in a league                                |
| Aviso de privacidad          | `PrivacyNotice`       | Text accepted before giving a CURP; `CURP_NOTICE_VERSION`                      | `v1`                                               |
| Hoja de anotación            | score sheet           | The paper sheet scorers fill in during a game                                  | —                                                  |
| Número (en el equipo)        | `number`              | The player's team number, on the roster entry                                  | 23                                                 |
| Número en la hoja            | `sheetNumber`         | The number written on the sheet; not an identifier                             | 23/7                                               |
| Prueba de cuadre             | box score balance     | Plate appearances equal runs + LOB + putouts                                   | —                                                  |
| Forfeit / confiscado         | `forfeit`             | A game awarded 9-0                                                             | —                                                  |
| Aviso de cierre de temporada | season closing alert  | Admin alert when the year has ended and its season is not `finished`; computed | Close season 2026                                  |

## Statuses

| Entity      | Code values                                                                 | Flow                                                                                                                                                            |
| ----------- | --------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Season      | `planned`, `active`, `finished`                                             | `planned` → `active` → `finished`; closed by hand by the board; no way back                                                                                     |
| Tournament  | `draft`, `active`, `finished`, `cancelled`                                  | `draft` → `active` → `finished`; `cancelled` from `draft` or `active`; no way back                                                                              |
| Game        | `scheduled`, `postponed`, `cancelled`, `submitted`, `returned`, `published` | `scheduled` ⇄ `postponed` (reschedule); `cancelled` from either, final; each with a reason; `submitted`, `returned` and `published` belong to the result flow   |
| Game report | `draft`, `submitted`, `returned`, `approved`, `superseded`                  | The scorer saves a `draft` of a `scheduled` or `returned` game and submits it; the board returns or approves it; a board correction supersedes the approved one |

## Roles

| Term (es)   | Code name    | Who                                               |
| ----------- | ------------ | ------------------------------------------------- |
| Super admin | `superAdmin` | Platform owner, global                            |
| Directivo   | `board`      | League board member; approves and publishes       |
| Anotador    | `scorer`     | Enters game data                                  |
| Manager     | `manager`    | Manages one team (membership `scope` = the team)  |
| Visitante   | `visitor`    | Anyone without an account; sees the public portal |

## Two different controls

1. **Where a CURP must be unique to register:** the **tournament**. In Aluminum 2026 a CURP can be on only one team.
2. **Where the person is recognized:** the **league**. The player profile shows their history split by tournament.

Stats are computed per tournament: what happens in Aluminum 2026 stays in Aluminum 2026.
