import { BASEBALL_ERROR_CODES } from '@baseball-tournaments/contracts/baseball';
import { describe, expect, it } from 'vitest';

import { BASEBALL_ERROR_TEXTS, baseballErrorText } from '../../src/app/error-texts';
import { messages } from '../../src/i18n/messages';

const codes = Object.values(BASEBALL_ERROR_CODES);

describe('baseball error texts', () => {
  it('has a text key for every baseball error code and nothing else', () => {
    const mappedCodes = Object.keys(BASEBALL_ERROR_TEXTS).sort();

    const expectedCodes = [...codes].sort();

    expect(mappedCodes).toEqual(expectedCodes);
  });

  it.each(codes)('resolves %s to a text in Spanish and English', (code) => {
    const text = baseballErrorText(code);

    const key = typeof text === 'string' ? text : text?.key;
    expect(key).toBe(`baseballErrors.${code}`);
    expect(messages.es.baseballErrors[code]).toEqual(expect.any(String));
    expect(messages.en.baseballErrors[code]).toEqual(expect.any(String));
  });

  it('passes the umpire limit of the contracts to the text of GAME_UMPIRES_INVALID', () => {
    expect(baseballErrorText('GAME_UMPIRES_INVALID')).toEqual({
      key: 'baseballErrors.GAME_UMPIRES_INVALID',
      params: { max: 4 },
    });
  });

  it.each(['FORBIDDEN', 'ROSTER_DEADLINE_PASSED', '', 'toString'])('does not resolve %j', (code) => {
    const key = baseballErrorText(code);

    expect(key).toBeUndefined();
  });
});
