import type { PaginatedResponse } from '@baseball-tournaments/contracts/core';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Narrows an untrusted body to a page of items that pass `isItem` (the shape of every API list). */
export function isPaginatedResponse<T>(
  value: unknown,
  isItem: (item: unknown) => item is T,
): value is PaginatedResponse<T> {
  if (!isRecord(value)) {
    return false;
  }
  const { items, total, page, limit } = value;
  return (
    Array.isArray(items) &&
    items.every(isItem) &&
    typeof total === 'number' &&
    typeof page === 'number' &&
    typeof limit === 'number'
  );
}
