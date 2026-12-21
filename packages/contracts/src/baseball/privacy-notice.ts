/**
 * Version of the privacy notice a person accepts before giving a CURP. It is stored with the acceptance
 * (with its date) so the app knows which text each person agreed to. The text itself lives in the web
 * app's i18n files; change this value whenever that text changes in meaning, never reuse an old value.
 * A plain `v<n>` and not a date: the acceptance already records when it happened.
 */
export const CURP_NOTICE_VERSION = 'v1' as const;

export type CurpNoticeVersion = typeof CURP_NOTICE_VERSION;
