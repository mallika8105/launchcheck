import type { Metadata } from "next";
import "@fontsource-variable/inter";
import "./globals.css";
import { AppHeader } from "@/components/AppHeader";

export const metadata: Metadata = {
  title: "LaunchCheck — onboarding pre-flight diagnostics",
  description: "Check a customer's DNS, email authentication, TLS and API setup in seconds, with exact fixes and one-click escalation.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body className="bg-canvas text-ink antialiased">
        <AppHeader />
        <main className="mx-auto max-w-6xl px-6 py-8">{children}</main>
      </body>
    </html>
  );
}
