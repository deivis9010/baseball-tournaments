# 0014 — Encrypt personal fields with AES-256-GCM and find them by HMAC fingerprint

- Status: accepted
- Date: 2026-12-19

## Context

Milestone B2 (players and rosters) stores the CURP of every player. The CURP is personal data that
identifies a person and reveals birth date, sex and state of birth, so it must not be readable by
whoever gets a copy of the database (an Atlas backup, a leaked connection string, a dump on a laptop).
At the same time the app needs two exact operations on it: "is this CURP already registered in this
league?" (a unique index) and "find the player with this CURP" (exact search). No range queries, no
partial matches.

- The database is MongoDB Atlas M0 (free): no Client-Side Field Level Encryption with automatic
  encryption, no Queryable Encryption, no KMS integration on this tier
  ([ADR 0011](0011-demo-deployment.md)).
- The API runs on Render's free plan. Its secrets live in environment variables set in the Render
  dashboard; there is no secret manager or HSM.
- The base is reusable and the repository is public: the mechanism must be generic (no baseball code)
  and every secret must come from the environment.
- Node's `node:crypto` provides AES-GCM and HMAC without new dependencies.

## Decision

- **Cipher: AES-256-GCM** (authenticated encryption) from `node:crypto`. A new random 12-byte IV for
  every encryption; an IV is never reused with the same key.
- **Associated data (AAD) is mandatory.** The caller binds the ciphertext to its record (for example
  the collection, the field and the document id). A ciphertext copied to another record or field fails
  authentication instead of decrypting there.
- **Versioned format:** `v1.<keyId>.<iv>.<ciphertext>.<tag>`, each binary part in base64url, joined by
  dots. The version allows a future format; the key id says which key decrypts it.
- **Keyring with one active key.** `FIELD_ENCRYPTION_KEYS` holds `id:base64` entries (ids of 1 to 16
  characters `[a-z0-9]`, unique; every key exactly 32 bytes). `FIELD_ENCRYPTION_ACTIVE_KEY_ID` names
  the key that encrypts new values; the other keys only decrypt. Rotation: add `k2`, make it active,
  keep `k1` until every value has been re-encrypted (a re-encryption command is future work).
- **Blind index for exact search and uniqueness.** A separate key, `FIELD_FINGERPRINT_KEY` (32 bytes,
  different from every encryption key), computes
  `HMAC-SHA256(key, u32be(byteLength(purpose)) ‖ purpose ‖ value)`, output in base64url. The 4-byte
  big-endian prefix holds the UTF-8 byte length of `purpose`, so the boundary between `purpose` and
  `value` is unambiguous whatever they contain (`('a', 'bc')` and `('ab', 'c')` differ). The `purpose`
  is not empty; it separates domains (the CURP fingerprint never equals the fingerprint of another
  field with the same value) and carries the tenant, for example `player.curp:<leagueId>`, so the same
  CURP in two leagues gives unrelated fingerprints. The caller normalizes the value first. The unique
  index and the search use the fingerprint, never the plain value.
- **Fail closed.** Empty plaintext and empty AAD are rejected (an absent value is stored as absent, not
  encrypted). Any decryption failure (malformed value, unknown key id, wrong AAD, tampered IV,
  ciphertext or tag) throws the same generic `INTERNAL_ERROR` without details or a chained cause.
  `needsReEncryption` also throws on a malformed value or an unknown key id instead of hiding corrupt
  data behind `false`.
- **Fingerprint key rotation recomputes every fingerprint.** There is no keyring for the fingerprint key:
  a new key changes every fingerprint, so rotating it needs a command that decrypts and recomputes them
  all. Deferred; no such command exists yet, so the key is not rotated casually.
- **Configuration is validated at startup** (`validateEnv`): the three variables are required in every
  environment; the API refuses to start on a malformed keyring, a duplicated id, the same key under
  two ids, a key that is not 32 bytes, an active id outside the keyring, a fingerprint key equal to an encryption key, or, in
  production, the `change-me` placeholders of `.env.example` (those keys decode to text starting with
  `change-me`). Errors name the variable and the constraint, never the value. The parsed keys are
  exposed by `AppConfigService.fieldEncryption` in private fields, out of JSON and `util.inspect`, and
  the variables and the CURP fields are redacted in the logs.
- **Accepted for the demo:** the keys live in the Render dashboard, readable by whoever controls the
  Render account. That is the same trust as `MONGODB_URI` and `JWT_ACCESS_SECRET`. A key manager is the
  upgrade path if the app leaves the free tiers.

## Alternatives considered

- **MongoDB Client-Side Field Level Encryption or Queryable Encryption:** automatic encryption needs
  Atlas dedicated tiers or Enterprise plus the `mongocryptd`/`crypt_shared` library and a KMS; explicit
  encryption would still need a key vault collection and a KMS-protected master key. Too heavy for the
  free deploy and it ties the base to one database.
- **A KMS (AWS KMS, Google Cloud KMS, Vault) with envelope encryption:** better key custody and audit,
  but it costs money or another service to run, and the master key access secret would still sit in
  the same Render environment.
- **Deterministic encryption (AES-SIV or a fixed IV) to search on the ciphertext:** equal values give
  equal ciphertexts, which leaks equality in every copy of the data and couples the search to the
  encryption key. A separate HMAC fingerprint leaks only what the unique index needs, and the
  encryption keeps random IVs.
- **Hash only (no encryption):** a CURP has little entropy (structure, dates, states), so a plain hash is
  reversible by brute force, and the value could never be shown again.
- **AES-CBC or CTR plus a separate MAC:** more pieces to get right; GCM gives authentication in one
  primitive with AAD support.

## Consequences

- Losing the keys loses every encrypted value for good. The owner keeps a backup of every key outside
  Render, in a password manager; the deploy guide explains it.
- Every environment needs the three variables, including tests and the admin commands (they validate
  the whole API environment). Test and `.env.example` values are fake.
- Searches on encrypted fields are exact only (by fingerprint); no partial or sorted queries on them.
- The encryption service lives in `core/crypto` (`FieldEncryptionService`, `CryptoModule`, not global:
  each module that handles encrypted fields imports it explicitly). The CURP fields come in the next
  tasks of B2; a re-encryption and a
  fingerprint recompute command are future work.
- Reading a CURP in clear is an explicit decrypt call, easy to audit and to keep out of responses.
