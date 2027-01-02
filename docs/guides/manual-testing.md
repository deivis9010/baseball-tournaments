# Manual testing

Step-by-step checks of the flows built so far, run by hand on a local copy of the app. They do not
replace the automated tests: they let a person see each flow working end to end. Add a section here
when a task adds a flow.

Use made-up data only (the repo is public): emails such as `board@example.com`, names such as
"Liga de prueba".

## 0. Start the app

1. Start Docker Desktop, then the local MongoDB replica set: `docker compose up -d`
   (MongoDB on `localhost:27019`).
2. Install and build: `npm ci` and `npm run build:contracts`.
3. Create `apps/api/.env` from `apps/api/.env.example` (never commit it):
   - `JWT_ACCESS_SECRET`: generate one with the command in the example file.
   - `FIELD_ENCRYPTION_KEYS`, `FIELD_ENCRYPTION_ACTIVE_KEY_ID` and `FIELD_FINGERPRINT_KEY`: the
     placeholders of the example file work locally (an existing `.env` needs them added, or the API
     does not start); generate your own with the command in the example file if you prefer.
   - `AUTH_COOKIE_SECURE=false` (local plain HTTP).
   - `SEED_ADMIN_EMAIL=admin@example.com` and a `SEED_ADMIN_PASSWORD` of 12+ characters.
4. Create the first super admin and the example organization:
   `npm run build -w @baseball-tournaments/api` then `npm run seed -w @baseball-tournaments/api`.
   Running it twice creates nothing new.
5. In three terminals:
   - `npm run dev -w @baseball-tournaments/contracts`
   - `npm run dev -w @baseball-tournaments/api` (the log prints `Swagger at http://localhost:3000/api/docs`)
   - `npm run dev -w @baseball-tournaments/web` (web on `http://localhost:5173`)

## 1. Base app in the browser (H0–H7)

| #    | Step                                                                  | Expected                                                                       |
| ---- | --------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| 1.1  | Open `http://localhost:5173/admin` without signing in                 | Redirect to the sign-in page                                                   |
| 1.2  | Sign in with a wrong password                                         | Generic "invalid credentials" message (it never says whether the email exists) |
| 1.3  | Sign in with the seed admin                                           | You are sent to change the password (first sign in)                            |
| 1.4  | Try a short new password, then a valid one                            | The short one is rejected next to the field; the valid one is accepted         |
| 1.5  | Open "My account"                                                     | Email, platform role; no organizations yet for the super admin                 |
| 1.6  | Switch the language (es/en)                                           | Every text changes, the choice survives a reload                               |
| 1.7  | Reload the page several times, wait more than 15 minutes, use the app | The session stays (the refresh cookie renews the access token)                 |
| 1.8  | Sign out, then press Back                                             | Admin pages ask for sign in again                                              |
| 1.9  | Sign in with a wrong password 5 times in a row                        | The account is locked for 15 minutes (use a second test account for this)      |
| 1.10 | Phone view (DevTools device toolbar), keyboard only (Tab, Enter)      | Layout fits, focus is visible, every action reachable                          |
| 1.11 | `http://localhost:5173/does-not-exist`                                | Not-found page                                                                 |

## 2. Accounts, organizations and roles (Swagger)

There are no admin screens for these yet: use Swagger UI at `http://localhost:3000/api/docs`
(development only).

1. `POST /api/auth/login` with the admin's email and new password. Copy `accessToken` from the
   response, press **Authorize** and paste it. It lasts 15 minutes; repeat this step when calls start
   answering `401`.
2. `GET /api/organizations`: the "Organización de ejemplo" (slug `ejemplo`). Copy its `id`
   (called `ORG` below). Optionally create a second one with `POST /api/organizations`
   (`{ "name": "Liga B", "slug": "liga-b" }`) to test isolation between leagues (`ORG_B`).
3. `POST /api/users` with `{ "email": "board@example.com", "displayName": "Board Test" }`. The
   response holds `user.id` and `setupLink.token`, a one-use invitation token.
4. Open `http://localhost:5173/reset-password#token=<token>` in a private window and set its
   password. Using the same link again fails.
5. `POST /api/organizations/{ORG}/memberships` with `{ "userId": "<id>", "role": "board" }`.
   Repeat with a third account as `scorer`.
6. Sign in on the web as `board@example.com`: "My account" now shows the organization **name**
   (not its id) and the role.
7. `PATCH /api/users/{id}/status` with `{ "status": "inactive" }`, then try to sign in as that user:
   refused. Set it back to `active`.
8. `POST /api/users/{id}/password-setup-links` gives a new reset link; the old one stops working.

## 3. Baseball domain API (B1, PR2)

Still Swagger, signed in as the super admin or as the `board` account (log in as them and
**Authorize** with their token). The web screens come in PR3. Every error answers
`{ code, message?, details? }`; check the `code`.

### 3.1 Categories (Task 6)

| Step                                                                                    | Expected                                 |
| --------------------------------------------------------------------------------------- | ---------------------------------------- |
| `POST /api/organizations/{ORG}/categories` `{ "name": "Aluminio", "slug": "aluminio" }` | `201`, `active: true`                    |
| Same with `"name": "ALUMINIO"`                                                          | `409 CATEGORY_NAME_TAKEN` (case ignored) |
| `{ "name": "Alumínio" }`                                                                | `201` (accents count)                    |
| `{ "name": "Madera", "slug": "aluminio" }`                                              | `409 CATEGORY_SLUG_TAKEN`                |
| `GET .../categories`                                                                    | Paginated, ordered by name ignoring case |
| `PATCH .../categories/{id}` `{ "active": false }`, then `GET ...?active=true`           | Hidden from the active list              |
| `POST` with an extra field `{ "name": "X", "revision": 5 }`                             | `400 VALIDATION_FAILED`                  |
| The same `POST` under `ORG_B`, or a `GET .../categories/{id of ORG}` under `ORG_B`      | Allowed / `404 CATEGORY_NOT_FOUND`       |
| Signed in as `scorer`: `POST .../categories`                                            | `403` (reads are allowed)                |

### 3.2 Seasons (Task 7)

| Step                                                                                | Expected                                           |
| ----------------------------------------------------------------------------------- | -------------------------------------------------- |
| `POST .../seasons` `{ "year": 2026 }` (no name)                                     | `201`, `status: "planned"`, no `name`              |
| Same year again                                                                     | `409 SEASON_YEAR_TAKEN`                            |
| `{ "year": "2026" }` or `{ "year": 1999 }`                                          | `400`                                              |
| `PATCH .../seasons/{id}` `{ "year": 2027 }`                                         | `400` (the year never changes)                     |
| `PATCH .../seasons/{id}/status` `{ "status": "finished" }`                          | `409 SEASON_STATUS_TRANSITION_INVALID` (skips one) |
| Status `active`, then later `finished`                                              | `200` each; no way back                            |
| `PATCH .../seasons/{id}` `{ "name": "Temporada 2026 – Copa" }` on a finished season | `200` (renaming is allowed)                        |
| `PATCH .../seasons/{id}` `{ "name": "" }`                                           | `200`, the name is removed                         |

Create a second season (`2027`) and leave it `planned` or `active` for the tournament steps.

### 3.3 Tournaments (Task 8)

Use an active category (`CAT`) and the open season 2027 (`SEASON`).

| Step                                                                                                                                                                     | Expected                                                            |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------- |
| `POST .../tournaments` `{ "seasonId": SEASON, "categoryId": CAT, "name": "Torneo Aluminio", "slug": "aluminio-2027", "startsOn": "2027-03-01", "endsOn": "2027-08-30" }` | `201`, `status: "draft"`, default `settings`, empty `changeHistory` |
| Same with `"name": "TORNEO ALUMINIO"` and another slug                                                                                                                   | `409 TOURNAMENT_NAME_TAKEN`                                         |
| `startsOn` in 2026                                                                                                                                                       | `400 TOURNAMENT_START_OUTSIDE_SEASON_YEAR`                          |
| `"startsOn": "2027-12-01", "endsOn": "2028-01-31"`                                                                                                                       | `201` (it may end in the next year)                                 |
| `"endsOn": "2029-01-10"`                                                                                                                                                 | `400 TOURNAMENT_END_TOO_LATE`                                       |
| `"endsOn"` before `"startsOn"`, or `"2027-02-30"`                                                                                                                        | `400 TOURNAMENT_DATES_INVALID`                                      |
| A deactivated category                                                                                                                                                   | `409 CATEGORY_INACTIVE`                                             |
| The finished season 2026                                                                                                                                                 | `409 SEASON_FINISHED`                                               |
| `DELETE .../categories/{CAT}` while a tournament uses it                                                                                                                 | `409 CATEGORY_IN_USE`                                               |
| `DELETE .../seasons/{SEASON}` while it has tournaments                                                                                                                   | `409 SEASON_HAS_TOURNAMENTS`                                        |
| `PATCH .../tournaments/{id}/status` `draft` → `active` → `finished`; then `DELETE`                                                                                       | `200`s; `409 TOURNAMENT_NOT_DRAFT`                                  |
| Delete the remaining draft tournaments, then the category and the season again                                                                                           | `204`                                                               |

### 3.4 Tournament settings (Task 9)

On a `draft` or `active` tournament:

| Step                                                                                                          | Expected                                                                                      |
| ------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `PATCH .../tournaments/{id}/settings` `{ "changes": { "minAppearances": 4 }, "reason": "Asamblea de marzo" }` | `200`; `changeHistory` has `{ field: "minAppearances", from: 5, to: 4, reason, at, actorId }` |
| `{ "changes": { "rosterDeadline": { "days": 3, "time": "20:00" }, "forfeitRuns": 7 }, "reason": "..." }`      | Two entries with the same `at`                                                                |
| `{ "changes": { "rainMinInnings": 5 }, ... }` then `{ "changes": { "rainMinInnings": null }, ... }`           | Set, then removed (`from: 5, to: null`)                                                       |
| `{ "changes": { "forfeitRuns": 12 }, ... }` or `"time": "24:00"`                                              | `400` with `details.fields`                                                                   |
| Same values as now                                                                                            | `400` (nothing changes)                                                                       |
| No `reason`                                                                                                   | `400`                                                                                         |
| A finished or cancelled tournament                                                                            | `409 TOURNAMENT_CLOSED`                                                                       |

The audit log keeps only the setting names, never the values or the reason (check in MongoDB:
collection `auditLogs`, action `tournament.settingsChanged`).

### 3.5 Venues (Task 10)

| Step                                                                                                                             | Expected                                    |
| -------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| `POST .../venues` `{ "name": "Parque de prueba", "address": "Calle 1", "location": { "latitude": 20.97, "longitude": -89.62 } }` | `201`, `active: true`                       |
| Same name in capitals                                                                                                            | `409 VENUE_NAME_TAKEN`                      |
| `"latitude": 91`, or a location with only `latitude`                                                                             | `400`                                       |
| `PATCH .../venues/{id}` `{ "location": null, "address": "" }`                                                                    | `200`, both fields removed                  |
| `PATCH ... { "active": false }`, then `GET ...?active=true`                                                                      | Hidden from the active list                 |
| `DELETE .../venues/{id}`                                                                                                         | `404` (venues are deactivated, not deleted) |

### 3.6 Teams (Task 11)

| Step                                                                                                                  | Expected                                   |
| --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| `POST .../teams` `{ "name": "Leones", "slug": "leones", "colors": { "primary": "#AA0000", "secondary": "#FFFFFF" } }` | `201`, `active: true`, colors in lowercase |
| Same with `"name": "LEONES"` and another slug                                                                         | `409 TEAM_NAME_TAKEN`                      |
| Another name with `"slug": "leones"`                                                                                  | `409 TEAM_SLUG_TAKEN`                      |
| `"primary": "red"` or `"#abc"`                                                                                        | `400`                                      |
| `PATCH .../teams/{id}` `{ "colors": { "primary": "#aa0000" } }`                                                       | `200`, `secondary` removed                 |
| `PATCH ... { "active": false }`, then `GET ...?active=true` and `GET ...?active=false`                                | Only in the inactive list                  |
| `DELETE .../teams/{id}`                                                                                               | `404 ROUTE_NOT_FOUND`                      |

## 4. Admin screens (B1, PR3)

In the browser at `http://localhost:5173`. Needs section 2 done: `ORG` and `ORG_B` exist and
`board@example.com` has the `board` role in `ORG` only.

### 4.1 League context (Task 12)

