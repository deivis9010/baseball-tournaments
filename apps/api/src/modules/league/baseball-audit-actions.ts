import { defineAuditActions } from '../../core/audit-log/audit-actions';

/**
 * Actions the baseball domain records in the audit log, `<area>.<event>` like the core ones. Checked
 * at module load: a malformed name or a core namespace (`auth`, `user`...) stops the app.
 */
export const BASEBALL_AUDIT_ACTIONS = defineAuditActions({
  CATEGORY_CREATED: 'category.created',
  CATEGORY_UPDATED: 'category.updated',
  CATEGORY_ACTIVATED: 'category.activated',
  CATEGORY_DEACTIVATED: 'category.deactivated',
  CATEGORY_DELETED: 'category.deleted',
  SEASON_CREATED: 'season.created',
  SEASON_UPDATED: 'season.updated',
  SEASON_STATUS_CHANGED: 'season.statusChanged',
  SEASON_DELETED: 'season.deleted',
  TOURNAMENT_CREATED: 'tournament.created',
  TOURNAMENT_UPDATED: 'tournament.updated',
  TOURNAMENT_STATUS_CHANGED: 'tournament.statusChanged',
  TOURNAMENT_SETTINGS_CHANGED: 'tournament.settingsChanged',
  TOURNAMENT_DELETED: 'tournament.deleted',
  VENUE_CREATED: 'venue.created',
  VENUE_UPDATED: 'venue.updated',
  VENUE_ACTIVATED: 'venue.activated',
  VENUE_DEACTIVATED: 'venue.deactivated',
  TEAM_CREATED: 'team.created',
  TEAM_UPDATED: 'team.updated',
  TEAM_ACTIVATED: 'team.activated',
  TEAM_DEACTIVATED: 'team.deactivated',
  TEAM_ENTRY_CREATED: 'teamEntry.created',
  PLAYER_CREATED: 'player.created',
  PLAYER_UPDATED: 'player.updated',
  PLAYER_SEARCHED_BY_CURP: 'player.searchedByCurp',
  PLAYER_IDENTITY_SET: 'playerIdentity.set',
  PLAYER_IDENTITY_REPLACED: 'playerIdentity.replaced',
  PLAYER_IDENTITY_REVEALED: 'playerIdentity.revealed',
  PLAYER_IDENTITY_SET_REJECTED: 'playerIdentity.setRejected',
  ROSTER_ENTRY_PROPOSED: 'rosterEntry.proposed',
  ROSTER_ENTRY_PROPOSAL_REJECTED: 'rosterEntry.proposalRejected',
  ROSTER_ENTRY_APPROVED: 'rosterEntry.approved',
  ROSTER_ENTRY_REJECTED: 'rosterEntry.rejected',
  ROSTER_ENTRY_RELEASED: 'rosterEntry.released',
});
