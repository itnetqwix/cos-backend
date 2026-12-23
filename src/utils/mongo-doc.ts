export type MongoDoc = {
  _id: string;
  // UUID collections are untyped at the driver boundary; callers narrow fields.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  [key: string]: any;
};

export function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function apiId<T extends { _id: string }>(
  doc: T,
): Omit<T, '_id'> & { id: string } {
  const { _id, ...rest } = doc;
  return { id: _id, ...rest };
}