| Step                                                                                            | Expected                                                                                            |
| ----------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Sign in as the super admin, open "Administración"                                               | "Elige una liga" lists every organization (`ORG`, `ORG_B`); an inactive one would show "Inactiva"   |
| Pick `ORG`                                                                                      | League home with its name as heading and links to the six sections                                  |
| Look at the navigation (header from md up, bottom bar on a phone)                               | Liga, Torneos, Equipos, Mi cuenta; "Liga" marked as current                                         |
| Open "Equipos"                                                                                  | The "Equipos" screen (section 4.7); "Equipos" marked as current in the navigation                   |
| Open `/admin/leagues/665f1c2a9b1e8a00ffffffff`                                                  | "No pudimos abrir la liga" and "No encontramos la organización…" (404), link to choose another      |
| Sign out, sign in as `board@example.com`, open "Administración"                                 | Straight to the home of `ORG` (only league), no picker                                              |
| Open `/admin/leagues/{ORG_B}`                                                                   | "No pudimos abrir la liga" and "No tienes permiso para hacer esto." (403 from the API)              |
| Open `/admin/leagues/not-an-id`                                                                 | Same page with the validation error (400 from the API); as the super admin it shows the 404 instead |
| Super admin: `POST /api/organizations/{ORG_B}/memberships` for the board account, sign in again | "Elige una liga" with both leagues                                                                  |
| Switch to English                                                                               | "Choose a league", "League", "Tournaments", "Teams", "Venues"                                       |

### 4.2 Categories (Task 13)

Signed in as `board@example.com`, open "Categorías" from the league home of `ORG`. The list shows 20
categories per page, with "Anterior" / "Siguiente" when there are more.

| Step                                                                                                                                 | Expected                                                                                                                |
| ------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| Look at the list (categories from section 3.1, if any)                                                                               | Sorted by name; a deactivated one shows "Inactiva" next to its name                                                     |
| "Nueva categoría", leave "Nombre" empty, "Guardar"                                                                                   | "Escribe el nombre de la categoría." under the field, which gets the focus; nothing is sent                             |
| Name "Liga de prueba Aluminio", identifier "Aluminio 2027", "Guardar"                                                                | Error under the identifier (lowercase, digits and hyphens); nothing is sent                                             |
| Identifier `aluminio-2027`, "Guardar"                                                                                                | "Se creó la categoría «Liga de prueba Aluminio».", the new item is in the list                                          |
| "Nueva categoría" with the same name in capitals                                                                                     | "Ya existe una categoría con ese nombre. Elige otro." above the form; the form keeps the values                         |
| "Editar" on the new one, clear the identifier, write a description, "Guardar"                                                        | "Se guardó…"; the identifier is gone, the description shows                                                             |
| "Desactivar"                                                                                                                         | "Se desactivó…", the item shows "Inactiva" and offers "Reactivar"                                                       |
| "Mostrar": "Activas", then "Inactivas", then "Todas"                                                                                 | Only active / only inactive / every category                                                                            |
| "Reactivar"                                                                                                                          | "Se reactivó…", no "Inactiva" mark                                                                                      |
| "Eliminar", then "Cancelar"                                                                                                          | The confirmation closes, nothing changes                                                                                |
| "Eliminar", then "Sí, eliminar" on a category no tournament uses                                                                     | "Se eliminó…", it leaves the list                                                                                       |
| Create a tournament with an active category ("Torneos" → "Nuevo torneo", see 4.4), then "Eliminar" → "Sí, eliminar" on that category | "La categoría se usa en un torneo y no se puede eliminar. Puedes desactivarla." and a "Desactivarla" button             |
| "Desactivarla"                                                                                                                       | "Se desactivó…", the category stays in the list marked "Inactiva"                                                       |
| Sign in as the `scorer` account and open "Categorías"                                                                                | The list and the filter, the text "solo la directiva puede cambiarlas", no create, edit, (de)activate or delete buttons |
| Sign in as the super admin, pick `ORG`, open "Categorías"                                                                            | Every action is there                                                                                                   |
| Phone view (DevTools), keyboard only                                                                                                 | Buttons full size (44 px), the focus moves to the form heading, to a field error and to the result message              |
| Switch to English                                                                                                                    | "Categories", "New category", "Show", "Inactive", "The category … was created."                                         |

### 4.3 Seasons (Task 14)

Signed in as `board@example.com`, open "Temporadas" from the league home of `ORG`. Seasons are
annual and listed newest year first, 20 per page. The year-end alert uses the computer's date: to see
it, have a season of a past year that is not closed (for example 2025 created in section 3.2, or
create one now).

| Step                                                                                    | Expected                                                                                                                                |
| --------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Look at the list                                                                        | Newest year first; a season without name shows "Temporada 2026"; status in text (Planeada, Activa, Cerrada)                             |
| "Nueva temporada"                                                                       | The form heading gets the focus; "Año" starts with the current year; the name help says "Sin nombre se muestra «Temporada …»"           |
| Year `1999`, "Guardar"                                                                  | "Escribe un año entero entre 2000 y 2100." under the year, which gets the focus; nothing is sent                                        |
| Year `2028`, empty name, "Guardar"                                                      | "Se creó la «Temporada 2028».", the season is in the list as "Planeada"                                                                 |
| "Nueva temporada" with year `2028` again                                                | "Ya existe una temporada para ese año. Elige otro año." above the form; the values stay                                                 |
| "Cambiar nombre" on 2028                                                                | No year field, only "Año 2028 (no se puede cambiar)."; write "Liga de prueba 2028", "Guardar" → "Se guardó…", "Año 2028" under the name |
| "Cambiar nombre", clear the name, "Guardar"                                             | The season shows "Temporada 2028" again                                                                                                 |
| Look at the buttons of each season                                                      | Planeada: "Activar" (no "Cerrar temporada"); Activa: "Cerrar temporada" (no "Activar"); Cerrada: neither                                |
| "Activar" on 2028                                                                       | "Se activó…", status "Activa"                                                                                                           |
| A past-year season that is not closed                                                   | Yellow alert "El año … ya terminó. Cierra la temporada cuando se jueguen sus partidos pendientes."                                      |
| "Cerrar temporada" on it, then "Cancelar"                                               | The question "¿Cerrar la «…»? … no se puede volver a abrir." closes, nothing changes                                                    |
| "Cerrar temporada" → "Sí, cerrar"                                                       | "Se cerró…", status "Cerrada", the alert is gone, no status buttons left                                                                |
| "Eliminar" → "Sí, eliminar" on a season with tournaments (2027 from section 3.3 or 4.4) | "La temporada tiene torneos y no se puede eliminar." in the item                                                                        |
| "Eliminar" → "Sí, eliminar" on a season without tournaments                             | "Se eliminó…", it leaves the list                                                                                                       |
| Sign in as the `scorer` account and open "Temporadas"                                   | The list, "solo la directiva puede cambiarlas", no buttons; a past open season says "La directiva cerrará la temporada…"                |
| Switch to English                                                                       | "Seasons", "New season", "Season 2028", "Planned", "Close season"                                                                       |

### 4.4 Tournaments (Task 14)

Needs at least one open season (planned or active, for example 2027) and one active category
(section 4.2). Open "Torneos" from the navigation or the league home.

| Step                                                                                                  | Expected                                                                                                                                                 |
| ----------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Open "Torneos"                                                                                        | The "Temporada" select starts on the newest active season (else the newest planned one, else the newest); its tournaments are listed                     |
| Change "Temporada"                                                                                    | The list shows that season's tournaments, or "Esta temporada no tiene torneos."                                                                          |
| "Nuevo torneo"                                                                                        | "Temporada" lists only seasons that are not closed; "Categoría" lists only active categories                                                             |
| With season 2027, look at the date help                                                               | Start "Entre el 1 de enero de 2027 y el 31 de diciembre de 2027"; end "a más tardar el 31 de diciembre de 2028", explaining the room for postponed games |
| "Guardar" with everything empty                                                                       | An error under each field; the focus goes to the first one; nothing is sent                                                                              |
| Category, name "Torneo Aluminio", identifier `aluminio-2027`, start `2026-12-31`, end `2027-03-01`    | "El torneo debe empezar entre el 1 de enero de 2027 y el 31 de diciembre de 2027…" under the start; nothing is sent                                      |
| End `2029-01-10` (start `2027-03-01`)                                                                 | "El torneo debe terminar a más tardar el 31 de diciembre de 2028." under the end                                                                         |
| End before the start                                                                                  | "La fecha de fin no puede ser anterior a la de inicio."                                                                                                  |
| Start `2027-11-01`, end `2028-01-31`, "Guardar"                                                       | "Se creó el torneo «Torneo Aluminio» como borrador.", status "Borrador"                                                                                  |
| "Nuevo torneo" with "TORNEO ALUMINIO" and another identifier                                          | "Ya existe un torneo con ese nombre. Elige otro." above the form                                                                                         |
| In another tab, deactivate the chosen category (or close the season), then "Guardar" a new tournament | "La categoría está desactivada…" / "La temporada ya terminó y no acepta torneos nuevos."                                                                 |
| Buttons of the draft                                                                                  | "Editar", "Activar", "Cancelar torneo", "Eliminar"                                                                                                       |
| "Editar"                                                                                              | The season is shown fixed ("no se puede cambiar"); change the name, "Guardar" → "Se guardó…"                                                             |
| "Activar"                                                                                             | "Se activó…"; now "Terminar" and "Cancelar torneo", no "Eliminar"                                                                                        |
| "Terminar" → "Volver", then "Terminar" → "Sí, terminar"                                               | First nothing changes; then "Se terminó…", status "Terminado", only "Editar" left                                                                        |
| Create another one, "Cancelar torneo" → "Sí, cancelar el torneo"                                      | "Se canceló…", status "Cancelado"                                                                                                                        |
| Create another one, "Eliminar" → "Sí, eliminar"                                                       | "Se eliminó…", it leaves the list                                                                                                                        |
| "Reglas de …" on any tournament                                                                       | The rules screen of that tournament opens (section 4.5)                                                                                                  |
| Close the season of a tournament (4.3), then "Editar" it and change the end date                      | Saved: a tournament of a closed season can still be edited                                                                                               |
| Sign in as the `scorer` account and open "Torneos"                                                    | The season select and the list, "solo la directiva puede cambiarlos", no buttons except the "Reglas de …" links                                          |
| Switch to English                                                                                     | "Tournaments", "New tournament", "Draft", "From March 1, 2027 to …", "Finish"                                                                            |

### 4.5 Tournament settings (Task 15)

Signed in as `board@example.com`, open "Torneos", then "Reglas de …" on a `draft` or `active`
tournament (section 4.4).

| Step                                                                         | Expected                                                                                                                                                                                                                                                     |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Look at the page                                                             | Heading "Reglas de …", link "Volver a los torneos", groups "Jugadores y rosters", "Juegos", "Forfeits", "Criterios de desempate en la tabla" with the current values; "Aún no se decide" under the tie-breakers; the history says the rules have not changed |
| "Guardar cambios" without changing anything                                  | "No cambiaste ninguna regla; no se envió nada."; nothing is sent (Network tab)                                                                                                                                                                               |
| "Carreras por forfeit" `12`                                                  | The arrows stop at 11; typed by hand, "Guardar cambios" shows "Escribe un número entero entre 1 y 11." and the field gets the focus                                                                                                                          |
| "Carreras por forfeit" `7`, empty "Motivo del cambio", "Guardar cambios"     | "Escribe el motivo del cambio." under the reason, which gets the focus; nothing is sent                                                                                                                                                                      |
| Look under the reason                                                        | The warning not to write personal data, in bold                                                                                                                                                                                                              |
| Reason "Asamblea de prueba", "Guardar cambios"                               | "Se guardaron las reglas del torneo."; the request body has only `forfeitRuns` (Network tab); the field shows 7, the reason is empty, the history has "Carreras por forfeit", "Antes: 9", "Después: 7" and the reason                                        |
| "Cierre de rosters: días después del juego" `3`, hora `20:00`, reason, save  | The body sends `rosterDeadline` whole (`{ days: 3, time: "20:00" }`); the history shows "3 días después del juego, a las 20:00"                                                                                                                              |
| "Entradas mínimas con lluvia" `5`, reason, save; then clear it, reason, save | First "Después: 5"; then the body sends `rainMinInnings: null` and the history shows "Después: Sin definir"                                                                                                                                                  |
| "Desempate de un juego": "Volado"                                            | "Máximo de entradas extra" disappears; back to "Entradas extra" it shows again (empty: no limit)                                                                                                                                                             |
| "Agregar criterio" three times, write two, "Guardar cambios"                 | "Escribe cada criterio o quita los vacíos."; the focus goes to the empty one                                                                                                                                                                                 |
| "Quitar" the empty one, "Subir" the second, reason, save                     | The body sends the list in the new order; the history shows "1. …; 2. …"                                                                                                                                                                                     |
| Look at the history                                                          | Newest first, each with its local date and time, setting name, before, after and reason; no account id                                                                                                                                                       |
| In another tab finish the tournament (4.4), then save a change here          | "El torneo está terminado o cancelado; sus reglas ya no se pueden cambiar." above the form                                                                                                                                                                   |
| Reload the page                                                              | Notice "El torneo está terminado…", the rules as a read-only list, no form                                                                                                                                                                                   |
| Sign in as the `scorer` account and open the rules of an active tournament   | "solo la directiva puede cambiarlas", the read-only list and the history, no form                                                                                                                                                                            |
| Phone view (DevTools), keyboard only                                         | Buttons full size, the focus moves to a field error and to the saved message                                                                                                                                                                                 |
| Switch to English                                                            | "Rules of …", "Back to the tournaments", "Change history", "Save changes", "3 days after the game, at 20:00"                                                                                                                                                 |

