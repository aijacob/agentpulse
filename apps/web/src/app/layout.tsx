import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import "@fontsource-variable/ibm-plex-sans";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/500.css";
import "./globals.css";

const DESCRIPTION =
  "Open-source, self-hosted observability for AI agents and LLM applications. Trace agent executions, inspect LLM and tool calls, track tokens and costs, group errors and get alerts.";

export function generateMetadata(): Metadata {
  const appUrl = process.env.APP_URL;
  return {
    metadataBase: appUrl ? new URL(appUrl) : undefined,
    title: { default: "AgentPulse", template: "%s | AgentPulse" },
    applicationName: "AgentPulse",
    description: DESCRIPTION,
    keywords: [
      "AI agent observability",
      "LLM observability",
      "LLM monitoring",
      "agent tracing",
      "LLM cost tracking",
      "token usage",
      "OpenTelemetry GenAI",
      "LangChain monitoring",
      "LangGraph tracing",
      "OpenAI monitoring",
      "Anthropic monitoring",
      "LLMOps",
      "self-hosted",
      "open source",
    ],
    authors: [{ name: "Athul Iyju Jacob", url: "https://www.athuliyjujacob.com" }],
    creator: "Athul Iyju Jacob",
    publisher: "Athul Iyju Jacob",
    icons: { icon: [{ url: "/favicon.svg", type: "image/svg+xml" }, { url: "/favicon.ico" }], apple: "/apple-touch-icon.png" },
    openGraph: {
      type: "website",
      siteName: "AgentPulse",
      title: "AgentPulse: see everything your AI agents do",
      description: DESCRIPTION,
      images: [{ url: "/og.png", width: 1280, height: 640, alt: "AgentPulse trace timeline" }],
    },
    twitter: { card: "summary_large_image", title: "AgentPulse: see everything your AI agents do", description: DESCRIPTION, images: ["/og.png"] },
    // Dashboards hold private data: only the public landing and about pages opt in to indexing.
    robots: { index: false, follow: false },
  };
}

export const viewport: Viewport = { themeColor: "#0c0d12", colorScheme: "dark" };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Reading request headers renders every page per request, which the
  // per-request CSP nonce set in proxy.ts requires.
  await headers();
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
