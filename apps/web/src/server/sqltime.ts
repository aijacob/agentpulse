/**
 * Serialises a Date for raw SQL parameters. Always pair it with an explicit
 * `::timestamptz` cast in the query. Passing ISO strings keeps parameter
 * typing independent of the driver and of runtime patches to `Date`.
 */
export function tz(value: Date): string {
  return value.toISOString();
}
