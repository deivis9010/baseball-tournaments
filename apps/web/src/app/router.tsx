import { createBrowserRouter, Outlet } from 'react-router';
import type { RouteObject } from 'react-router';

import { ChangePasswordPage } from '../core/auth/pages/ChangePasswordPage';
import { MyAccountPage } from '../core/auth/pages/MyAccountPage';
import { ResetPasswordPage } from '../core/auth/pages/ResetPasswordPage';
import { SignInPage } from '../core/auth/pages/SignInPage';
import { AdminLayout } from '../core/layout/AdminLayout';
import { MAIN_CONTENT_ID } from '../core/layout/main-content-id';
import { PublicLayout } from '../core/layout/PublicLayout';
import { OrganizationsCard } from '../core/organizations/components/OrganizationsCard';
import { OrganizationsPage } from '../core/organizations/pages/OrganizationsPage';
import { ForbiddenPage } from '../core/pages/ForbiddenPage';
import { NotFoundPage } from '../core/pages/NotFoundPage';
import { FocusOnNavigate } from '../core/routing/FocusOnNavigate';
import { RequireSession } from '../core/session/RequireSession';
import { AccountsCard } from '../core/users/components/AccountsCard';
import { AccountsPage } from '../core/users/pages/AccountsPage';
import { CategoriesPage } from '../features/categories/pages/CategoriesPage';
import { CAPTURE_SEGMENT, GAME_ID_PARAM } from '../features/game-capture/game-capture-paths';
import { GameCapturePage } from '../features/game-capture/pages/GameCapturePage';
import { CORRECTION_SEGMENT, REVIEW_SEGMENT } from '../features/game-review/game-review-paths';
import { GameCorrectionPage } from '../features/game-review/pages/GameCorrectionPage';
import { GameReviewPage } from '../features/game-review/pages/GameReviewPage';
import { TournamentGamesPage } from '../features/games/pages/TournamentGamesPage';
import { ROLES_SEGMENT } from '../features/league-roles/league-roles-paths';
import { LeagueRolesPage } from '../features/league-roles/pages/LeagueRolesPage';
import { LEAGUE_ROUTE, leaguePath } from '../features/leagues/league-paths';
import { LeagueHomePage } from '../features/leagues/pages/LeagueHomePage';
import { LeaguePickerPage } from '../features/leagues/pages/LeaguePickerPage';
import { LeagueRoute } from '../features/leagues/pages/LeagueRoute';
import { RequireLeagueManager } from '../features/leagues/pages/RequireLeagueManager';
import { RequireSuperAdmin } from '../features/leagues/pages/RequireSuperAdmin';
import { useLeagueId } from '../features/leagues/use-league-id';
import { MY_GAMES_SEGMENT } from '../features/my-games/my-games-paths';
import { MyGamesPage } from '../features/my-games/pages/MyGamesPage';
import { RequireLeagueScorer } from '../features/my-games/pages/RequireLeagueScorer';
import { CurpSearchPage } from '../features/players/pages/CurpSearchPage';
import { PlayerPage } from '../features/players/pages/PlayerPage';
import { PlayersPage } from '../features/players/pages/PlayersPage';
import { CURP_SEARCH_SEGMENT, PLAYER_ID_PARAM } from '../features/players/player-labels';
import { RosterPage } from '../features/rosters/pages/RosterPage';
import { ROSTER_SEGMENT, TEAM_ENTRY_ID_PARAM } from '../features/rosters/roster-paths';
import { SeasonsPage } from '../features/seasons/pages/SeasonsPage';
import { TournamentTeamsPage } from '../features/team-entries/pages/TournamentTeamsPage';
import { TeamManagersPage } from '../features/team-managers/pages/TeamManagersPage';
import { MANAGERS_SEGMENT, TEAM_ID_PARAM } from '../features/team-managers/team-managers-paths';
import { TeamsPage } from '../features/teams/pages/TeamsPage';
import { TournamentSettingsPage } from '../features/tournaments/pages/TournamentSettingsPage';
import { TournamentsPage } from '../features/tournaments/pages/TournamentsPage';
import { TOURNAMENT_ID_PARAM } from '../features/tournaments/tournament-labels';
import { UmpiresPage } from '../features/umpires/pages/UmpiresPage';
import { VenuesPage } from '../features/venues/pages/VenuesPage';
import { canUseAdministration, isSuperAdmin } from './access';
import { AppErrorBoundary } from './AppErrorBoundary';
import { adminNavItems, leagueNavItems, publicNavItems } from './nav-items';
import { HomePage } from './pages/HomePage';
import { leagueRoleLabel } from './role-labels';
import { apiClient } from './session';

