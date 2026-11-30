import { describe, expect, it } from '@jest/globals';
import { Test } from '@nestjs/testing';
import { AppConfigService } from '../../../../src/core/config/app-config.service';
import { AppConfigModule } from '../../../../src/core/config/config.module';

describe('AppConfigModule', () => {
  it('provides the validated configuration with CORS_ORIGINS as a list', async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppConfigModule] }).compile();

    const config = moduleRef.get(AppConfigService);

    expect(Array.isArray(config.corsOrigins)).toBe(true);
    expect(config.corsOrigins.every((origin) => typeof origin === 'string')).toBe(true);
    expect(typeof config.port).toBe('number');
    expect(typeof config.trustProxy).toBe('boolean');
  });
});
