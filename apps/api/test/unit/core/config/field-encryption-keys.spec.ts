import { describe, expect, it } from '@jest/globals';
import {
  buildFieldEncryptionKeys,
  FieldEncryptionKeys,
  isPlaceholderFieldKey,
} from '../../../../src/core/config/field-encryption-keys';
import { PLACEHOLDER_SECRET_PREFIX } from '../../../../src/core/config/validate-env';
import { FAKE_FIELD_KEY_1, FAKE_FINGERPRINT_KEY, fakeFieldKey } from '../../../builders/raw-env.builder';

describe('field encryption keys', () => {
  it('treats a key that decodes to the placeholder prefix of the other secrets as a placeholder', () => {
    const key = Buffer.from(fakeFieldKey(`${PLACEHOLDER_SECRET_PREFIX}-xxxxxxxxxxxxxxxxxxxxxx`), 'base64');

    const result = isPlaceholderFieldKey(key);

    expect(result).toBe(true);
  });

  it('does not treat a regular key as a placeholder', () => {
    const key = Buffer.from(FAKE_FIELD_KEY_1, 'base64');

    const result = isPlaceholderFieldKey(key);

    expect(result).toBe(false);
  });

  it('refuses to build the keys from values that did not pass validateEnv, without showing them', () => {
    const act = (): unknown =>
      buildFieldEncryptionKeys({
        FIELD_ENCRYPTION_KEYS: 'k1:fake-not-a-key',
        FIELD_ENCRYPTION_ACTIVE_KEY_ID: 'k1',
        FIELD_FINGERPRINT_KEY: FAKE_FINGERPRINT_KEY,
      });

    expect(act).toThrow(/run validateEnv first/);
    expect(act).not.toThrow(/fake-not-a-key/);
  });

  it('refuses an active key id that is not in the keyring', () => {
    const keys = new Map([['k1', Buffer.from(FAKE_FIELD_KEY_1, 'base64')]]);

    const act = (): unknown => new FieldEncryptionKeys('k2', keys, Buffer.from(FAKE_FINGERPRINT_KEY, 'base64'));

    expect(act).toThrow(/FIELD_ENCRYPTION_ACTIVE_KEY_ID \(notInKeyring\)/);
  });

  it('keeps its own copy of the keyring', () => {
    const keys = new Map([['k1', Buffer.from(FAKE_FIELD_KEY_1, 'base64')]]);
    const fieldKeys = new FieldEncryptionKeys('k1', keys, Buffer.from(FAKE_FINGERPRINT_KEY, 'base64'));

    keys.set('k2', Buffer.alloc(32));

    expect(fieldKeys.keyIds).toEqual(['k1']);
  });
});
