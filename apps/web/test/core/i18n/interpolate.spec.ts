import { describe, expect, it } from 'vitest';

import { interpolate } from '../../../src/core/i18n/interpolate';

describe('interpolate', () => {
  it('replaces each placeholder with its param', () => {
    const template = '{team} won {runs} runs';

    const result = interpolate(template, { team: 'Tigres', runs: 7 });

    expect(result).toBe('Tigres won 7 runs');
  });

  it('leaves placeholders without a param unchanged', () => {
    const template = '{team} won {runs} runs';

    const result = interpolate(template, { team: 'Tigres' });

    expect(result).toBe('Tigres won {runs} runs');
  });

  it('inserts params as plain text', () => {
    const template = 'Hello {name}';

    const result = interpolate(template, { name: '<b>{x}</b>' });

    expect(result).toBe('Hello <b>{x}</b>');
  });

  it('returns the template when there are no params', () => {
    const template = 'Hello {name}';

    const result = interpolate(template);

    expect(result).toBe('Hello {name}');
  });

  it('inserts replacement patterns like $& literally', () => {
    const template = 'Team: {team}';

    const result = interpolate(template, { team: "$& $1 $$ $` $'" });

    expect(result).toBe("Team: $& $1 $$ $` $'");
  });

  it('renders the number zero', () => {
    const template = '{runs} runs';

    const result = interpolate(template, { runs: 0 });

    expect(result).toBe('0 runs');
  });

  it('replaces a placeholder repeated in the template', () => {
    const template = '{team} vs {team}';

    const result = interpolate(template, { team: 'Leones' });

    expect(result).toBe('Leones vs Leones');
  });
});
