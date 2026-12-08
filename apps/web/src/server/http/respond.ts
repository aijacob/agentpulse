import "server-only";
import { NextResponse } from "next/server";
import { z } from "zod";
import { formatZodError } from "@agentpulse/shared";
import { errorMessage, log } from "../log";

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public code = "error",
  ) {
    super(message);
  }
}

export const badRequest = (m: string) => new ApiError(400, m, "bad_request");
export const unauthorized = (m = "Authentication required") => new ApiError(401, m, "unauthorized");
export const forbidden = (m = "You do not have permission to do this") => new ApiError(403, m, "forbidden");
export const notFound = (m = "Not found") => new ApiError(404, m, "not_found");

export function json(data: unknown, init?: ResponseInit) {
  return NextResponse.json(data, {
    ...init,
    headers: { "Cache-Control": "no-store", ...(init?.headers ?? {}) },
  });
}

type Handler<C> = (request: Request, context: C) => Promise<Response>;

/** Wraps a route handler with consistent error responses. Internal details are never leaked. */
export function handle<C>(fn: Handler<C>): Handler<C> {
  return async (request, context) => {
    try {
      return await fn(request, context);
    } catch (error) {
      if (error instanceof ApiError) {
        return json({ error: { code: error.code, message: error.message } }, { status: error.status });
      }
      if (error instanceof z.ZodError) {
        return json({ error: { code: "validation_error", message: formatZodError(error) } }, { status: 400 });
      }
      log.error("Unhandled API error", { path: new URL(request.url).pathname, error: errorMessage(error) });
      return json({ error: { code: "internal_error", message: "Something went wrong" } }, { status: 500 });
    }
  };
}

/** Reads and validates a JSON body with a hard size limit. */
export async function readJson<T extends z.ZodType>(request: Request, schema: T, maxBytes = 64 * 1024): Promise<z.infer<T>> {
  const raw = await readBody(request, maxBytes);
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw badRequest("Request body must be valid JSON");
  }
  return schema.parse(parsed);
}

export async function readBody(request: Request, maxBytes: number): Promise<string> {
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > maxBytes) throw new ApiError(413, `Request body exceeds ${maxBytes} bytes`, "payload_too_large");
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new ApiError(413, `Request body exceeds ${maxBytes} bytes`, "payload_too_large");
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}
