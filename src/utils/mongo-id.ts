function mongoCode(error: unknown): number | undefined {
  if (typeof error !== 'object' || error === null || !('code' in error)) return undefined;
  const code = (error as { code?: unknown }).code;
  return typeof code === 'number' ? code : undefined;
}

export function isDuplicateKeyError(error: unknown): boolean {
  return mongoCode(error) === 11000;
}

/** MongoDB document validation failure. */
export function isMongoValidationError(error: unknown): boolean {
  return mongoCode(error) === 121;
}

/** Collection or database is missing. */
export function isMissingMongoNamespace(error: unknown): boolean {
  return mongoCode(error) === 26;
}

export function isMongoWriteConflict(error: unknown): boolean {
  return isDuplicateKeyError(error) || isMongoValidationError(error);
}

export function withApiId<T extends { _id: string }>(
  doc: T,
): Omit<T, '_id'> & { id: string } {
  const { _id, ...rest } = doc;
  return { id: _id, ...rest };
}
