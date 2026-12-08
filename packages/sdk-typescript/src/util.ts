/** Random lowercase hex string, OpenTelemetry-compatible lengths (32 for traces, 16 for spans). */
export function randomHex(bytes: number): string {
  const buf = new Uint8Array(bytes);
  globalThis.crypto.getRandomValues(buf);
  let out = "";
  for (const b of buf) out += b.toString(16).padStart(2, "0");
  return out;
}

export const newTraceId = () => randomHex(16);
export const newSpanId = () => randomHex(8);

const MAX_DEPTH = 20;

/**
 * Converts any value into something JSON can encode: handles circular
 * references, Errors, BigInt, Maps, Sets, functions and very deep objects.
 * Never throws.
 */
export function toSerializable(value: unknown): unknown {
  const seen = new WeakSet<object>();
  const walk = (v: unknown, depth: number): unknown => {
    if (v === null || v === undefined) return v ?? null;
    switch (typeof v) {
      case "string":
      case "number":
      case "boolean":
        return typeof v === "number" && !Number.isFinite(v) ? String(v) : v;
      case "bigint":
        return v.toString();
      case "function":
        return `[Function ${(v as { name?: string }).name || "anonymous"}]`;
      case "symbol":
        return v.toString();
    }
    if (depth > MAX_DEPTH) return "[MaxDepth]";
    if (v instanceof Date) return v.toISOString();
    if (v instanceof Error) return { name: v.name, message: v.message };
    const obj = v as object;
    if (seen.has(obj)) return "[Circular]";
    seen.add(obj);
    try {
      if (Array.isArray(obj)) return obj.map((x) => walk(x, depth + 1));
      if (obj instanceof Map) return Object.fromEntries([...obj.entries()].map(([k, x]) => [String(k), walk(x, depth + 1)]));
      if (obj instanceof Set) return [...obj].map((x) => walk(x, depth + 1));
      if (ArrayBuffer.isView(obj)) return `[Binary ${(obj as ArrayBufferView).byteLength} bytes]`;
      const maybeJson = (obj as { toJSON?: () => unknown }).toJSON;
      if (typeof maybeJson === "function") return walk(maybeJson.call(obj), depth + 1);
      const out: Record<string, unknown> = {};
      for (const key of Object.keys(obj)) out[key] = walk((obj as Record<string, unknown>)[key], depth + 1);
      return out;
    } finally {
      seen.delete(obj);
    }
  };
  try {
    return walk(value, 0);
  } catch {
    return "[Unserializable]";
  }
}

export interface ErrorInfo {
  type: string;
  message: string;
  stack?: string;
}

export function toErrorInfo(error: unknown): ErrorInfo {
  if (error instanceof Error) {
    return { type: error.name || error.constructor?.name || "Error", message: error.message || String(error), stack: error.stack?.slice(0, 20000) };
  }
  if (typeof error === "object" && error !== null && "message" in error) {
    return { type: String((error as { name?: unknown }).name ?? "Error"), message: String((error as { message: unknown }).message) };
  }
  return { type: "Error", message: String(error) };
}

export function readEnv(name: string): string | undefined {
  try {
    return typeof process !== "undefined" ? process.env?.[name] : undefined;
  } catch {
    return undefined;
  }
}
