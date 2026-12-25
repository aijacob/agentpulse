import "server-only";
import dns from "node:dns";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import { env } from "../env";

const blocked = new net.BlockList();
for (const [addr, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const) {
  blocked.addSubnet(addr, prefix, "ipv4");
}
for (const [addr, prefix] of [
  ["::", 128],
  ["::1", 128],
  ["fc00::", 7],
  ["fe80::", 10],
  ["ff00::", 8],
] as const) {
  blocked.addSubnet(addr, prefix, "ipv6");
}

export function isBlockedAddress(address: string): boolean {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
  if (mapped?.[1]) return blocked.check(mapped[1], "ipv4");
  const family = net.isIP(address);
  if (family === 4) return blocked.check(address, "ipv4");
  if (family === 6) return blocked.check(address, "ipv6");
  return true;
}

export interface SafeResponse {
  status: number;
  body: string;
}

/**
 * POSTs JSON to a user-supplied URL with SSRF protection. The destination is
 * checked after DNS resolution, at connect time, so a hostname cannot be
 * rebound to an internal address between the check and the request.
 * Redirects are not followed.
 */
export function postJson(url: string, payload: unknown, headers: Record<string, string> = {}, timeoutMs = 10_000): Promise<SafeResponse> {
  const target = new URL(url);
  if (target.protocol !== "https:" && target.protocol !== "http:") return Promise.reject(new Error("Only http and https URLs are allowed"));
  const allowPrivate = env().AGENTPULSE_ALLOW_PRIVATE_WEBHOOKS;
  if (target.protocol === "http:" && !allowPrivate) return Promise.reject(new Error("Plain http webhooks are only allowed when AGENTPULSE_ALLOW_PRIVATE_WEBHOOKS=true"));

  // Node skips the lookup below when the host is already an address, so those are checked here.
  const literal = target.hostname.replace(/^\[|\]$/g, "");
  if (!allowPrivate && net.isIP(literal) && isBlockedAddress(literal)) {
    return Promise.reject(new Error(`Destination ${literal} is a private or reserved address`));
  }

  const body = JSON.stringify(payload);
  const lookup: net.LookupFunction = (hostname, options, callback) => {
    dns.lookup(hostname, { ...options, all: false }, (error, address, family) => {
      if (error) return callback(error, "", 0);
      if (!allowPrivate && isBlockedAddress(String(address))) {
        return callback(new Error(`Destination ${hostname} resolves to a private or reserved address`), "", 0);
      }
      callback(null, String(address), family as number);
    });
  };
  const client = target.protocol === "https:" ? https : http;

  return new Promise((resolve, reject) => {
    const request = client.request(
      target,
      {
        method: "POST",
        lookup,
        timeout: timeoutMs,
        headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body), "User-Agent": "AgentPulse-Webhook/0.1", ...headers },
      },
      (response) => {
        const chunks: Buffer[] = [];
        let size = 0;
        response.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size <= 4096) chunks.push(chunk);
        });
        response.on("end", () => resolve({ status: response.statusCode ?? 0, body: Buffer.concat(chunks).toString("utf8").slice(0, 1000) }));
        response.on("error", reject);
      },
    );
    request.on("timeout", () => request.destroy(new Error(`Timed out after ${timeoutMs} ms`)));
    request.on("error", reject);
    request.end(body);
  });
}
