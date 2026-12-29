"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Logo } from "./Logo";

const nav = [
  { href: "/", label: "New audit" },
  { href: "/audits", label: "History" },
  { href: "/monitors", label: "Monitors" },
];

export function AppHeader() {
  const path = usePathname();
  const [integrations, setIntegrations] = useState<{ mock: boolean; jira: boolean; slack: boolean } | null>(null);
  useEffect(() => {
    fetch("/api/integrations").then((r) => (r.ok ? r.json() : null)).then(setIntegrations).catch(() => {});
  }, []);

  return (
    <header className="sticky top-0 z-20 border-b border-line bg-white/95 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-6xl items-center gap-8 px-6">
        <Link href="/" className="flex items-center gap-2.5">
          <Logo />
          <span className="text-[15px] font-semibold tracking-tight">LaunchCheck</span>
        </Link>
        <nav className="flex h-full items-center gap-6">
          {nav.map((n) => {
            const active = n.href === "/" ? path === "/" : path.startsWith(n.href);
            return (
              <Link key={n.href} href={n.href}
                className={`relative flex h-full items-center text-sm font-medium transition-colors ${active ? "text-ink after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-ink" : "text-ink-2 hover:text-ink"}`}>
                {n.label}
              </Link>
            );
          })}
        </nav>
        {integrations && (
          <span className="ml-auto inline-flex items-center gap-2 rounded-full border border-line px-3 py-1 text-[12px] text-ink-2"
            title={integrations.mock ? "MOCK_INTEGRATIONS=true: escalations are recorded locally" : "Live Jira and Slack"}>
            <span className={`h-1.5 w-1.5 rounded-full ${integrations.mock ? "bg-[#f5b335]" : "bg-[#2fb457]"}`} />
            Jira &amp; Slack: {integrations.mock ? "mock mode" : "live"}
          </span>
        )}
      </div>
    </header>
  );
}