### 4.6 Venues (Task 16)

Signed in as `board@example.com`, open "Estadios" from the league home of `ORG`. Venues are never
deleted, only deactivated. The coordinates below are invented.

| Step                                                                       | Expected                                                                                                                                                                              |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Look at the list (venues from section 3.5, if any)                         | Sorted by name; a deactivated one shows "Inactivo" next to its name; one with a location has "Ver en el mapa"                                                                         |
| "Nuevo estadio", leave "Nombre" empty, "Guardar"                           | "Escribe el nombre del estadio." under the field, which gets the focus; nothing is sent                                                                                               |
| Name "Parque de prueba", "Latitud" `20.97`, empty "Longitud", "Guardar"    | "Escribe las dos coordenadas o deja ambas vacías." under "Longitud"; nothing is sent                                                                                                  |
| "Longitud" `-200`                                                          | "Escribe la longitud como un número decimal entre -180 y 180."                                                                                                                        |
| "Longitud" `-89,62` (with a comma), address "Calle de prueba 1", "Guardar" | "Se creó el estadio «Parque de prueba».", with the address and "Ver en el mapa"                                                                                                       |
| "Ver en el mapa"                                                           | OpenStreetMap opens in a new tab at those coordinates; the app tab stays as it was                                                                                                    |
| "Nuevo estadio" with "PARQUE DE PRUEBA"                                    | "Ya existe un estadio con ese nombre. Elige otro." above the form; the values stay                                                                                                    |
| "Editar", clear the address, "Latitud" and "Longitud", "Guardar"           | "Se guardó…"; no address and no map link (the request body has `address: ""` and `location: null`)                                                                                    |
| "Desactivar"                                                               | "Se desactivó…", the item shows "Inactivo" and offers "Reactivar"; there is no "Eliminar"                                                                                             |
| "Mostrar": "Activos", then "Inactivos", then "Todos"                       | Only active / only inactive / every venue                                                                                                                                             |
| "Reactivar"                                                                | "Se reactivó…", no "Inactivo" mark                                                                                                                                                    |
| Sign in as the `scorer` account and open "Estadios"                        | The list, the filter and the map links, "solo la directiva puede cambiarlos", no create, edit or (de)activate buttons                                                                 |
| Phone view (DevTools), keyboard only                                       | Buttons and the map link full size (44 px), coordinates on one column, a numeric keyboard on a phone; the focus moves to the form heading, to a field error and to the result message |
| Switch to English                                                          | "Venues", "New venue", "Show", "Inactive", "View on the map", "The venue … was created."                                                                                              |

### 4.7 Teams (Task 16)

Signed in as `board@example.com`, open "Equipos" from the navigation or the league home of `ORG`.
Teams are never deleted, only deactivated.

| Step                                                                       | Expected                                                                                                                                  |
| -------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Look at the list (teams from section 3.6, if any)                          | Sorted by name; each team shows a square of each color and its identifier; a deactivated one shows "Inactivo"                             |
| "Nuevo equipo", "Guardar" with everything empty                            | "Escribe el nombre del equipo." and "Escribe el identificador del equipo."; the focus goes to "Nombre"; nothing is sent                   |
| Name "Leones de prueba", identifier "Leones Prueba", "Guardar"             | Error under the identifier (lowercase, digits and hyphens); nothing is sent                                                               |
| Identifier `leones-prueba`; in "Color principal" type `#12345`, then `red` | The picker next to it does not take either value; "Guardar" shows "Escribe el color como # y seis dígitos hexadecimales…" under the field |
| Pick a color with the picker                                               | The text field shows the same `#rrggbb`; typing a valid one (for example `#AA0000`) moves the picker                                      |
| "Color secundario (opcional)" empty, "Guardar"                             | "Se creó el equipo «Leones de prueba».", one color square, colors stored in lowercase                                                     |
| "Nuevo equipo" with another name and identifier `leones-prueba`            | "Ya existe un equipo con ese identificador. Elige otro." above the form; the values stay                                                  |
| "Nuevo equipo" with "LEONES DE PRUEBA" and another identifier              | "Ya existe un equipo con ese nombre. Elige otro."                                                                                         |
| "Editar", set "Color secundario" `#FFFFFF`, "Guardar"                      | "Se guardó…", two color squares; the body sends `colors` with both colors                                                                 |
| "Editar", clear "Color secundario", "Guardar"                              | One color square again (the body sends `colors` with only `primary`)                                                                      |
| "Desactivar", then "Reactivar"                                             | "Se desactivó…" with "Inactivo" in text, then "Se reactivó…"; there is no "Eliminar"                                                      |
| Sign in as the `scorer` account and open "Equipos"                         | The list with the colors, "solo la directiva puede cambiarlos", no buttons in the list                                                    |
| Phone view (DevTools), keyboard only                                       | Buttons and the color pickers full size (44 px); the focus moves to the form heading, to a field error and to the result message          |
| Switch to English                                                          | "Teams", "New team", "Primary color", "Inactive", "The team … was created."                                                               |

### 4.8 Players (B2, Task 4)

Signed in as `board@example.com`, open "Jugadores" from the league home of `ORG`. Use made-up names only.

| Step                                                                                   | Expected                                                                                                                                  |
| -------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Look at the screen without players                                                     | "Aún no hay jugadores. Agrega el primero.", the search box and "Nuevo jugador"                                                            |
| "Nuevo jugador", "Guardar" with everything empty                                       | "Escribe el nombre del jugador." and "Escribe los apellidos del jugador."; the focus goes to "Nombre"                                     |
| "Nombre" "Jugador", "Apellidos" "Prueba Uno", "Batea" "Zurdo", "Guardar"               | "Se agregó a «Jugador Prueba Uno».", and the list shows it with "Batea: Zurdo"                                                            |
| Add "Jugadór" "Prueba Dos", then another "Jugador" "Prueba Uno"                        | Both are added: two players may share a name; sorted by name                                                                              |
| Search "prueba"                                                                        | "Resultados de «prueba»: 3" and the three players                                                                                         |
| Search "DOS jugador"                                                                   | Only "Jugadór Prueba Dos": any word order, case and accents ignored                                                                       |
| Search "nadie"                                                                         | "Ningún jugador coincide con «nadie».", different from the empty list text                                                                |
| "Ver todos"                                                                            | Every player again; the focus goes back to the search box                                                                                 |
| Open "Jugador Prueba Uno"                                                              | Its screen: the name as heading, "Batea: Zurdo", "Lanza: Sin especificar", "Editar" and "Volver a los jugadores"                          |
| "Editar", change "Apellidos" to "Prueba Tres", "Batea" to "Sin especificar", "Guardar" | "Se guardaron los datos de «Jugador Prueba Tres»."; the heading and the data change                                                       |
| Open the same player in two tabs, "Editar" in both; save "Prueba Cuatro" in the first  | Saved in the first tab                                                                                                                    |
| Save "Prueba Cinco" in the second tab                                                  | "Alguien más cambió los datos de este jugador mientras lo editabas…" above the form; "Prueba Cinco" stays typed                           |
| "Cancelar" in the second tab                                                           | The current data ("Prueba Cuatro"); editing and saving again works                                                                        |
| Add players until there are more than 20                                               | "Página 1 de 2" with "Anterior" and "Siguiente"                                                                                           |
| Sign in as the `scorer` account and open "Jugadores" and one player                    | The list, the search and the data, "solo la directiva puede cambiarlos"; no "Nuevo jugador" or "Editar"                                   |
| Phone view (DevTools), keyboard only                                                   | Buttons and rows full size (44 px), no horizontal scroll; the focus moves to the form heading, to a field error and to the result message |
| Switch to English                                                                      | "Players", "New player", "Search by name", "Bats", "Throws"                                                                               |

### 4.9 Player CURP (B2, Task 5)

Never type a real CURP, not even yours. These are fake (initials `XXXX`) and pass the validation:

- Adult A: `XXXX000101HYNXXX09`. Adult B: `XXXX900615HYNXXX02`. Minor (born in 2015): `XXXX150615HYNXXXA9`.
- For another one, change the date (`YYMMDD`) in the command and run it at the root of the repo. The last
  character before the check digit is a digit for people born before 2000 and a letter from 2000 on:

```bash
node -e "import('@baseball-tournaments/contracts/baseball').then((c) => { const s = 'XXXX' + '850320' + 'HYNXXX' + '0'; console.log(s + c.computeCurpCheckDigit(s)); })"
```

Signed in as `board@example.com`, open "Jugadores" and a player.

| Step                                                                                         | Expected                                                                                                                                    |
| -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Look at the "Identidad" card                                                                 | "Este jugador aún no tiene CURP registrada." and "Agregar CURP"                                                                             |
| "Agregar CURP", "Guardar CURP" with everything empty                                         | "Escribe la CURP del jugador." and "Para guardar la CURP, el jugador debe aceptar el aviso de privacidad."; the focus goes to "CURP"        |
| Type adult A in lowercase, "Guardar CURP" without the checkbox                               | It is shown in uppercase; it is not saved and the focus goes to the checkbox                                                                |
| Change the last character, "Guardar CURP"                                                    | "Esa CURP no es válida…" under the field                                                                                                    |
| Type the minor's CURP                                                                        | "La CURP es de una persona menor de 18 años…"; nothing is sent                                                                              |
| Adult A, check the box, "Guardar CURP"                                                       | "Se guardó la CURP.", `••••••••••••••XX09` and the version and date of the notice                                                           |
| Reload the page                                                                              | The same masked CURP; the address and the tab title never show it                                                                           |
| Open another player and add adult A                                                          | "Esa CURP ya está registrada en la liga con otro jugador." above the form, without saying who                                               |
| Back to the first player, "Corregir CURP"                                                    | An empty field and the box unchecked                                                                                                        |
| Adult B, check the box, "Guardar CURP"                                                       | "Se corrigió la CURP.", ending in `XX02`; adult A can now be added to the other player                                                      |
| Open a player without CURP in two tabs, "Agregar CURP" in both; save a different one in each | The second tab says "Este jugador ya tiene una CURP registrada…"; "Cancelar" shows the one saved first                                      |
| Sign in as the `scorer` account and open the player                                          | No "Identidad" card, and no `identity` request in the Network tab of DevTools                                                               |
| Phone view (DevTools), keyboard only                                                         | Field, checkbox row and buttons full size (44 px), no horizontal scroll; the focus moves to the form heading, to an error and to the result |
| Switch to English                                                                            | "Identity", "Add CURP", "Privacy notice"                                                                                                    |

### 4.10 Show the CURP and search by CURP (B2, Task 6)

Use the fake CURPs of 4.9. Signed in as `board@example.com`, give adult A to one player (4.9) first.

| Step                                                                                 | Expected                                                                                                       |
| ------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------- |
| "Jugadores" → "Buscar por CURP"                                                      | The "Buscar por CURP" screen; the address ends in `/players/search-by-curp`                                    |
| "Buscar" with the field empty                                                        | "Escribe la CURP del jugador."; the focus goes to "CURP"                                                       |
| Paste adult A in lowercase with spaces around, "Buscar"                              | "Este jugador de la liga tiene esa CURP:" and the player; the address bar never shows the CURP                 |
| Change the last character, "Buscar"                                                  | "Esa CURP no es válida…" under the field; nothing is sent (Network tab)                                        |
| Search adult B (nobody has it)                                                       | "Ningún jugador de la liga tiene esa CURP."                                                                    |
| Search adult A again and open the player                                             | The player screen; Back in the browser shows an empty search (nothing kept in the history)                     |
| On the "Identidad" card, "Ver CURP"                                                  | `XXXX000101HYNXXX09` in large monospaced type, "Se oculta en 30 s" counting down; the button becomes "Ocultar" |
| Wait 30 seconds                                                                      | Masked again (`••••••••••••••XX09`); the focus stays on the button, now "Ver CURP"                             |
| "Ver CURP", then "Ocultar"                                                           | Masked at once                                                                                                 |
| "Ver CURP", switch to another tab and back                                           | Masked                                                                                                         |
| "Ver CURP", then "Volver a los jugadores" and open the player again                  | Masked                                                                                                         |
| DevTools → Network: the `reveal` and `search-by-curp` requests                       | `POST`, `Cache-Control: no-store`; the CURP only in the response or request body, never in a URL               |
| A player without CURP                                                                | No "Ver CURP"                                                                                                  |
| Sign in as `scorer`: "Jugadores", then type `/players/search-by-curp` in the address | No "Buscar por CURP" link; the page shows "Sin acceso"; no "Ver CURP" on any player                            |
| In MongoDB, collection `auditLogs`                                                   | One `playerIdentity.revealed` per "Ver CURP", one `player.searchedByCurp` per search; no CURP or hash in them  |
| API logs of the session                                                              | No CURP; a path such as `/api/organizations/<id>/players/XXXX…/identity` is logged as `…/players/:masked/…`    |
| Phone view (DevTools), keyboard only                                                 | Buttons and field 44 px, no horizontal scroll; the full CURP readable without zooming                          |
| Switch to English                                                                    | "Show CURP", "Hides in 30 s", "Search by CURP", "No player of the league has that CURP."                       |

