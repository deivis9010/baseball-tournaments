import type { NavItem } from '../core/layout/nav-item';
import { leaguePath } from '../features/leagues/league-paths';

// Decorative icons for the bottom bar: the link text names the section, so they are hidden from
// screen readers. Stroke icons in `currentColor` follow the link color (also the active one).

function HomeIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M3 10.5 12 3l9 7.5" />
      <path d="M5 9.5V21h14V9.5" />
      <path d="M10 21v-6h4v6" />
    </svg>
  );
}

function AdminIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <rect x="5" y="4" width="14" height="17" rx="2" />
      <path d="M9 3h6v3H9z" />
      <path d="M9 11h6M9 15h6" />
    </svg>
  );
}

function AccountIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21c0-4 3.6-7 8-7s8 3 8 7" />
    </svg>
  );
}

function TrophyIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M8 4h8v5a4 4 0 0 1-8 0z" />
      <path d="M8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4" />
      <path d="M12 13v4M8 21h8M9 17h6" />
    </svg>
  );
}

function TeamIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="9" cy="8" r="3" />
      <circle cx="17" cy="9" r="2.5" />
      <path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6" />
      <path d="M15 14.5c.6-.3 1.3-.5 2-.5 2.8 0 4 2 4 5" />
    </svg>
  );
}

/** Sections of the public site. Only what exists in H3; domain sections are added by `features/`. */
export const publicNavItems: readonly NavItem[] = [
  { to: '/', labelKey: 'nav.home', icon: <HomeIcon />, end: true },
  { to: '/admin', labelKey: 'nav.admin', icon: <AdminIcon /> },
];

/** Sections of the administration area, the signed-in account and the way back to the public site. */
export const adminNavItems: readonly NavItem[] = [
  { to: '/admin', labelKey: 'nav.admin', icon: <AdminIcon />, end: true },
  { to: '/account', labelKey: 'nav.account', icon: <AccountIcon /> },
  { to: '/', labelKey: 'nav.publicSite', icon: <HomeIcon />, end: true },
];

/**
 * Sections of the administration area inside a league (`/admin/leagues/:leagueId/...`): the league
 * home, its most used sections and the signed-in account. The brand goes back to the league picker.
 * Four entries at most, so the bottom bar stays readable on a phone.
 */
export function leagueNavItems(leagueId: string): readonly NavItem[] {
  return [
    { to: leaguePath(leagueId), labelKey: 'nav.league', icon: <AdminIcon />, end: true },
    { to: leaguePath(leagueId, 'tournaments'), labelKey: 'leagues.sections.tournaments', icon: <TrophyIcon /> },
    { to: leaguePath(leagueId, 'teams'), labelKey: 'leagues.sections.teams', icon: <TeamIcon /> },
    { to: '/account', labelKey: 'nav.account', icon: <AccountIcon /> },
  ];
}
