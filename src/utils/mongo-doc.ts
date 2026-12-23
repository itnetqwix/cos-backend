export type MongoDoc = {
  _id: string;
  // UUID collections are untyped at the driver boundary; callers narrow fields.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  [key: string]: any;
};

export function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