### 4.11 Teams of a tournament (B2, Task 7)

Signed in as `board@example.com`, have at least one tournament in `draft` or `active` (4.4) and three teams
(4.7), one of them deactivated.

| Step                                                                                 | Expected                                                                                                    |
| ------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| "Torneos" → on a tournament, "Equipos de …"                                          | The "Equipos de …" screen; the address ends in `/tournaments/<id>/teams`; "Volver a los torneos" goes back  |
| Look at the screen without teams                                                     | "Aún no hay equipos inscritos en este torneo. Inscribe el primero." and "Inscribir equipo"                  |
| "Inscribir equipo"                                                                   | The form; the focus goes to its heading; "Equipo" lists only the active teams, by name                      |
| "Inscribir" without choosing                                                         | "Elige el equipo que quieres inscribir."; the focus goes to "Equipo"; nothing is sent                       |
| Choose a team, "Inscribir"                                                           | "Se inscribió el equipo «…»."; the team appears with its color bar, its color squares and "Inscrito el …"   |
| "Inscribir equipo" again                                                             | The registered team is no longer in "Equipo"                                                                |
| Register the other active team, then open "Inscribir equipo"                         | "Todos los equipos activos ya están inscritos…" and only "Cancelar"                                         |
| Open the screen in two tabs, choose the same team in both, "Inscribir"               | The second tab says "Ese equipo ya está inscrito en el torneo."; the form stays                             |
| Double-click "Inscribir" quickly (Network tab)                                       | One `POST .../team-entries`                                                                                 |
| In a second tab deactivate a team in "Equipos"; register it in the first             | "El equipo está desactivado. Reactívalo en Equipos para inscribirlo."                                       |
| With teams registered in a draft tournament, "Torneos" → "Eliminar" → "Sí, eliminar" | "El torneo tiene equipos inscritos y no se puede eliminar. Puedes cancelarlo."; the tournament stays        |
| Finish (or cancel) the tournament in "Torneos" and open "Equipos de …"               | The list without "Inscribir equipo" and "El torneo está terminado: ya no se pueden inscribir equipos."      |
| Sign in as the `scorer` account and open "Equipos de …"                              | The list, "solo la directiva puede inscribir equipos", no "Inscribir equipo"                                |
| In MongoDB, collection `auditLogs`                                                   | One `teamEntry.created` per registration with `changedFields` only, no team names                           |
| Phone view (DevTools), keyboard only                                                 | Buttons and the selector 44 px, no horizontal scroll; the focus moves to the form heading and to the result |
| Switch to English                                                                    | "Teams of …", "Register team", "Back to tournaments", "Registered on …"                                     |

### 4.12 Team managers and "Mi equipo" (B2, Task 8)

Prerequisite: two extra accounts made by the super admin as in §2 steps 3 and 4, for example
`manager@example.com` ("Manager Test") and `manager2@example.com`, each with its password set, but
**without** any membership. Have two active teams and one deactivated team (4.7), and one of the active
teams registered in a draft or active tournament (4.11). Signed in as `board@example.com`:

| Step                                                                                        | Expected                                                                                                          |
| ------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| "Equipos" → on the registered team, "Managers de …"                                         | The "Managers de …" screen; the address ends in `/teams/<id>/managers`; "Volver a los equipos" goes back          |
| Look at the screen without managers                                                         | "Este equipo aún no tiene managers. Asigna el primero." and "Asignar manager"                                     |
| "Asignar manager", "Asignar" with the field empty                                           | "Escribe el correo de la cuenta."; the focus goes to the field; nothing is sent                                   |
| Type `nadie@example.com`, "Asignar"                                                         | "No hay una cuenta activa con ese correo…" above the form; the email stays typed                                  |
| Type ` MANAGER@example.com`, "Asignar"                                                      | "Se asignó a Manager Test como manager."; the list shows "Manager Test", `manager@example.com` and "Asignado: …"  |
| "Asignar manager" with `manager@example.com` again                                          | "Esa cuenta ya es manager de este equipo."                                                                        |
| Open the screen in two tabs; assign `manager2@example.com` in the first, then in the second | The second tab says "Esa cuenta ya es manager…" and its list now shows both                                       |
| In a private window sign in as `manager@example.com` and open the league                    | "Mi equipo" with that team, its color and its tournament with its status; the tournament opens its teams screen   |
| As the manager, type the managers address of the team, then "Equipos"                       | "Sin acceso" on the managers screen; in "Equipos" no "Managers de …" and no edit buttons                          |
| Back as the board, on "Manager Test": "Quitar", then "Cancelar"                             | Nothing changes                                                                                                   |
| "Quitar" → "Sí, quitar"                                                                     | "Se quitó a Manager Test como manager."; the item leaves the list                                                 |
| In the private window, reload the league                                                    | The league no longer opens ("Sin acceso"): the account has no role left                                           |
| Remove `manager2@example.com` in one tab, then try to remove it in the other                | "Ese manager ya no estaba asignado. Actualizamos la lista."                                                       |
| Open "Managers de …" of the deactivated team                                                | "El equipo está desactivado: no se le pueden asignar managers…" and no "Asignar manager"                          |
| Deactivate a team in another tab, then assign a manager to it in the first                  | "El equipo está desactivado. Reactívalo en Equipos para asignarle managers."                                      |
| Sign in as the `scorer` account                                                             | No "Mi equipo" on the league home; no "Managers de …" in "Equipos"                                                |
| In MongoDB, collections `memberships` and `auditLogs`                                       | A `manager` membership with `scope: { type: 'team', id: <team id> }`; `membership.created`/`deleted`, no email    |
| Phone view (DevTools), keyboard only                                                        | Field and buttons 44 px, no horizontal scroll; the focus moves to the form heading, to an error and to the result |
| Switch to English                                                                           | "Managers of …", "Assign manager", "Account email", "My team"                                                     |

### 4.13 Roster proposals (B2, Task 9)

Prerequisite: 4.11 and 4.12 done, with `manager@example.com` again manager of a team ("Fake Lions")
registered in a draft or active tournament, a second registered team, and two players in "Jugadores"
(4.8), one of them without a CURP. Use only invented names and CURPs built as in 4.9.

| Step                                                                                                                                                       | Expected                                                                                                                                                                                                                                                                                   |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| As the manager, league home → "Mi equipo" → "Nómina" of the tournament                                                                                     | "Nómina de Fake Lions"; the address ends in `/teams/<entry id>/roster`; "Volver a los equipos del torneo" goes back                                                                                                                                                                        |
| Look at the empty roster                                                                                                                                   | "Aún no hay jugadores en la nómina. Propón el primero." and "Proponer jugador"                                                                                                                                                                                                             |
| "Proponer jugador", then "Proponer" with nothing filled                                                                                                    | "Busca y elige un jugador de la lista." and the number problem; the focus goes to the first field; nothing is sent                                                                                                                                                                         |
| Search part of a player's last name, press Enter                                                                                                           | "Encontramos N jugadores." is announced; choose one, type number `7`, check "Lanzador", "Proponer"                                                                                                                                                                                         |
| After proposing                                                                                                                                            | "Se propuso a … con el número 7."; the entry shows "Número 7", "Propuesto" and, without CURP, "Sin CURP"                                                                                                                                                                                   |
| "Proponer jugador" → "Un jugador nuevo", names only, number `8`                                                                                            | "Se registró y se propuso a … con el número 8."; the player now also appears in "Jugadores"                                                                                                                                                                                                |
| New player with a valid CURP but the notice unchecked                                                                                                      | "Para guardar la CURP, el jugador debe aceptar el aviso de privacidad."; nothing is sent                                                                                                                                                                                                   |
| New player with other names and the CURP of an existing player (notice checked)                                                                            | "Esa CURP ya estaba registrada en la liga: se propuso a ese jugador con el número …"; no name anywhere; "Jugadores" has no new player                                                                                                                                                      |
| Look at that entry in the roster (as the manager)                                                                                                          | "Jugador existente de la liga (pendiente de aprobación)", no name and no "Agregar CURP"                                                                                                                                                                                                    |
| As the board, open the same roster                                                                                                                         | The entry shows the real name of the player who has that CURP                                                                                                                                                                                                                              |
| As the manager, a new player with a taken number: once with the CURP of a player on the tournament, once with an unused valid CURP                         | Both say "Otro jugador del equipo ya usa ese número. Elige otro."; nothing is stored                                                                                                                                                                                                       |
| As the manager, "Agregar CURP" on a player without one, typing the CURP of another player                                                                  | "Esa CURP ya está registrada en la liga con otro jugador."; `auditLogs` gets `playerIdentity.setRejected`                                                                                                                                                                                  |
| Send more than 30 CURP saves (or 120 proposals) within 15 minutes from one browser                                                                         | The next one says "Demasiadas solicitudes. Espera un momento e inténtalo de nuevo."; it clears after 15 minutes                                                                                                                                                                            |
| Propose the same player again                                                                                                                              | "Ese jugador ya está registrado en este torneo." with no team name; the form stays                                                                                                                                                                                                         |
| Propose another player with number `7`                                                                                                                     | "Otro jugador del equipo ya usa ese número. Elige otro."; the form stays                                                                                                                                                                                                                   |
| On "Sin CURP": "Agregar CURP", type a CURP, accept the notice, "Guardar CURP"                                                                              | "Se guardó la CURP de …"; the "Sin CURP" badge goes away; the manager cannot see or correct it afterwards                                                                                                                                                                                  |
| As the manager, type the roster address of the second team                                                                                                 | "No tienes permiso para hacer esto." and "Intentar de nuevo"; no roster is shown                                                                                                                                                                                                           |
| As the board, "Torneos" → "Equipos de …" → "Ver nómina" of the second team; propose the player of step 5                                                   | "Ese jugador ya está registrado en este torneo." (the API also sends the team, only to the board)                                                                                                                                                                                          |
| As the board, set "Cambios de equipo por jugador" to 0 and "Una categoría por temporada" on (4.5); try a player active in another tournament of the season | "El jugador ya está en otro torneo de esta temporada…"                                                                                                                                                                                                                                     |
| Open the roster in two tabs, propose the same player to two teams at the same time                                                                         | Only one succeeds; the other says it is already registered                                                                                                                                                                                                                                 |
| Sign in as the `scorer` account and open "Ver nómina"                                                                                                      | The roster, "Puedes consultar la nómina…", no "Proponer jugador" and no "Agregar CURP"                                                                                                                                                                                                     |
| Finish the tournament (4.4) and open the roster as the board                                                                                               | "El torneo está terminado o cancelado: la nómina ya no acepta jugadores." and no "Proponer jugador"                                                                                                                                                                                        |
| In MongoDB, `rosterEntries` and `auditLogs`                                                                                                                | Entries with `status: 'proposed'`, `active: true`, `linkedByCurp: true` on the linked one; `rosterEntry.proposed` with reason `existing`/`created`/`matchedByCurp`; `rosterEntry.proposalRejected` for each refused proposal with a CURP (reason the code in camel case); no CURP anywhere |
| Phone view (DevTools), keyboard only                                                                                                                       | Inputs, radios, checkboxes and buttons 44 px, no horizontal scroll; the focus moves to the form, to an error and to the result                                                                                                                                                             |
| Switch to English                                                                                                                                          | "Roster of …", "Propose player", "No CURP", "See roster"                                                                                                                                                                                                                                   |

### 4.14 Board decisions on the roster (B2, Task 10)

Prerequisite: 4.13 done, with proposals on "Fake Lions": one player with a CURP, one without a CURP,
and the entry linked by CURP. Signed in as `board@example.com`, open "Ver nómina" of "Fake Lions".

