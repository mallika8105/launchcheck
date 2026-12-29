import type { Metadata } from "next";
import { Suspense } from "react";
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
        {/* usePathname() is request data under Cache Components, so the header streams in */}
        <Suspense fallback={<div className="h-14 border-b border-line bg-white" />}>
          <AppHeader />
        </Suspense>
        <main className="mx-auto max-w-6xl px-6 py-8">{children}</main>
      </body>
    </html>
  );
}
