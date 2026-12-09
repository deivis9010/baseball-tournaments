// `@Type` reads design metadata; in the app Nest loads this polyfill, here nothing else does.
import 'reflect-metadata';
import { describe, expect, it } from '@jest/globals';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { PaginationQueryDto } from '../../../../src/common/dto/pagination-query.dto';

/** What the global ValidationPipe does with a query: transform, then validate. */
function parse(query: Record<string, unknown>): { dto: PaginationQueryDto; failed: string[] } {
  const dto = plainToInstance(PaginationQueryDto, query);
  const failed = validateSync(dto).flatMap((error) =>
    Object.keys(error.constraints ?? {}).map((constraint) => `${error.property}.${constraint}`),
  );
  return { dto, failed };
}

describe('PaginationQueryDto', () => {
  it('defaults to page 1 and limit 20 when the query has neither', () => {
    const { dto, failed } = parse({});

    expect(failed).toEqual([]);
    expect(dto).toMatchObject({ page: 1, limit: 20 });
  });

  it('converts numeric strings to numbers', () => {
    const { dto, failed } = parse({ page: '3', limit: '50' });

    expect(failed).toEqual([]);
    expect(dto).toMatchObject({ page: 3, limit: 50 });
  });

  it('accepts the bounds 1 and 100', () => {
    const { failed } = parse({ page: '1', limit: '100' });

    expect(failed).toEqual([]);
  });

  it('rejects page 0', () => {
    const { failed } = parse({ page: '0' });

    expect(failed).toEqual(['page.min']);
  });

  it('rejects limit 0', () => {
    const { failed } = parse({ limit: '0' });

    expect(failed).toEqual(['limit.min']);
  });

  it('rejects a limit of 101', () => {
    const { failed } = parse({ limit: '101' });

    expect(failed).toEqual(['limit.max']);
  });

  it('accepts page 1000, the maximum', () => {
    const { failed } = parse({ page: '1000' });

    expect(failed).toEqual([]);
  });

  it('rejects page 1001', () => {
    const { failed } = parse({ page: '1001' });

    expect(failed).toEqual(['page.max']);
  });

  it('rejects a non-integer page', () => {
    const { failed } = parse({ page: '1.5' });

    expect(failed).toEqual(['page.isInt']);
  });

  it('rejects a non-numeric limit', () => {
    const { failed } = parse({ limit: 'fake' });

    expect(failed).toContain('limit.isInt');
  });

  it('rejects a repeated key', () => {
    const { failed } = parse({ page: ['1', '2'] });

    expect(failed).toContain('page.isInt');
  });
});
