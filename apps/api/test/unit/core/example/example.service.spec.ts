import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Test } from '@nestjs/testing';
import { DuplicateKeyError } from '../../../../src/common/database/duplicate-key-error';
import type { Page, PageRequest } from '../../../../src/common/database/page';
import { AppError } from '../../../../src/common/errors/app-error';
import { toExampleResponse } from '../../../../src/core/example/dto/example-response.dto';
import { ExampleRepository } from '../../../../src/core/example/example.repository';
import type { CreateExampleData, ExampleRecord, UpdateExampleInput } from '../../../../src/core/example/example.types';
import { ExampleService } from '../../../../src/core/example/example.service';
import { buildExampleInput } from '../../../builders/example.builder';

const FAKE_ID = '665f1c2e8a1b2c3d4e5f6a7b';
const MISSING_ID = '665f1c2e8a1b2c3d4e5f0000';
const ORGANIZATION_ID = '665f1c2e8a1b2c3d4e5f6a70';
const CREATED_AT = new Date('2026-01-15T10:00:00.000Z');
const UPDATED_AT = new Date('2026-01-16T11:30:00.000Z');

function buildRecord(overrides: Partial<ExampleRecord> = {}): ExampleRecord {
  return {
    id: FAKE_ID,
    organizationId: ORGANIZATION_ID,
    ...buildExampleInput(),
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
    ...overrides,
  };
}

type RepositoryPort = Pick<ExampleRepository, 'create' | 'findById' | 'findPage' | 'update' | 'delete'>;

/** A repository without a database: every method resolves to what the test sets. */
function fakeRepository(): jest.Mocked<RepositoryPort> {
  return {
    create: jest.fn((data: CreateExampleData) => Promise.resolve(buildRecord(data))),
    findById: jest.fn((_organizationId: string, _id: string) => Promise.resolve<ExampleRecord | null>(null)),
    findPage: jest.fn((_organizationId: string, _request: PageRequest) =>
      Promise.resolve<Page<ExampleRecord>>({ items: [], total: 0 }),
    ),
    update: jest.fn((_organizationId: string, _id: string, _patch: UpdateExampleInput) =>
      Promise.resolve<ExampleRecord | null>(null),
    ),
    delete: jest.fn((_organizationId: string, _id: string) => Promise.resolve(false)),
  };
}

/** The error `operation` rejected with, so its fields can be asserted. */
async function errorOf(operation: Promise<unknown>): Promise<unknown> {
  return operation.then(
    () => {
      throw new Error('expected the operation to fail');
    },
    (error: unknown) => error,
  );
}