| Step                                                                                      | Expected                                                                                                                                                                                                                    |
| ----------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Look at a proposed entry                                                                  | "Aprobar" and "Rechazar" under it; approved or rejected entries have none                                                                                                                                                   |
| On the player with a CURP: "Aprobar"                                                      | The question "¿Aprobar a … con el número …?" receives the focus; "Sí, aprobar" and "Cancelar"                                                                                                                               |
| "Cancelar", then "Aprobar" → "Sí, aprobar"                                                | "Se aprobó a … con el número …." is announced; the badge says "Aprobado"; the buttons go away                                                                                                                               |
| On the player without a CURP: "Aprobar" → "Sí, aprobar" with the field empty              | "Escribe el motivo."; the focus goes to "Motivo de la excepción (solo lo ve la directiva)"; nothing is sent                                                                                                                 |
| Type an invented reason (no personal data), "Sí, aprobar"                                 | "Aprobado" and "Aprobado sin CURP por excepción: …"                                                                                                                                                                         |
| On another proposal: "Rechazar", type a reason, "Sí, rechazar"                            | "Se rechazó a …. El equipo verá el motivo."; "Rechazado" and "Motivo del rechazo: …"                                                                                                                                        |
| Open the roster in two tabs; approve an entry in the first, then approve it in the second | "Alguien más cambió a este jugador…" and "Recargar nómina"; reloading shows it approved                                                                                                                                     |
| Approve the entry linked by CURP                                                          | The board sees the real name; in a private window, as the manager, the entry now shows that name                                                                                                                            |
| As the manager, open the roster                                                           | Statuses and "Motivo del rechazo: …" visible; no "Aprobar"/"Rechazar"; no exception text                                                                                                                                    |
| As the manager of the other team, propose the rejected player                             | It is accepted: a rejection frees the player                                                                                                                                                                                |
| Finish the tournament (4.4) and open the roster as the board                              | No "Aprobar" or "Rechazar"                                                                                                                                                                                                  |
| In MongoDB, `rosterEntries` and `auditLogs`                                               | `status`, `resolvedAt`, `resolvedBy`, `reason` / `curpExceptionReason` and `revision: 2` on the decided entries; `rosterEntry.approved` (reason `withCurp` / `curpException`) and `rosterEntry.rejected`, without the texts |
| Phone view (DevTools), keyboard only                                                      | Buttons and the text field 44 px, no horizontal scroll; the focus moves to the question, to an error and to the result                                                                                                      |
| Switch to English                                                                         | "Approve", "Reject", "Yes, approve", "Reason for the rejection (the team will see it)"                                                                                                                                      |

### 4.15 Releases and roster history (B2, Task 11)

Prerequisite: 4.14 done, with at least one approved player with a CURP on "Fake Lions", and the tournament
still active. Use invented reasons, never personal data.

| Step                                                                             | Expected                                                                                                                                                                                                                 |
| -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| As `board@example.com`, open "Ver nómina" of "Fake Lions"                        | Approved players show "Desde el …" (today) and a "Dar de baja" button; proposals keep "Aprobar"/"Rechazar"                                                                                                               |
| On an approved player: "Dar de baja"                                             | The question "¿Dar de baja a … (número …)?" receives the focus; "Sí, dar de baja" and "Cancelar"                                                                                                                         |
| "Cancelar"                                                                       | The panel closes and the focus goes back to "Dar de baja"                                                                                                                                                                |
| "Dar de baja" → "Sí, dar de baja" with the field empty                           | "Escribe el motivo."; the focus goes to "Motivo de la baja (lo verá el equipo)"; nothing is sent                                                                                                                         |
| Type an invented reason, "Sí, dar de baja"                                       | "Se dio de baja a …. El número … quedó libre." is announced and focused; the player leaves the list and appears under "Historial" with "Dado de baja", "Del … al …" and "Motivo de la baja: …"                           |
| Rejected entries                                                                 | They are under "Historial" too, with "Motivo del rechazo: …"                                                                                                                                                             |
| "Proponer jugador" with the released number                                      | Accepted: the number is free                                                                                                                                                                                             |
| As the manager of "Fake Lions" (private window), release another approved player | Same flow; the manager has no "Aprobar"/"Rechazar"                                                                                                                                                                       |
| As the manager of the other team, propose the released player                    | Refused: "transfers" message (with team changes 0, the player cannot join another team)                                                                                                                                  |
| As the manager of "Fake Lions", propose the released player again                | Accepted: the same team may take the player back                                                                                                                                                                         |
| As the scorer, open the roster                                                   | No "Dar de baja"; the history is visible                                                                                                                                                                                 |
| Open the roster in two tabs; release a player in the first, then in the second   | "Este jugador ya cambió de estado…" and "Recargar nómina"                                                                                                                                                                |
| Open the released player's page (Jugadores → the player) as the board            | "Historial de nóminas": tournament, "Fake Lions · número …", "Dado de baja", dates and reason                                                                                                                            |
| Same page as the manager of the other team                                       | Only that team's entries (or "Este jugador aún no aparece en ninguna nómina que puedas consultar.")                                                                                                                      |
| Same page as the scorer, for the player linked by CURP but not approved (4.13)   | The hidden entry is not listed; the board sees it                                                                                                                                                                        |
| Finish the tournament (4.4) and open the roster                                  | No "Dar de baja" for anyone                                                                                                                                                                                              |
| In MongoDB, `rosterEntries` and `auditLogs`                                      | The released entry has `status: released`, `active: false`, `reason`, `from`, `to`, `releasedAt`, `releasedBy` and `revision: 3`; `rosterEntry.released` with `changedFields` `status`, `reason`, `to`, without the text |
| Phone view (DevTools), keyboard only                                             | Buttons and the field 44 px, no horizontal scroll; focus to the question, to an error and to the result                                                                                                                  |
| Switch to English                                                                | "Release", "Yes, release", "History", "Roster history", "From … to …"                                                                                                                                                    |

### 4.16 Accounts (Admin web, PR A, tasks 1–4)

Prerequisite: section 2 done. Sign in as the super admin (`admin@example.com`). Use only invented
`@example.test` emails. Keep a private window at hand to open the links.

| Step                                                                                  | Expected                                                                                                                                             |
| ------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Open "Administración"                                                                 | A "Cuentas" card above "Elige una liga"                                                                                                              |
| Open "Cuentas"                                                                        | The accounts sorted by email, each with "Activa" or "Desactivada"; the super admin with its badge                                                    |
| "Buscar por correo": `ADMIN` with spaces before it, "Buscar"                          | "Cuentas cuyo correo empieza con «admin»: 1"                                                                                                         |
| Search `zzz`, then `.*`                                                               | "Ninguna cuenta tiene un correo que empiece con «…»" both times: the text is matched literally                                                       |
| "Ver todas"                                                                           | The full list again                                                                                                                                  |
| "Nueva cuenta" → "Crear cuenta" with the email empty                                  | "Escribe el correo."; the focus goes to the field; nothing is sent                                                                                   |
| Email `persona1@example.test`, name "Persona Uno", "Crear cuenta"                     | "Enlace de invitación para Persona Uno" receives the focus: the link, "Funciona una sola vez, hasta el …" and the warning                            |
| "Copiar enlace"                                                                       | "Enlace copiado."                                                                                                                                    |
| Paste the link in the private window                                                  | The link ends in `/reset-password#token=…` (fragment, never `?token=`); "Poner contraseña" opens; set one and sign in as that account                |
| Back in the admin window: "Listo"                                                     | The panel closes and the focus goes back to "Nueva cuenta"; reloading never shows the link again                                                     |
| Create `persona1@example.test` again                                                  | The "email already taken" message above the form                                                                                                     |
| "Nuevo enlace" on `persona1` → "Cancelar"                                             | The focus goes back to "Nuevo enlace"                                                                                                                |
| "Nuevo enlace" → "Crear enlace"                                                       | "Nuevo enlace para Persona Uno" with a new link; the invitation link from before answers "invalid link" in the private window                        |
| DevTools, Network "Slow 3G", then "Nuevo enlace" → "Crear enlace"                     | While it waits, "Nueva cuenta" and the other accounts' actions are disabled                                                                          |
| Sign in as `persona1` in the private window; in the admin window "Desactivar" on them | "¿Desactivar a Persona Uno? Se cerrarán todas sus sesiones…"; "Cancelar" returns the focus to "Desactivar"                                           |
| Confirm "Desactivar"                                                                  | "Cuenta de Persona Uno desactivada…" announced; the row shows "Desactivada" and "Reactivar"; no "Nuevo enlace"                                       |
| In the private window, open another page                                              | The session ends and signing in again fails                                                                                                          |
| "Reactivar"                                                                           | "La cuenta de Persona Uno está activa de nuevo… envíale un enlace nuevo"; "Nuevo enlace" is back                                                     |
| With a link panel open for an account, deactivate that account                        | The panel closes: the server voided that link                                                                                                        |
| "Desactivar" on your own account while you are the only active super admin            | The `LAST_SUPER_ADMIN` message inside the confirmation; nothing changes                                                                              |
| In MongoDB, `users` and `auditLogs`                                                   | `persona1` has `status`, `tokenVersion` raised and an internal `revision`; entries for the creation, the links and the status changes, never a token |
| Sign out, sign in as `board@example.com`, type `/admin/accounts`                      | "Sin permiso"; the "Cuentas" card is not shown                                                                                                       |
| Phone view (DevTools), keyboard only                                                  | Buttons and fields 44 px, the primary button full width, no horizontal scroll, focus always visible                                                  |
| Switch to English                                                                     | "Accounts", "New account", "Copy link", "New link", "Deactivate", "Reactivate"                                                                       |

### 4.17 League roles (Admin web, PR B, tasks 6–8)

Prerequisite: section 4.16 done (`persona1@example.test` exists and has a password). Create
`persona2@example.test` the same way and set its password. Sign in as the super admin
(`admin@example.com`) and open a league.

| Step                                                                                   | Expected                                                                                                          |
| -------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| League home                                                                            | A "Roles de la liga" card                                                                                         |
| Open it                                                                                | "Directiva" and "Anotadores", each with its people or "Esta liga aún no tiene …"; "Ir a Equipos" for the managers |
| "Asignar rol" → "Asignar" with nothing chosen                                          | "Busca y elige una cuenta activa." and "Elige un rol."; the focus goes to the first one missing                   |
| Search `persona`, "Buscar"                                                             | "Encontramos 2 cuentas." as radio buttons with name and email                                                     |
| Choose `persona1`, "Anotador", "Asignar"                                               | "Persona Uno ahora tiene el rol Anotador en la liga…" receives the focus; the row is under "Anotadores"           |
| Assign the same again                                                                  | "Esa cuenta ya tiene ese rol en la liga."; the list reloads                                                       |
| Deactivate `persona2` in "Cuentas", come back and search it                            | Its option is disabled and says "Cuenta desactivada"                                                              |
| "Asignar rol" → "Cancelar"                                                             | The focus goes back to "Asignar rol"                                                                              |
| Sign in as `persona1` in a private window                                              | "Mi cuenta" shows "Anotador" in that league                                                                       |
| Reactivate `persona2`; assign them "Directivo"                                         | They appear under "Directiva"                                                                                     |
| "Quitar" on `persona1` → "Cancelar"                                                    | "¿Quitar el rol Anotador a Persona Uno?…"; cancel returns the focus to "Quitar"                                   |
| "Quitar" → "Confirmar"                                                                 | "Se quitó el rol Anotador a Persona Uno…" receives the focus; the row is gone                                     |
| With only one board member left, "Quitar" on them                                      | The question adds "Es el último directivo de la liga…"; confirming is allowed and the group shows its empty text  |
| Two tabs on the roles page: remove a role in one, then in the other                    | "… ya no tenía el rol …. Actualizamos la lista."                                                                  |
| As a board member in another window, remove their role here, then open "Equipos" there | A permission error: the API checks the role on every request                                                      |
| Sign in as `board@example.com`, type `/admin/leagues/<id>/roles`                       | "Sin permiso"; the league home shows no roles card                                                                |
| In MongoDB, `auditLogs`                                                                | `membership.created` and `membership.deleted` entries, with field names only, never an email                      |
| Phone view (360 px), keyboard only                                                     | Buttons and radios 44 px, no horizontal scroll, focus always visible                                              |
| Switch to English                                                                      | "League roles", "Assign role", "Remove"                                                                           |

### 4.18 Leagues (B3, PR1, tasks 1–2)

Prerequisite: section 0 done. Sign in as the super admin (`admin@example.com`). Use only invented
names such as "Fake Liga Norte".

| Step                                                        | Expected                                                                                           |
| ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Open "Administración"                                       | The "Cuentas" and "Ligas" cards                                                                    |
| Open "Ligas"                                                | Every league with its name and identifier; an inactive one says "Inactiva"; each links to its home |
| "Nueva liga", type `Fake LIGA Norte` in "Identificador"     | The field shows `fake-liga-norte`: capitals are never sent                                         |
| "Crear liga" with the name empty                            | The error under "Nombre", which gets the focus; nothing is sent                                    |
| Name "Fake Liga Norte", "Crear liga"                        | "Se creó la liga …" receives the focus; the list reloads with the new league                       |
| Create another league with the identifier `fake-liga-norte` | The "identifier already taken" text under "Identificador", which gets the focus                    |
| "Editar" on a league, change the identifier                 | A warning under the field: the identifier is part of the league's addresses                        |
| "Cancelar"                                                  | The focus goes back to "Editar"                                                                    |
| "Editar" → rename "Organización de ejemplo" → save          | "Se guardó la liga …"; back in "Administración" the league picker shows the new name               |
| Save the same values again                                  | Saved, and in MongoDB `auditLogs` there is no new `organization.updated` entry                     |
| In MongoDB, `auditLogs`                                     | `organization.updated` with `changedFields` (`name` or `slug`), never the old or new value         |
| "Mi cuenta" of an account with a role                       | The group says "Ligas"; the league's new name shows after that account signs in again              |
| Sign in as `board@example.com`, type `/admin/leagues`       | "Sin acceso"; no "Ligas" card                                                                      |
| Phone view (360 px), keyboard only                          | Buttons and fields 44 px, no horizontal scroll, focus always visible                               |
| Switch to English                                           | "Leagues", "New league", "Identifier"                                                              |

