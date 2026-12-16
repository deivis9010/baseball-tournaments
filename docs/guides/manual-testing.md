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
| Pick `ORG`                                                                                      | League home with its name as heading and links to the five sections                                 |
| Look at the navigation (header from md up, bottom bar on a phone)                               | Liga, Torneos, Equipos, Mi cuenta; "Liga" marked as current                                         |
| Open "Equipos"                                                                                  | "Equipos" page saying it will be available soon, with "Volver a la liga"; "Equipos" marked          |
| Open `/admin/leagues/665f1c2a9b1e8a00ffffffff`                                                  | "No pudimos abrir la liga" and "No encontramos la organización…" (404), link to choose another      |
| Sign out, sign in as `board@example.com`, open "Administración"                                 | Straight to the home of `ORG` (only league), no picker                                              |
| Open `/admin/leagues/{ORG_B}`                                                                   | "No pudimos abrir la liga" and "No tienes permiso para hacer esto." (403 from the API)              |
| Open `/admin/leagues/not-an-id`                                                                 | Same page with the validation error (400 from the API); as the super admin it shows the 404 instead |
| Super admin: `POST /api/organizations/{ORG_B}/memberships` for the board account, sign in again | "Elige una liga" with both leagues                                                                  |
| Switch to English                                                                               | "Choose a league", "League", "Tournaments", "Teams", "This section will be available soon."         |

### 4.2 Categories (Task 13)

Signed in as `board@example.com`, open "Categorías" from the league home of `ORG`. The list shows 20
categories per page, with "Anterior" / "Siguiente" when there are more.

| Step                                                                                                                                      | Expected                                                                                                                |
| ----------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Look at the list (categories from section 3.1, if any)                                                                                    | Sorted by name; a deactivated one shows "Inactiva" next to its name                                                     |
| "Nueva categoría", leave "Nombre" empty, "Guardar"                                                                                        | "Escribe el nombre de la categoría." under the field, which gets the focus; nothing is sent                             |
| Name "Liga de prueba Aluminio", identifier "Aluminio 2027", "Guardar"                                                                     | Error under the identifier (lowercase, digits and hyphens); nothing is sent                                             |
| Identifier `aluminio-2027`, "Guardar"                                                                                                     | "Se creó la categoría «Liga de prueba Aluminio».", the new item is in the list                                          |
| "Nueva categoría" with the same name in capitals                                                                                          | "Ya existe una categoría con ese nombre. Elige otro." above the form; the form keeps the values                         |
| "Editar" on the new one, clear the identifier, write a description, "Guardar"                                                             | "Se guardó…"; the identifier is gone, the description shows                                                             |
| "Desactivar"                                                                                                                              | "Se desactivó…", the item shows "Inactiva" and offers "Reactivar"                                                       |
| "Mostrar": "Activas", then "Inactivas", then "Todas"                                                                                      | Only active / only inactive / every category                                                                            |
| "Reactivar"                                                                                                                               | "Se reactivó…", no "Inactiva" mark                                                                                      |
| "Eliminar", then "Cancelar"                                                                                                               | The confirmation closes, nothing changes                                                                                |
| "Eliminar", then "Sí, eliminar" on a category no tournament uses                                                                          | "Se eliminó…", it leaves the list                                                                                       |
| Create a tournament with an active category (still via Swagger until Task 14, see 3.3), then "Eliminar" → "Sí, eliminar" on that category | "La categoría se usa en un torneo y no se puede eliminar. Puedes desactivarla." and a "Desactivarla" button             |
| "Desactivarla"                                                                                                                            | "Se desactivó…", the category stays in the list marked "Inactiva"                                                       |
| Sign in as the `scorer` account and open "Categorías"                                                                                     | The list and the filter, the text "solo la directiva puede cambiarlas", no create, edit, (de)activate or delete buttons |
| Sign in as the super admin, pick `ORG`, open "Categorías"                                                                                 | Every action is there                                                                                                   |
| Phone view (DevTools), keyboard only                                                                                                      | Buttons full size (44 px), the focus moves to the form heading, to a field error and to the result message              |
| Switch to English                                                                                                                         | "Categories", "New category", "Show", "Inactive", "The category … was created."                                         |

## 5. Clean up

`docker compose down` stops MongoDB and keeps the data; `docker compose down -v` also deletes it
(the next run starts empty and needs the seed again).
