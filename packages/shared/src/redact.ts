/**
 * Server-side redaction and truncation, applied before anything is stored.
 */

export const REDACTED = "[REDACTED]";

export const DEFAULT_SENSITIVE_KEYS = [
  "password",
  "passwd",
  "secret",
  "token",
  "access_token",
  "refresh_token",
  "id_token",
  "api_key",
  "apikey",
  "x-api-key",
  "authorization",
  "cookie",
  "set-cookie",
  "private_key",
  "client_secret",
  "ssn",
  "credit_card",
  "card_number",
  "cvv",
];

export interface RedactionOptions {
  /** Keys whose values are replaced entirely. Matched case-insensitively, ignoring `-` and `_`. */
  sensitiveKeys: string[];
  /** Replace well-known secret formats (bearer tokens, provider keys, JWTs, card numbers). */
  redactSecrets: boolean;
  /** Replace email addresses. */
  redactEmails: boolean;
}

interface Pattern {
  name: string;
  regex: RegExp;
  replace: (match: string) => string;
}

const SECRET_PATTERNS: Pattern[] = [
  { name: "bearer", regex: /\bBearer\s+[A-Za-z0-9\-._~+/]{8,}=*/gi, replace: () => `Bearer ${REDACTED}` },
  { name: "provider-key", regex: /\bsk-[A-Za-z0-9_-]{16,}/g, replace: () => REDACTED },
  { name: "agentpulse-key", regex: /\bap_(?:live|test)_[A-Za-z0-9]{16,}/g, replace: () => REDACTED },
  { name: "aws-access-key", regex: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, replace: () => REDACTED },
  { name: "github-token", regex: /\bgh[pousr]_[A-Za-z0-9]{30,}\b/g, replace: () => REDACTED },
  { name: "google-key", regex: /\bAIza[0-9A-Za-z_-]{35}\b/g, replace: () => REDACTED },
  { name: "slack-token", regex: /\bxox[abposr]-[A-Za-z0-9-]{10,}/g, replace: () => REDACTED },
  {
    name: "jwt",
    regex: /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g,
    replace: () => REDACTED,
  },
  {
    name: "card",
    regex: /\b(?:\d[ -]?){12,18}\d\b/g,
    replace: (match) => (luhnValid(match.replace(/[ -]/g, "")) ? REDACTED : match),
  },
];

const EMAIL_PATTERN: Pattern = {
  name: "email",
  regex: /(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
  replace: () => "[EMAIL]",
};

export function luhnValid(digits: string): boolean {
  if (!/^\d{13,19}$/.test(digits)) return false;
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = digits.charCodeAt(i) - 48;
    if (double) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    double = !double;
  }
  return sum % 10 === 0;
}

export function normalizeKey(key: string): string {
  return key.toLowerCase().replace(/[-_\s]/g, "");
}

const MAX_DEPTH = 32;

export function redactString(value: string, options: RedactionOptions): string {
  let out = value;
  if (options.redactSecrets) {
    for (const pattern of SECRET_PATTERNS) out = out.replace(pattern.regex, pattern.replace);
  }
  if (options.redactEmails) out = out.replace(EMAIL_PATTERN.regex, EMAIL_PATTERN.replace);
  return out;
}

/** Returns a redacted deep copy. The input is never mutated. */
export function redact(value: unknown, options: RedactionOptions): unknown {
  const keys = new Set(options.sensitiveKeys.map(normalizeKey));
  const walk = (node: unknown, depth: number): unknown => {
    if (depth > MAX_DEPTH) return "[MAX_DEPTH]";
    if (typeof node === "string") return redactString(node, options);
    if (node === null || typeof node !== "object") return node;
    if (Array.isArray(node)) return node.map((item) => walk(item, depth + 1));
    const out: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(node as Record<string, unknown>)) {
      out[key] = keys.has(normalizeKey(key)) ? REDACTED : walk(child, depth + 1);
    }
    return out;
  };
  return walk(value, 0);
}

export interface TruncatedPayload {
  _truncated: true;
  originalBytes: number;
  preview: string;
}

/** Replaces values larger than `maxBytes` (as JSON) with a truncated preview. */
export function truncatePayload(value: unknown, maxBytes: number): unknown {
  if (value === undefined) return undefined;
  const json = JSON.stringify(value);
  if (json === undefined) return undefined;
  const bytes = Buffer.byteLength(json, "utf8");
  if (bytes <= maxBytes) return value;
  const preview = Buffer.from(json, "utf8").subarray(0, maxBytes).toString("utf8");
  const truncated: TruncatedPayload = { _truncated: true, originalBytes: bytes, preview };
  return truncated;
}