/** Paths the session flow moves between. */
export const APP_PATHS = {
  SIGN_IN: '/sign-in',
  ADMIN_HOME: '/admin',
  /** Super admin only: every account of the platform. */
  ACCOUNTS: '/admin/accounts',
  /** Super admin only: every league (organization) of the platform. Each league lives under it, by id. */
  LEAGUES: '/admin/leagues',
  ACCOUNT: '/account',
  PASSWORD_CHANGE: '/account/password',
  /** Public: the setup links built for the accounts point here (`/reset-password#token=...`). */
  RESET_PASSWORD: '/reset-password',
} as const;

/** Root of every route: things that apply to all pages, around the matched layout. */
function RootRoute() {
  return (
    <>
      <FocusOnNavigate targetId={MAIN_CONTENT_ID} />
      <Outlet />
    </>
  );
}

/** The administration layout inside a league: the same layout, with the league's navigation. */
function LeagueAdminLayout() {
  const leagueId = useLeagueId();
  return <AdminLayout brandKey="app.name" homePath={APP_PATHS.ADMIN_HOME} items={leagueNavItems(leagueId)} />;
}

/** Guard of every administration page, the admin 404 included: a session that may use the area. */
const adminSessionGuard = (
  <RequireSession
    signInPath={APP_PATHS.SIGN_IN}
    passwordChangePath={APP_PATHS.PASSWORD_CHANGE}
    allow={canUseAdministration}
    forbidden={<ForbiddenPage appNameKey="app.name" />}
  />
);

const adminNotFound = (
  <NotFoundPage appNameKey="app.name" homePath={APP_PATHS.ADMIN_HOME} homeLabelKey="admin.notFound.home" />
);

/** Platform administration links of the league picker, shown only to a super admin. */
const superAdminLinks = (
  <>
    <AccountsCard to={APP_PATHS.ACCOUNTS} />
    <OrganizationsCard to={APP_PATHS.LEAGUES} />
  </>
);

/**
 * Route tree of the app. Exported so tests build a memory router from the same routes.
 *
 * Error boundaries come in two levels: one pathless route inside each layout catches a failing
 * page and keeps the header and navigation; the root one catches a failing layout and replaces the
 * whole page. The administration routes sit inside `RequireSession`, under the page error boundary.
 */