describe('ExampleService', () => {
  let repository: jest.Mocked<RepositoryPort>;
  let service: ExampleService;

  beforeEach(async () => {
    repository = fakeRepository();
    const moduleRef = await Test.createTestingModule({
      providers: [ExampleService, { provide: ExampleRepository, useValue: repository }],
    }).compile();
    service = moduleRef.get(ExampleService);
  });

  it('creates an example in the organization and returns its response', async () => {
    const input = buildExampleInput();

    const result = await service.create(ORGANIZATION_ID, input);

    expect(repository.create).toHaveBeenCalledWith({ ...input, organizationId: ORGANIZATION_ID });
    expect(result).toEqual({
      id: FAKE_ID,
      organizationId: ORGANIZATION_ID,
      name: input.name,
      description: input.description,
      createdAt: CREATED_AT.toISOString(),
      updatedAt: UPDATED_AT.toISOString(),
    });
  });

  it('answers 409 EXAMPLE_NAME_TAKEN when create breaks the unique name', async () => {
    repository.create.mockRejectedValue(new DuplicateKeyError(['name']));

    const error = await errorOf(service.create(ORGANIZATION_ID, buildExampleInput()));

    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ code: 'EXAMPLE_NAME_TAKEN', status: 409 });
    expect(error).not.toHaveProperty('cause');
  });

  it('lets any other create error propagate unchanged', async () => {
    const original = new Error('fake failure');
    repository.create.mockRejectedValue(original);

    const error = await errorOf(service.create(ORGANIZATION_ID, buildExampleInput()));

    expect(error).toBe(original);
  });

  it('returns the example found by id', async () => {
    const record = buildRecord();
    repository.findById.mockResolvedValue(record);

    const result = await service.findById(ORGANIZATION_ID, FAKE_ID);

    expect(repository.findById).toHaveBeenCalledWith(ORGANIZATION_ID, FAKE_ID);
    expect(result).toEqual(toExampleResponse(record));
  });

  it('answers 404 EXAMPLE_NOT_FOUND when findById finds nothing', async () => {
    const error = await errorOf(service.findById(ORGANIZATION_ID, MISSING_ID));

    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ code: 'EXAMPLE_NOT_FOUND', status: 404 });
  });

  it('returns a page with items, total, page and limit', async () => {
    const records = [buildRecord(), buildRecord({ id: MISSING_ID })];
    repository.findPage.mockResolvedValue({ items: records, total: 7 });

    const result = await service.findPage(ORGANIZATION_ID, { page: 2, limit: 2 });

    expect(repository.findPage).toHaveBeenCalledWith(ORGANIZATION_ID, { page: 2, limit: 2 });
    expect(result).toEqual({ items: records.map(toExampleResponse), total: 7, page: 2, limit: 2 });
  });

  it('updates an example and returns its response', async () => {
    const record = buildRecord({ name: 'Renamed example' });
    repository.update.mockResolvedValue(record);

    const result = await service.update(ORGANIZATION_ID, FAKE_ID, { name: 'Renamed example' });

    expect(repository.update).toHaveBeenCalledWith(ORGANIZATION_ID, FAKE_ID, { name: 'Renamed example' });
    expect(result).toEqual(toExampleResponse(record));
  });

  it('answers 404 EXAMPLE_NOT_FOUND when update finds nothing', async () => {
    const error = await errorOf(service.update(ORGANIZATION_ID, MISSING_ID, { name: 'Fake name' }));

    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ code: 'EXAMPLE_NOT_FOUND', status: 404 });
  });

  it('answers 409 EXAMPLE_NAME_TAKEN when update breaks the unique name', async () => {
    repository.update.mockRejectedValue(new DuplicateKeyError(['name']));

    const error = await errorOf(service.update(ORGANIZATION_ID, FAKE_ID, { name: 'Taken name' }));

    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ code: 'EXAMPLE_NAME_TAKEN', status: 409 });
    expect(error).not.toHaveProperty('cause');
  });

  it('lets any other update error propagate unchanged', async () => {
    const original = new Error('fake failure');
    repository.update.mockRejectedValue(original);

    const error = await errorOf(service.update(ORGANIZATION_ID, FAKE_ID, { name: 'Fake name' }));

    expect(error).toBe(original);
  });

  it('deletes an existing example', async () => {
    repository.delete.mockResolvedValue(true);

    await service.delete(ORGANIZATION_ID, FAKE_ID);

    expect(repository.delete).toHaveBeenCalledWith(ORGANIZATION_ID, FAKE_ID);
  });

  it('answers 404 EXAMPLE_NOT_FOUND when delete finds nothing', async () => {
    const error = await errorOf(service.delete(ORGANIZATION_ID, MISSING_ID));

    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ code: 'EXAMPLE_NOT_FOUND', status: 404 });
  });
});

describe('toExampleResponse', () => {
  it('returns exactly the public fields with ISO dates', () => {
    const record = { ...buildRecord(), _id: 'fake-internal-id', __v: 0 };

    const response = toExampleResponse(record);

    expect(Object.keys(response).sort()).toEqual([
      'createdAt',
      'description',
      'id',
      'name',
      'organizationId',
      'updatedAt',
    ]);
    expect(response).toMatchObject({ createdAt: '2026-01-15T10:00:00.000Z', updatedAt: '2026-01-16T11:30:00.000Z' });
  });

  it('omits description when the record has none', () => {
    const { description: _description, ...record } = buildRecord();

    const response = toExampleResponse(record);

    expect(response).not.toHaveProperty('description');
  });
});
