import Link from "next/link";
import { Logo } from "@/components/logo";

export const metadata = {
  title: "About",
  description: "AgentPulse is an open-source AI agent observability project created and maintained by Athul Iyju Jacob.",
  robots: { index: true, follow: true },
};

export default function AboutPage() {
  return (
    <main className="mx-auto max-w-2xl px-5 py-12">
      <Link href="/"><Logo /></Link>
      <h1 className="mt-10 text-2xl font-semibold tracking-tight">About AgentPulse</h1>
      <div className="mt-4 space-y-4 text-[14px] leading-relaxed text-fg-muted">
        <p>AgentPulse is an open-source project created and maintained by Athul Iyju Jacob.</p>
        <p>
          It is an independent project, released under the Apache License 2.0. It is not affiliated with, sponsored by or endorsed by any AI provider or
          framework it integrates with. Product names mentioned in the documentation belong to their owners.
        </p>
        <p>Contributions are welcome. Community contributors are credited in the repository history and release notes.</p>
        <ul className="space-y-1">
          <li>
            Website: <a className="text-signal-strong hover:underline" href="https://www.athuliyjujacob.com">www.athuliyjujacob.com</a>
          </li>
          <li>
            GitHub: <a className="text-signal-strong hover:underline" href="https://github.com/aijacob">github.com/aijacob</a>
          </li>
          <li>
            Source: <a className="text-signal-strong hover:underline" href="https://github.com/aijacob/agentpulse">github.com/aijacob/agentpulse</a>
          </li>
        </ul>
      </div>
    </main>
  );
}