export const routes: RouteObject[] = [
  {
    element: <RootRoute />,
    errorElement: <AppErrorBoundary standalone />,
    children: [
      {
        path: '/',
        element: <PublicLayout brandKey="app.name" items={publicNavItems} />,
        children: [
          {
            errorElement: <AppErrorBoundary />,
            children: [
              { index: true, element: <HomePage /> },
              {
                path: APP_PATHS.SIGN_IN,
                element: <SignInPage appNameKey="app.name" defaultRedirect={APP_PATHS.ADMIN_HOME} />,
              },
              {
                // Public: whoever opens a setup link has no session yet (or has another one).
                path: APP_PATHS.RESET_PASSWORD,
                element: <ResetPasswordPage appNameKey="app.name" signInPath={APP_PATHS.SIGN_IN} />,
              },
              {
                // Any signed-in account, also without memberships; a pending password change goes first.
                path: APP_PATHS.ACCOUNT,
                element: (
                  <RequireSession
                    signInPath={APP_PATHS.SIGN_IN}
                    passwordChangePath={APP_PATHS.PASSWORD_CHANGE}
                    forbidden={<ForbiddenPage appNameKey="app.name" />}
                  >
                    <MyAccountPage
                      appNameKey="app.name"
                      changePasswordPath={APP_PATHS.PASSWORD_CHANGE}
                      roleLabel={leagueRoleLabel}
                    />
                  </RequireSession>
                ),
              },
              {
                // No `passwordChangePath` here: the page is the target of that redirect.
                path: APP_PATHS.PASSWORD_CHANGE,
                element: (
                  <RequireSession signInPath={APP_PATHS.SIGN_IN} forbidden={<ForbiddenPage appNameKey="app.name" />}>
                    <ChangePasswordPage appNameKey="app.name" donePath={APP_PATHS.ACCOUNT} />
                  </RequireSession>
                ),
              },
              { path: '*', element: <NotFoundPage appNameKey="app.name" /> },
            ],
          },
        ],
      },
      {
        path: APP_PATHS.ADMIN_HOME,
        element: <AdminLayout brandKey="app.name" homePath={APP_PATHS.ADMIN_HOME} items={adminNavItems} />,
        children: [
          {
            errorElement: <AppErrorBoundary />,
            children: [
              {
                element: adminSessionGuard,
                children: [
                  // One league goes straight to it; several, or a super admin, pick one.
                  {
                    index: true,
                    element: <LeaguePickerPage superAdminLinks={superAdminLinks} />,
                  },
                  {
                    // Platform administration: a super admin only; anyone else in the area sees the 403.
                    element: (
                      <RequireSession
                        signInPath={APP_PATHS.SIGN_IN}
                        allow={isSuperAdmin}
                        forbidden={<ForbiddenPage appNameKey="app.name" />}
                      />
                    ),
                    children: [
                      {
                        path: 'accounts',
                        element: (
                          <AccountsPage
                            appNameKey="app.name"
                            client={apiClient}
                            resetPasswordPath={APP_PATHS.RESET_PASSWORD}
                          />
                        ),
                      },
                      {
                        path: 'leagues',
                        element: <OrganizationsPage appNameKey="app.name" client={apiClient} homePathOf={leaguePath} />,
                      },
                    ],
                  },
                  { path: '*', element: adminNotFound },
                ],
              },
            ],
          },
        ],
      },
      {
        // Inside a league: its own navigation; `LeagueRoute` checks the league before any screen.
        path: LEAGUE_ROUTE,
        element: <LeagueAdminLayout />,
        children: [
          {
            errorElement: <AppErrorBoundary />,
            children: [
              {
                element: adminSessionGuard,
                children: [
                  {
                    element: <LeagueRoute />,
                    children: [
                      { index: true, element: <LeagueHomePage /> },
                      { path: 'categories', element: <CategoriesPage /> },
                      { path: 'seasons', element: <SeasonsPage /> },
                      { path: 'tournaments', element: <TournamentsPage /> },
                      { path: `tournaments/:${TOURNAMENT_ID_PARAM}/settings`, element: <TournamentSettingsPage /> },
                      { path: `tournaments/:${TOURNAMENT_ID_PARAM}/teams`, element: <TournamentTeamsPage /> },
                      { path: `tournaments/:${TOURNAMENT_ID_PARAM}/games`, element: <TournamentGamesPage /> },
                      {
                        // Board, scorers and the team's managers; the API answers 403 to anyone else.
                        path: `tournaments/:${TOURNAMENT_ID_PARAM}/teams/:${TEAM_ENTRY_ID_PARAM}/${ROSTER_SEGMENT}`,
                        element: <RosterPage />,
                      },
                      { path: 'venues', element: <VenuesPage /> },
                      { path: 'umpires', element: <UmpiresPage /> },
                      { path: 'teams', element: <TeamsPage /> },
                      { path: 'players', element: <PlayersPage /> },
                      { path: `players/:${PLAYER_ID_PARAM}`, element: <PlayerPage /> },
                      {
                        // Board only. A static segment, so it ranks above `players/:playerId`.
                        element: <RequireLeagueManager />,
                        children: [
                          { path: `players/${CURP_SEARCH_SEGMENT}`, element: <CurpSearchPage /> },
                          { path: `teams/:${TEAM_ID_PARAM}/${MANAGERS_SEGMENT}`, element: <TeamManagersPage /> },
                          {
                            // The review of a submitted result; the API checks the board again.
                            path: `tournaments/:${TOURNAMENT_ID_PARAM}/games/:${GAME_ID_PARAM}/${REVIEW_SEGMENT}`,
                            element: <GameReviewPage />,
                          },
                          {
                            // The correction of a published result; the API checks the board again.
                            path: `tournaments/:${TOURNAMENT_ID_PARAM}/games/:${GAME_ID_PARAM}/${CORRECTION_SEGMENT}`,
                            element: <GameCorrectionPage />,
                          },
                        ],
                      },
                      {
                        // A scorer of the league only: their own games and their capture; anyone else sees the
                        // 403. The API also checks that the scorer is the game's.
                        element: <RequireLeagueScorer />,
                        children: [
                          { path: MY_GAMES_SEGMENT, element: <MyGamesPage /> },
                          {
                            path: `tournaments/:${TOURNAMENT_ID_PARAM}/games/:${GAME_ID_PARAM}/${CAPTURE_SEGMENT}`,
                            element: <GameCapturePage />,
                          },
                        ],
                      },
                      {
                        // Super admin only (the list carries account emails); the board sees the 403.
                        element: <RequireSuperAdmin />,
                        children: [{ path: ROLES_SEGMENT, element: <LeagueRolesPage /> }],
                      },
                      { path: '*', element: adminNotFound },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  },
];

/**
 * The browser router, created once at module level. Creating it inside a component (even in
 * `useState`) would build a second router under StrictMode's double render.
 */
export const router = createBrowserRouter(routes);