### 4.19 Umpires (B3, PR2, task 3)

Prerequisite: section 0 done. Sign in as `board@example.com`. Use only invented names such as
"Fake Umpire Uno".

| Step                                                       | Expected                                                                                       |
| ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Open the league → "Árbitros"                               | The "Árbitros" card with its icon; the list or "No hay árbitros que mostrar."                  |
| "Nuevo árbitro"                                            | Only a "Nombre" field, with the hint "Solo el nombre; sin teléfono ni datos personales…"       |
| "Guardar" with the name empty                              | "Escribe el nombre del árbitro." under "Nombre", which gets the focus; nothing is sent         |
| Name "Fake Umpire Uno", "Guardar"                          | "Se creó el árbitro «Fake Umpire Uno»." receives the focus; the list shows it                  |
| "Nuevo árbitro" "FAKE UMPIRE UNO", "Guardar"               | "Ya existe un árbitro con ese nombre. Elige otro."; the form keeps the text                    |
| "Editar" on "Fake Umpire Uno", rename to "Fake Umpire Dos" | "Se guardó el árbitro «Fake Umpire Dos»."                                                      |
| "Desactivar"                                               | "Se desactivó …"; the item says "Inactivo"; with "Mostrar: Inactivos" it is listed             |
| "Reactivar"                                                | "Se reactivó …"; with "Mostrar: Activos" it is listed again                                    |
| In MongoDB, `auditLogs`                                    | `umpire.created`, `umpire.updated`, `umpire.deactivated`, `umpire.activated`, field names only |
| Sign in as the `scorer` account and open "Árbitros"        | The list with the read-only text and no buttons                                                |
| Phone view (360 px), keyboard only                         | Buttons and fields 44 px, no horizontal scroll, focus always visible                           |
| Switch to English                                          | "Umpires", "New umpire", "Inactive"                                                            |

### 4.20 Games (B3, PR2, task 4)

Prerequisite: section 0 done, a tournament in `draft` or `active` with at least two registered teams
(section 4 teams) and an active venue. Sign in as `board@example.com`. Use only invented names.

| Step                                                                         | Expected                                                                                                                                                   |
| ---------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| "Torneos" → "Partidos de …" on the tournament                                | "Partidos de …" with "Aún no hay partidos programados en este torneo. Programa el primero."                                                                |
| "Nuevo partido"                                                              | "Equipo local", "Equipo visitante", "Fecha", "Hora" and "Estadio"; the heading gets the focus                                                              |
| Pick a home team                                                             | That team is disabled in "Equipo visitante" (it cannot be picked twice)                                                                                    |
| "Estadio"                                                                    | Only the active venues of the league                                                                                                                       |
| A date inside the tournament, 10:00, an active venue → "Programar partido"   | "Se programó el partido … vs. …"; the list shows the date as a heading and the game at 10:00, "Programado", both teams with their color bars and the venue |
| "Nuevo partido" with a date outside the tournament → "Programar partido"     | "La fecha debe estar entre el … y el …" under "Fecha", which gets the focus; nothing is sent                                                               |
| Open the form, deactivate the chosen venue in another tab ("Estadios"), save | "El estadio está desactivado. Reactívalo en Estadios o elige otro."; the form stays open                                                                   |
| In MongoDB, `games`                                                          | `startsAt` is the time in UTC (10:00 in Mérida → 16:00 UTC), `status: scheduled`, `revision: 1`                                                            |
| In MongoDB, `auditLogs`                                                      | `game.created` with field names only                                                                                                                       |
| Sign in as a `manager` (or the `scorer`) account and open "Partidos de …"    | The list with the read-only text and no "Nuevo partido" button                                                                                             |
| Phone view (360 px), keyboard only                                           | Buttons and fields 44 px, no horizontal scroll, focus always visible                                                                                       |
| Switch to English                                                            | "Games of …", "New game", "Scheduled"                                                                                                                      |

### 4.21 Double booking (B3, PR2, task 5)

Prerequisite: section 4.20 done, with one game at 10:00, and a second tournament in `draft` or
`active` with two registered teams. Sign in as `board@example.com`. Use only invented names.

| Step                                                                                                                                                      | Expected                                                                                                                           |
| --------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| "Partidos de …" of the first tournament → "Nuevo partido": the same home team, another rival, the same date at 11:00, another venue → "Programar partido" | "Uno de los equipos ya tiene un partido a menos de 2 horas de esta hora. Elige otra hora." with "Ver partido"; the form stays open |
| "Ver partido"                                                                                                                                             | The 10:00 game of the list gets the focus (and the scroll)                                                                         |
| "Partidos de …" of the second tournament → "Nuevo partido": the same date, 10:00, the venue of the first game                                             | "El estadio ya tiene un partido a menos de 2 horas de esta hora, en este u otro torneo…" with "Ver partido"                        |
| "Ver partido"                                                                                                                                             | The games of the first tournament open with the focus on the 10:00 game                                                            |
| Back in the second tournament, the same game at 13:00 (3 hours later)                                                                                     | "Se programó el partido …"; it saves                                                                                               |
| A game of the same team exactly 2 hours after (12:00)                                                                                                     | It saves: exactly 120 minutes apart is allowed                                                                                     |
| "Posponer" the 10:00 game with a reason (4.23), then schedule another game at its venue and time                                                          | It saves: a postponed game does not keep its slot                                                                                  |
| Switch to English                                                                                                                                         | "One of the teams already has a game less than 2 hours from this time…", "View game"                                               |

### 4.22 Edit and reschedule (B3, PR3, task 6)

Prerequisite: section 4.20 done, with a `scheduled` game at 10:00 whose teams and venue have no other
`scheduled` game between 08:01 and 13:59 that day (move or postpone the games of 4.21 if needed). Sign
in as `board@example.com`. Use only invented names and reasons.

| Step                                                                                         | Expected                                                                                                                             |
| -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| "Partidos de …" → "Editar" on the 10:00 game                                                 | "Editar partido" with the teams, date, time and venue of the game and an empty "Motivo del cambio"; the heading gets the focus       |
| "Motivo del cambio"                                                                          | Its help says it is required for a change of date, time, venue or team and warns not to write personal data (names, phones, CURP)    |
| Change the time to 12:00 → "Guardar cambios" without a reason                                | "Escribe el motivo: cambiaste la fecha, la hora, el estadio o un equipo." under the reason, which gets the focus; nothing is sent    |
| Type "Fake reason: field maintenance" → "Guardar cambios"                                    | "Se guardaron los cambios del partido … vs. …"; the game shows 12:00 and "Historial de cambios (1)"                                  |
| Open "Historial de cambios (1)"                                                              | When it changed (league time), "Fecha y hora: … 10:00 → … 12:00" and "Motivo: Fake reason: field maintenance"                        |
| "Editar" → "Guardar cambios" without changing anything                                       | The form closes; no new history item                                                                                                 |
| Open the games in two tabs, "Editar" the same game in both, change the time and save in both | The second tab shows "Alguien más cambió este partido mientras lo editabas…" with "Recargar"; "Recargar" shows the game as it is now |
| Sign in as the `scorer` or a `manager` account and open "Partidos de …"                      | The history is visible; there is no "Editar"                                                                                         |
| In MongoDB, `games`                                                                          | `revision` grew by one per save; `changeHistory` items have `at`, `actorId`, `field`, `from`, `to`, `reason`                         |
| In MongoDB, `auditLogs`                                                                      | `game.updated` with `changedFields: ["startsAt"]`, without the reason text                                                           |
| "Cancelar" a game with a reason (4.23)                                                       | That game has no "Editar"                                                                                                            |
| Phone view (360 px), keyboard only                                                           | "Editar", the history disclosure and the reason field are 44 px targets; focus always visible                                        |
| Switch to English                                                                            | "Edit", "Edit game", "Reason for the change", "Change history (1)", "Reload"                                                         |

### 4.23 Postpone, reschedule, cancel (B3, PR3, task 7)

Prerequisite: section 4.20 done, with a `scheduled` game whose teams and venue are free next Sunday at
10:00. Sign in as `board@example.com`. Use only invented reasons.

| Step                                                         | Expected                                                                                                                        |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| "Partidos de …" on the game                                  | "Editar", "Posponer" and "Cancelar"; no "Reprogramar"                                                                           |
| "Posponer"                                                   | A dialog "Posponer partido" with the game, "La fecha queda por definir…" and "Motivo"; the focus is inside the dialog           |
| Tab and Shift+Tab through the dialog                         | The focus stays inside the dialog                                                                                               |
| "Sí, posponer" without a reason                              | "Escribe el motivo…" under "Motivo", which gets the focus; nothing is sent                                                      |
| Type "Fake: lluvia" → "Sí, posponer"                         | "Se pospuso el partido …"; the badge reads "Pospuesto (fecha por definir)"; the buttons are "Editar", "Reprogramar", "Cancelar" |
| Schedule another game at the same venue, date and time       | It saves: a postponed game frees its slot (delete or move it before the next step)                                              |
| "Reprogramar"                                                | "Reprogramar partido" with "Fecha", "Hora", "Estadio" (the current one selected) and "Motivo"                                   |
| Next Sunday, 10:00, a reason → "Reprogramar"                 | "Se reprogramó el partido …"; the game shows under the new date as "Programado"                                                 |
| "Historial de cambios (2)"                                   | Both changes, newest first: "Estado: Pospuesto → Programado" with the new date and time, and "Estado: Programado → Pospuesto"   |
| "Cancelar" → "Volver"                                        | The dialog closes and the focus returns to "Cancelar"; nothing changes                                                          |
| "Cancelar" → a reason → "Sí, cancelar el partido"            | The dialog says cancelling is final; then "Se canceló el partido …", "Cancelado" and no buttons on the game                     |
| Open the games in two tabs, "Posponer" the same game in both | The second shows "Alguien más cambió este partido…" with "Recargar"                                                             |
| In MongoDB, `auditLogs`                                      | `game.statusChanged` with `changedFields` and `reason: "postponed"`, `"scheduled"` or `"cancelled"`; no reason text             |
| Sign in as the `scorer` or a `manager` account               | The statuses and the history are visible; no buttons                                                                            |
| Phone view (360 px), keyboard only                           | The dialog fits without horizontal scroll; Esc closes it; buttons 44 px; focus always visible                                   |
| Switch to English                                            | "Postpone", "Reschedule", "Cancel", "Postponed (date to be set)"                                                                |

### 4.24 Umpire assignment (B3, PR3, task 8)

Prerequisite: section 4.20 done, with a `scheduled` game at 10:00 and another tournament of the league
(or another day) where a second game can be scheduled. In "Árbitros", create "Fake Umpire Uno" and
"Fake Umpire Dos". Sign in as `board@example.com`. Use only invented names.

| Step                                                                                                                   | Expected                                                                                                                                  |
| ---------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| "Partidos de …" → "Editar" on the 10:00 game                                                                           | Under "Estadio", a group "Árbitros" with a checkbox per active umpire and the help "Opcional: hasta 4… Elegidos: 0 de 4."                 |
| Check "Fake Umpire Uno" and "Fake Umpire Dos" → "Guardar cambios" without a reason                                     | "Se guardaron los cambios del partido …"; the game shows "Árbitros: Fake Umpire Uno, Fake Umpire Dos"; no new "Historial de cambios" item |
| "Nuevo partido" (or "Editar" a game) 30 minutes later, in this or the other tournament, check "Fake Umpire Uno" → save | "Uno de los árbitros ya tiene un partido a menos de 2 horas de esta hora…" with "Ver partido", which leads to the 10:00 game              |
| The same at 12:00 (exactly 2 hours later)                                                                              | It saves                                                                                                                                  |
| With four umpires checked                                                                                              | The other checkboxes are disabled; "Elegidos: 4 de 4."                                                                                    |
| "Árbitros" → deactivate "Fake Umpire Dos" → back to "Partidos de …"                                                    | The 10:00 game still shows "Fake Umpire Dos"                                                                                              |
| "Nuevo partido"                                                                                                        | "Fake Umpire Dos" is not offered                                                                                                          |
| "Editar" the 10:00 game                                                                                                | "Fake Umpire Dos" is checked and reads "Desactivado: puede quedarse en este partido"; unchecking it and saving removes it                 |
| Sign in as the `scorer` or a `manager` account and open "Partidos de …"                                                | The umpire names are visible; no form                                                                                                     |
| In MongoDB, `auditLogs`                                                                                                | `game.updated` with `changedFields: ["umpires"]`, without ids or names                                                                    |
| Phone view (360 px), keyboard only                                                                                     | Each umpire row is a 44 px target, Space checks it, focus always visible; after a refused save the error gets the focus                   |
| Switch to English                                                                                                      | "Umpires", "Umpires: Fake Umpire Uno", "One of the umpires already has a game…"                                                           |

