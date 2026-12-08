import "server-only";
import crypto from "node:crypto";
import { env } from "../env";
import { postJson } from "./safe-http";
import type { ChannelConfig } from "./channels";

export interface NotificationPayload {
  event: "alert.triggered" | "alert.resolved" | "test";
  title: string;
  text: string;
  project: { id: string; name: string };
  rule?: { id: string; name: string; type: string };
  value?: number | null;
  url?: string | null;
  timestamp: string;
}

export interface SendResult {
  ok: boolean;
  status: number | null;
  error?: string;
}

function asResult(status: number, body: string): SendResult {
  return status >= 200 && status < 300 ? { ok: true, status } : { ok: false, status, error: `HTTP ${status}: ${body.slice(0, 200)}` };
}

export async function sendNotification(channel: ChannelConfig, payload: NotificationPayload): Promise<SendResult> {
  switch (channel.type) {
    case "webhook": {
      const body = { ...payload };
      const headers: Record<string, string> = {};
      if (channel.config.signingSecret) {
        const timestamp = Math.floor(Date.now() / 1000).toString();
        const signature = crypto.createHmac("sha256", channel.config.signingSecret).update(`${timestamp}.${JSON.stringify(body)}`).digest("hex");
        headers["X-AgentPulse-Timestamp"] = timestamp;
        headers["X-AgentPulse-Signature"] = `sha256=${signature}`;
      }
      const res = await postJson(channel.config.url, body, headers);
      return asResult(res.status, res.body);
    }
    case "slack": {
      const lines = [`*${payload.title}*`, payload.text];
      if (payload.url) lines.push(`<${payload.url}|Open in AgentPulse>`);
      const res = await postJson(channel.config.url, { text: lines.join("\n") });
      return asResult(res.status, res.body);
    }
    case "discord": {
      const color = payload.event === "alert.resolved" ? 0x3fb68b : payload.event === "test" ? 0x8b7bff : 0xf0616d;
      const res = await postJson(channel.config.url, {
        username: "AgentPulse",
        embeds: [{ title: payload.title.slice(0, 256), description: payload.text.slice(0, 4000), url: payload.url ?? undefined, color, timestamp: payload.timestamp }],
      });
      return asResult(res.status, res.body);
    }
    case "email": {
      const { SMTP_URL, SMTP_FROM } = env();
      if (!SMTP_URL || !SMTP_FROM) return { ok: false, status: null, error: "Email is not configured. Set SMTP_URL and SMTP_FROM." };
      const nodemailer = await import("nodemailer");
      const transport = nodemailer.createTransport(SMTP_URL);
      await transport.sendMail({
        from: SMTP_FROM,
        to: channel.config.to,
        subject: `[AgentPulse] ${payload.title}`,
        text: `${payload.text}\n\n${payload.url ?? ""}\n\nProject: ${payload.project.name}`,
      });
      return { ok: true, status: 250 };
    }
  }
}
