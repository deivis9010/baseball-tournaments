/*
 * Plain types shared by the layers of the player identity. `IdentityData` and `IdentityRecord` carry the
 * encrypted CURP, so they stay between the repository and the service; only `PlayerIdentityView` goes on
 * to the controller.
 */

/** Who an identity belongs to. */
export interface IdentityOwner {
  readonly leagueId: string;
  readonly playerId: string;
}

/** What the repository writes when a CURP is saved or replaced. */
export interface IdentityData {
  /** `FieldEncryptionService.encrypt` output, bound to the owner by its AAD. */
  readonly curpEncrypted: string;
  /** Fingerprint of the normalized CURP, scoped to the league. */
  readonly curpHash: string;
  readonly noticeVersion: string;
  readonly noticeAcceptedAt: Date;
}

/** An identity as the repository returns it. Without `curpHash`: only the unique index uses it. */
export type IdentityRecord = Omit<IdentityData, 'curpHash'>;

/** A CURP and the acceptance of the privacy notice that came with it: as typed, not checked yet. */
export interface CurpAcceptance {
  readonly curp: string;
  readonly noticeVersion: string;
  readonly noticeAccepted: boolean;
}

/** A request to save a CURP: as typed, not checked yet. */
export interface SetIdentityInput extends CurpAcceptance {
  /** Replaces the CURP the player already has. */
  readonly replace: boolean;
}

/** What leaves the service: the CURP masked, or nothing when the player has none. */
export interface PlayerIdentityView {
  readonly curpMasked: string;
  readonly noticeVersion: string;
  readonly noticeAcceptedAt: Date;
}