### 4.25 Scorer assignment (B3, PR3, task 9)

Prerequisite: section 4.20 done, with a `scheduled` game at 10:00. As the super admin, in "Cuentas"
create an account named "Fake Scorer Uno" with an invented `scorer.uno@example.test` email and set its
password (as in 4.16), then in "Roles de la liga" give it "Anotador" (as in 4.17). Use only invented data.

| Step                                                                                                                           | Expected                                                                                                                                                      |
| ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sign in as `board@example.com`, "Partidos de …" → "Nuevo partido"                                                              | Under "Árbitros", a select "Anotador" with "Sin anotador" chosen and "Fake Scorer Uno (scorer.uno@example.test)"; the help says only the board sees who it is |
| Fill the game, choose "Fake Scorer Uno" → "Programar partido"                                                                  | The new game shows "Anotador: Fake Scorer Uno"                                                                                                                |
| "Editar" that game → "Sin anotador" → "Guardar cambios" without a reason                                                       | It saves; the "Anotador" line is gone; no new "Historial de cambios" item                                                                                     |
| "Editar" again, choose "Fake Scorer Uno", save                                                                                 | "Anotador: Fake Scorer Uno" is back                                                                                                                           |
| Sign in as the `scorer` account or a `manager` and open "Partidos de …"                                                        | No "Anotador" line on any game and no form                                                                                                                    |
| Sign in as the super admin (no membership in the league) and open "Partidos de …"                                              | The game shows "Anotador: Fake Scorer Uno", as for the board                                                                                                  |
| As the super admin, "Roles de la liga" → "Quitar" the "Anotador" role of "Fake Scorer Uno"; back as the board, "Partidos de …" | The game still shows "Anotador: Fake Scorer Uno"                                                                                                              |
| "Editar" that game                                                                                                             | The select keeps it, reading "Fake Scorer Uno (scorer.uno@example.test), ya no es anotador de la liga"; "Nuevo partido" no longer offers it                   |
| In that edit, change only the time (with a reason) and save                                                                    | It saves and the stale scorer stays (it did not change)                                                                                                       |
| In MongoDB, `auditLogs`                                                                                                        | `game.updated` with `scorerId` in `changedFields`, without ids or emails                                                                                      |
| DevTools, Network: `GET …/scorers`                                                                                             | `Cache-Control: no-store`; each item only `userId`, `displayName`, `email`                                                                                    |
| Phone view (360 px), keyboard only                                                                                             | The select is a full-width 44 px target, its help is read with it, focus always visible                                                                       |
| Switch to English                                                                                                              | "Scorer", "No scorer", "Scorer: Fake Scorer Uno"                                                                                                              |

### 4.26 Result statuses and schedule lock (B4, task 2)

Since task 5 the scorer produces `submitted` from the browser (section 4.29), which can replace the
first step; `returned` and `published` still come from MongoDB until the review is built.
Prerequisite: section 4.20 done, with a `scheduled` game at 10:00.

| Step                                                                                                | Expected                                                                                 |
| --------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| In MongoDB, set `status: "submitted"` on that game; as `board@example.com` reload "Partidos de …"   | The game shows the badge "Enviado" and no "Editar", "Posponer" or "Cancelar"             |
| Repeat with `"returned"` and `"published"`                                                          | "Devuelto" with only "Cambiar anotador" (section 4.30), and "Publicado", without actions |
| With the game `submitted`, open another tab that still showed it as `scheduled` and "Editar" → save | "Este partido ya tiene un resultado en proceso…" and "Recargar" instead of saving        |
| With the game `submitted`, "Nuevo partido" with the same teams, venue and time                      | It saves: a game whose result is in review no longer holds its slot                      |
| Switch to English                                                                                   | "Submitted", "Returned", "Published"                                                     |
| Set the game back to `status: "scheduled"` in MongoDB (or delete it) when done                      | The game shows "Programado" and its actions again                                        |

### 4.27 My games of the scorer (B4, task 3)

Prerequisite: section 4.20 done, with two tournaments of the league, each with two registered teams.
As the super admin, in "Cuentas" create an account named "Fake Scorer Uno" with an invented
`scorer.uno@example.test` email and another named "Fake Scorer Dos" with `scorer.dos@example.test`, set
their passwords (as in 4.16), then in "Roles de la liga" give both "Anotador" (as in 4.17). Use only
invented data.

| Step                                                                                                                    | Expected                                                                                                                                                                                                               |
| ----------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sign in as `board@example.com`, "Partidos de …" of the first tournament → "Nuevo partido" with "Fake Scorer Uno"        | The game shows "Anotador: Fake Scorer Uno"                                                                                                                                                                             |
| Schedule another game in the second tournament with "Fake Scorer Uno", and one more with "Fake Scorer Dos"              | Three games saved                                                                                                                                                                                                      |
| League home as the board                                                                                                | No "Mis partidos" card                                                                                                                                                                                                 |
| Open `/admin/leagues/<id>/my-games` by hand as the board                                                                | "Sin acceso", with a way back to the league                                                                                                                                                                            |
| Sign in as "Fake Scorer Uno", open the league                                                                           | A "Mis partidos" card above the sections                                                                                                                                                                               |
| "Mis partidos"                                                                                                          | "Por capturar" lists both games of "Fake Scorer Uno" by date, each with its date and time, teams, venue and "Torneo: …"; "Devueltos" and "Enviados" show their empty state; the game of "Fake Scorer Dos" is not there |
| In MongoDB, set `status: "returned"` on one of the games, then `"submitted"` on the other; reload                       | The game moves to "Devueltos", then to "Enviados"; "Por capturar" shows its empty state                                                                                                                                |
| As the board, "Terminar" the second tournament (or "Cancelar torneo"); reload as "Fake Scorer Uno"                      | The game of that tournament is no longer listed: a closed tournament cannot be captured                                                                                                                                |
| Set `status: "published"` on a game and reload                                                                          | It is no longer listed (published games are not shown yet)                                                                                                                                                             |
| DevTools, Network: `GET …/my-games`                                                                                     | `Cache-Control: no-store`; each item only `id`, `tournament`, `status`, `revision`, start, `venue`, `home`, `away`, no emails                                                                                          |
| As the super admin, "Roles de la liga" → "Quitar" the "Anotador" role of "Fake Scorer Uno"; reload as "Fake Scorer Uno" | No "Mis partidos" card; the address answers "Sin acceso"                                                                                                                                                               |
| Phone view (360 px), keyboard only                                                                                      | The card is a full-width 44 px target; Tab reaches "Volver a la liga" and the card; each group has its heading; focus visible                                                                                          |
| Switch to English                                                                                                       | "My games", "To capture", "Returned", "Submitted", "Tournament: …"                                                                                                                                                     |
| Set the games back to `status: "scheduled"` in MongoDB (or delete them) when done                                       | They show in "Por capturar" again                                                                                                                                                                                      |

### 4.28 Capture a draft (B4, PR2, task 4)

Prerequisite: section 4.27 done, with "Fake Scorer Uno" assigned to a `scheduled` game of an active
tournament whose date is today or earlier (edit its date as the board if needed), and each team with at
least two approved roster players (sections 4.13–4.14). The tournament's "Desempate de un juego" is
"Volado" or "Entradas extra y, si sigue el empate, volado". Run
`npm run sync-indexes -w @baseball-tournaments/api` once for the two new `gameReports` indexes.
Use only invented data.

| Step                                                                                                                                        | Expected                                                                                                                                         |
| ------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Sign in as "Fake Scorer Uno", "Mis partidos"                                                                                                | Each game to capture or returned has "Capturar"; the submitted ones have none                                                                    |
| "Capturar" on the game                                                                                                                      | "Capturar partido", the teams, date, time and venue; "Aún no hay borrador…"; both teams at 0                                                     |
| "Guardar borrador" without changing anything                                                                                                | "Escribe un número entero de entradas…" under "Entradas jugadas", which gets the focus; "Marca al menos un jugador…" under each team             |
| "+" three times on the home team, "+" twice on the away team, innings `7`                                                                   | The fields show 3 and 2; no "Desempate" block                                                                                                    |
| "+" once more on the away team                                                                                                              | 3–3: the "Desempate" block appears with "Ganó …" for each team                                                                                   |
| Check two players of each team, type `23/7` as the sheet number of one, "Guardar borrador"                                                  | "Elige qué equipo ganó el volado." and the focus on the first option; nothing saved                                                              |
| Choose a winner, "Guardar borrador"                                                                                                         | "Borrador guardado a las …" is announced; the button reads "Guardando…" while it saves                                                           |
| Reload the page                                                                                                                             | "Último borrador guardado: …"; the score, the innings, the winner, the players and `23/7` are back                                               |
| Open the page in two tabs; save in one, then save in the other                                                                              | The second shows "Alguien más guardó este borrador…" with "Recargar"; "Recargar" shows the first tab's draft                                     |
| Type `12345678901` as a sheet number, "Guardar borrador"                                                                                    | "Usa a lo más 10 caracteres." under that field                                                                                                   |
| As the board, set the tournament's tiebreak to "Entradas extra"; save a 3–3 with a winner                                                   | "Este torneo no decide empates por volado…"                                                                                                      |
| As the board, assign the game to "Fake Scorer Dos"; sign in as them and "Capturar"                                                          | The draft of "Fake Scorer Uno" is there to continue; "Fake Scorer Uno" no longer has the game                                                    |
| As "Fake Scorer Uno", open the old capture address by hand                                                                                  | A permission error and "Intentar de nuevo": only the game's scorer opens it                                                                      |
| In MongoDB, set the game to `status: "returned"` and add a `returned` report with `version: 1` and `reviewComment: "Fake: revisa"`; open it | "La directiva devolvió este resultado." and "Comentario de la directiva: Fake: revisa"                                                           |
| Set the game to `status: "submitted"` in MongoDB; reload                                                                                    | "Este partido ya no se puede capturar." and no form                                                                                              |
| A game assigned to the scorer with a future date, "Capturar"                                                                                | "El partido es el …: podrás capturarlo a partir de ese día." and no form                                                                         |
| DevTools, Network: `PUT …/report` and `GET …/report/roster`                                                                                 | `Cache-Control: no-store`; participants with `rosterEntryId`, `number`, `player`; no `playerId`, `leagueId` or emails                            |
| A player linked by CURP and still proposed, as the scorer                                                                                   | Listed as "Jugador existente de la liga (pendiente de aprobación)"                                                                               |
| Phone view (360 px), keyboard only                                                                                                          | − and + are 44 px; no horizontal scroll; each team is a group with its legend; Tab order: score, innings, tiebreak, players, save; focus visible |
| Switch to English                                                                                                                           | "Capture game", "Save draft", "Tie-break", "Draft saved at …"                                                                                    |
| Set the games back to `status: "scheduled"` and delete the `gameReports` documents when done                                                | "Por capturar" lists them again                                                                                                                  |

### 4.29 Submit to review (B4, PR2, task 5)

Prerequisite: section 4.28 done up to a saved draft of a game of "Fake Scorer Uno" (today or earlier,
active tournament). Use only invented data.

