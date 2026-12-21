import { describe, expect, it } from '@jest/globals';
import { Test } from '@nestjs/testing';
import { AppConfigModule } from '../../../../src/core/config/config.module';
import { CryptoModule } from '../../../../src/core/crypto/crypto.module';
import { FieldEncryptionService } from '../../../../src/core/crypto/field-encryption.service';

describe('CryptoModule', () => {
  it('provides a FieldEncryptionService built from the validated configuration', async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppConfigModule, CryptoModule] }).compile();
    const service = moduleRef.get(FieldEncryptionService);

    const result = service.decrypt(service.encrypt('fake-value', 'aad'), 'aad');

    expect(result).toBe('fake-value');
  });
});
