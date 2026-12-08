import { resolveRange } from "@agentpulse/shared";

export type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export function str(value: string | string[] | undefined): string | undefined {
  const v = Array.isArray(value) ? value[0] : value;
  return v && v.length <= 500 ? v : undefined;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function uuidParam(value: string | string[] | undefined): string | undefined {
  const v = str(value);
  return v && UUID.test(v) ? v : undefined;
}

export function rangeFrom(sp: Record<string, string | string[] | undefined>) {
  return resolveRange({ range: str(sp.range), from: str(sp.from), to: str(sp.to) });
}
