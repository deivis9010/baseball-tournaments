import { Module } from '@nestjs/common';
import { FieldEncryptionService } from './field-encryption.service';

/**
 * Field encryption and blind index (ADR 0014). Not global: a module that stores encrypted fields
 * imports it, so every reader of personal data is explicit and easy to audit. Needs
 * `AppConfigService`, which is global.
 */
@Module({
  providers: [FieldEncryptionService],
  exports: [FieldEncryptionService],
})
export class CryptoModule {}