| Step                                                                                                                                                                    | Expected                                                                                                                                                                       |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| As "Fake Scorer Uno", "Mis partidos" → "Capturar" on the game with the saved draft                                                                                      | Under "Guardar borrador", "Enviar a revisión" is enabled                                                                                                                       |
| "+" once on a team                                                                                                                                                      | "Enviar a revisión" is disabled and reads "Guarda el borrador antes de enviarlo a revisión."                                                                                   |
| "Guardar borrador"                                                                                                                                                      | "Borrador guardado a las …"; "Enviar a revisión" is enabled again                                                                                                              |
| "Enviar a revisión"                                                                                                                                                     | A dialog "¿Enviar a revisión?" with "Marcador: …", "Entradas jugadas: …", "Jugadores: …" and "Una vez enviado no podrás cambiarlo…"; the focus is inside                       |
| Esc (or "Volver")                                                                                                                                                       | The dialog closes and the focus is back on "Enviar a revisión"; nothing was sent                                                                                               |
| With a tie decided by a coin toss, open the dialog                                                                                                                      | It also reads "Ganó el volado: …"                                                                                                                                              |
| In another tab save the draft again, then "Enviar a revisión" → "Sí, enviar" in the first tab                                                                           | The dialog shows "Alguien más guardó este borrador…" and "Recargar"; "Recargar" shows the latest draft                                                                         |
| As the board, move the game to 12:00 in another window, then "Sí, enviar" in the scorer's tab                                                                           | "Alguien más cambió este partido…" and "Recargar"                                                                                                                              |
| "Recargar", then "Enviar a revisión" → "Sí, enviar"                                                                                                                     | The page reads "Enviado a revisión el …" (announced, with the focus) and the summary; no form, no buttons                                                                      |
| Reload the page                                                                                                                                                         | The same read-only summary                                                                                                                                                     |
| "Volver a Mis partidos"                                                                                                                                                 | The game is under "Enviados"                                                                                                                                                   |
| As the board, "Partidos de …" of the tournament                                                                                                                         | The game reads "Enviado", without "Editar", "Posponer" or "Cancelar"; its history shows "Estado: Programado → Enviado" and "Motivo: El anotador envió el resultado a revisión" |
| As the board, an old tab that still showed the game → "Editar" → save                                                                                                   | "Alguien más cambió este partido…" and "Recargar" (the game is not overwritten)                                                                                                |
| As "Fake Scorer Uno", a draft of another game with a player the board then releases with a date before the game (section 4.15), then "Enviar a revisión" → "Sí, enviar" | "Uno de los jugadores marcados ya no puede jugar este partido…" and "Recargar"; after reloading, that player shows "Ya no puede jugar este partido"                            |
| In MongoDB, `gameReports`                                                                                                                                               | The submitted document has `status: "submitted"`, `version: 1`, `submittedBy`, `submittedAt` and `result.winnerEntryId`; no `draft` document is left for that game             |
| In MongoDB, `auditLogs`                                                                                                                                                 | A `gameReport.submitted` entry with `changedFields` only, no names                                                                                                             |
| DevTools, Network: `POST …/report/submission`                                                                                                                           | `200`, `Cache-Control: no-store`; the body has `report` (without `submittedBy`) and `game: {status, revision}`                                                                 |
| Phone view (360 px), keyboard only                                                                                                                                      | Both buttons full width and 44 px; the dialog fits without horizontal scroll; focus visible                                                                                    |
| Switch to English                                                                                                                                                       | "Submit for review", "Submit for review?", "Yes, submit", "Submitted for review on …"                                                                                          |
| Set the game back to `status: "scheduled"` and delete its `gameReports` documents when done                                                                             | "Por capturar" lists it again                                                                                                                                                  |

### 4.30 Review: return, or approve and publish (B4, PR2, task 6)

Prerequisite: section 4.29 done up to a submitted game of "Fake Scorer Uno" (active tournament). Run
`npm run sync-indexes -w @baseball-tournaments/api` once for the new `appearances` index. Use only
invented data.

| Step                                                                                                                | Expected                                                                                                                                                                       |
| ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| As the board, "Partidos de …" of the tournament                                                                     | The submitted game has "Revisar" (primary); scheduled, returned and published games do not                                                                                     |
| "Revisar"                                                                                                           | "Revisar resultado", "Fake Bears en Fake Lions", "El anotador lo envió el …", the summary and the players of each team with "En la hoja: …" when written                       |
| With a player still `proposed` on the roster, or a sheet number different from the team number                      | An "Avisos" notice lists them; "Aprobar y publicar" stays enabled                                                                                                              |
| "Devolver al anotador" → "Devolver" with the comment empty (or only spaces)                                         | "Escribe qué debe corregir el anotador."; the field has the focus; nothing was sent                                                                                            |
| Esc                                                                                                                 | The dialog closes and the focus is back on "Devolver al anotador"                                                                                                              |
| "Devolver al anotador", write "Fake: faltan las carreras de la 5a", "Devolver"                                      | "Devolviste el resultado al anotador…" (announced, with the focus) and "Ver los partidos del torneo"                                                                           |
| "Ver los partidos del torneo"                                                                                       | The game reads "Devuelto", no "Revisar"; history "Motivo: La directiva devolvió el resultado al anotador"                                                                      |
| As "Fake Scorer Uno", "Mis partidos"                                                                                | The game is under "Devueltos"                                                                                                                                                  |
| "Capturar" on it, change the score, "Guardar borrador"                                                              | "La directiva devolvió este resultado." and "Comentario de la directiva: Fake: faltan…" stay after saving                                                                      |
| "Enviar a revisión" → "Sí, enviar"                                                                                  | "Enviado a revisión el …"; "Mis partidos" lists it under "Enviados"                                                                                                            |
| As the board, open "Revisar" in two tabs; "Aprobar y publicar" → "Sí, aprobar y publicar" in the first              | "Publicaste el resultado: Marcador: …" (announced, with the focus)                                                                                                             |
| In the second tab, "Aprobar y publicar" → "Sí, aprobar y publicar"                                                  | "Alguien más cambió este partido…" and "Recargar"; "Recargar" shows "Este resultado ya está publicado."                                                                        |
| "Partidos de …" as the board                                                                                        | The game reads "Publicado" with "Fake Lions 5 – 3 Fake Bears" and "7 entradas jugadas"; history "La directiva aprobó y publicó el resultado"                                   |
| "Ver jugadores"                                                                                                     | The button reads "Ocultar jugadores" (aria-expanded true) and lists "Local: …" and "Visitante: …" with "#N Nombre"                                                             |
| As a manager of one of the two teams, the same list                                                                 | The score and "Ver jugadores"; as a manager of another team, the score only                                                                                                    |
| A tie decided by a coin toss, published                                                                             | It also reads "Empate: ganó … por volado"                                                                                                                                      |
| As a scorer or manager, type the address `…/games/<id>/review`                                                      | "Sin acceso"; nothing is requested                                                                                                                                             |
| As the board, a submitted game of a `finished` tournament → "Aprobar y publicar"                                    | "El torneo está terminado o cancelado…" and "Recargar"                                                                                                                         |
| In MongoDB, `gameReports`, `games`, `appearances`                                                                   | Version 1 `returned` with `reviewComment`; version 2 `approved` with `approvedBy`, `approvedAt`; the game has `result` and `published`; one `scoresheet` appearance per player |
| In MongoDB, `auditLogs`                                                                                             | `gameReport.returned` (no comment text) and `game.published`; with `reason: "selfApproved"` when the board account had also submitted it                                       |
| DevTools, Network: `POST …/report/approval` and `GET …/participants`                                                | `200`, `Cache-Control: no-store`; the game answer has `result` without `reportId`, `version` or `publishedAt`                                                                  |
| Phone view (360 px), keyboard only                                                                                  | Both buttons full width and 44 px; the dialogs fit without horizontal scroll; focus visible                                                                                    |
| Switch to English                                                                                                   | "Review result", "Approve and publish", "Send back to the scorer", "See the tournament games"                                                                                  |
| When done, delete the `appearances`, the `gameReports` and the `result` of the game, and set it back to `scheduled` | "Por capturar" lists it again                                                                                                                                                  |

**Replace the scorer of a returned game.** On a second game of "Fake Scorer Uno", submitted and then
returned by the board as above, with a second scorer "Fake Scorer Dos" in the league:

| Step                                                                                        | Expected                                                                                                                                                                                            |
| ------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| As "Fake Scorer Uno", "Capturar" on the returned game, change the score, "Guardar borrador" | The draft is saved with the board's comment                                                                                                                                                         |
| As the super admin, remove the scorer role of "Fake Scorer Uno" ("Roles de la liga")        | "Fake Scorer Uno" no longer reaches the game ("Mis partidos" without it, or "Sin acceso"); nobody can resubmit it                                                                                   |
| As the board, "Partidos de …"                                                               | The returned game offers only "Cambiar anotador"; a submitted or published game does not                                                                                                            |
| "Cambiar anotador"                                                                          | A dialog names the game and says the new scorer continues the saved draft; "Anotador" lists the active scorers and "Fake Scorer Uno …, ya no es anotador de la liga" preselected; no "Sin anotador" |
| "Cambiar anotador" without changing the choice                                              | The dialog closes; nothing is sent                                                                                                                                                                  |
| Open it again, choose "Fake Scorer Dos", "Cambiar anotador"                                 | "Se cambió el anotador del partido …" (announced); the game reads "Anotador: Fake Scorer Dos", still "Devuelto"; no new history item                                                                |
| In another tab that still showed the old game, "Cambiar anotador" → another scorer          | "Alguien más cambió este partido…" and "Recargar" in the dialog                                                                                                                                     |
| As "Fake Scorer Dos", "Mis partidos" → "Devueltos" → "Capturar"                             | The draft of "Fake Scorer Uno" with its score and the board's comment                                                                                                                               |
| "Enviar a revisión" → "Sí, enviar"                                                          | "Enviado a revisión el …"; as the board the game has "Revisar" again                                                                                                                                |
| DevTools, Network: the `PATCH …/games/<id>` of the change                                   | Body `{ revision, scorerId }` only; `200`; in `auditLogs` a `game.updated` with `changedFields: ["scorerId"]`                                                                                       |
| Switch to English                                                                           | "Change scorer" on the button and the dialog title                                                                                                                                                  |
| Give the scorer role back to "Fake Scorer Uno" when done                                    |                                                                                                                                                                                                     |

### 4.31 Correct a published result (B4, PR2, task 7)

Prerequisite: section 4.30 done up to a published game of "Fake Scorer Uno" (5–3, active tournament),
with at least two approved players on the home roster. Use only invented data.

| Step                                                                                             | Expected                                                                                                                                               |
| ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| As the board, "Partidos de …" of the tournament                                                  | The published game has "Corregir resultado"; scheduled, submitted and returned games do not                                                            |
| "Corregir resultado"                                                                             | "Corregir resultado", "Resultado publicado: Fake Lions 5 – 3 Fake Bears", the form with 5 and 3, the innings and the checked players                   |
| "Revisar corrección" without changing anything, with a reason                                    | "No cambiaste nada: modifica el marcador…" is announced; no dialog                                                                                     |
| "+" once on the home team, empty reason, "Revisar corrección"                                    | "Escribe por qué corriges el resultado." under "Motivo de la corrección", which gets the focus; the counter reads "0 de 300 caracteres"                |
| Uncheck the first home player, check the second, write "Fake: faltó una carrera en la 5a"        | The counter follows the text                                                                                                                           |
| "Revisar corrección"                                                                             | A dialog "¿Corregir el resultado publicado?" with "Marcador (Fake Lions-Fake Bears): 5-3 → 6-3", the summary and "Motivo: Fake: faltó…"                |
| Esc                                                                                              | The dialog closes and the focus is back on "Revisar corrección"; nothing was sent                                                                      |
| Open the page in two tabs; "Sí, corregir" in the first, then in the second                       | First: "Corregiste el resultado: 5-3 → 6-3." (announced, with the focus). Second: "Alguien más cambió este partido mientras lo corregías…", "Recargar" |
| "Ver los partidos del torneo"                                                                    | "Fake Lions 6 – 3 Fake Bears"; the history reads "Marcador (local-visitante): 5-3 → 6-3" and "Motivo: La directiva corrigió el resultado publicado"    |
| "Ver jugadores"                                                                                  | The second home player is listed, the first one is not                                                                                                 |
| As a manager of either team, the same list                                                       | The new score and players; no "Corregir resultado" and no reason text anywhere                                                                         |
| As "Fake Scorer Uno", type the address `…/games/<id>/correction`                                 | "Sin acceso"; nothing is requested                                                                                                                     |
| As the board, "Terminar" the tournament; "Corregir resultado" again, change only the innings     | The action is still there; the correction is saved and the history item reads "6-3 → 6-3" (same score on both sides)                                   |
| As the board, a published game of another active tournament that you then cancel                 | No "Corregir resultado"; through the address, "Sí, corregir" shows "El torneo está terminado o cancelado…"                                             |
| As the board, a correction with a player the roster released before the game date (section 4.15) | "Uno de los jugadores marcados ya no puede jugar este partido…" and "Recargar"                                                                         |
| In MongoDB, `gameReports`, `games`, `appearances`                                                | Version 1 `superseded`; the last version `approved` with `correctionReason`; `games.result` with the new `version`; one appearance per new player      |
| In MongoDB, `auditLogs`                                                                          | `game.resultCorrected` with `changedFields` `result` and/or `participants`, without the reason text                                                    |
| DevTools, Network: `POST …/report/correction`                                                    | `200`, `Cache-Control: no-store`; `{report, game: {status: "published", revision}}`, without `approvedBy` or `submittedBy`                             |
| As the board, a submitted game whose approval is refused for a player (released since)           | Under the error: "Volver a aprobar no lo arregla: usa «Devolver al anotador»…"                                                                         |
| Phone view (360 px), keyboard only                                                               | Steppers and checkboxes 44 px; "Revisar corrección" full width; the dialog fits without horizontal scroll; focus visible                               |
| Switch to English                                                                                | "Correct result", "Reason for the correction", "Review correction", "Yes, correct", "You corrected the result: 5-3 → 6-3."                             |

## 5. Clean up

`docker compose down` stops MongoDB and keeps the data; `docker compose down -v` also deletes it
(the next run starts empty and needs the seed again).
