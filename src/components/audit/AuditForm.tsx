"use client";
import { useEffect, useState, type FormEvent } from "react";
import { Eye, EyeOff, Play, Wand2 } from "lucide-react";
import { Button } from "../ui/Button";
import { Field, Input, Select } from "../ui/Field";
import { Card } from "../ui/Card";

export interface FormState {
  clientName: string;
  domain: string;
  hostname: string;
  expectedCname: string;
  expectedIps: string;
  verificationTxt: string;
  dkimSelector: string;
  expectedSpfInclude: string;
  apiUrl: string;
  authMode: "bearer" | "api_key" | "webhook" | "none";
  credential: string;
  apiKeyHeader: string;
  webhookSecret: string;
}

export const EMPTY: FormState = {
  clientName: "", domain: "", hostname: "", expectedCname: "", expectedIps: "", verificationTxt: "",
  dkimSelector: "", expectedSpfInclude: "", apiUrl: "", authMode: "bearer", credential: "", apiKeyHeader: "", webhookSecret: "",
};

/** Presets for trying the tool; the API ones hit the app's own demo endpoints. */
function presets(origin: string): Record<string, { label: string; state: FormState }> {
  return {
    healthy: {
      label: "Healthy customer (github.com)",
      state: { ...EMPTY, clientName: "GitHub (healthy example)", domain: "github.com", apiUrl: `${origin}/api/demo/customer-api`, authMode: "bearer", credential: "demo_live_9f8e7d6c" },
    },
    broken: {
      label: "Misconfigured customer",
      state: {
        ...EMPTY, clientName: "Acme Retail (misconfigured)", domain: "badssl.com", hostname: "expired.badssl.com", expectedCname: "edge.launchcheck.app",
        verificationTxt: "launchcheck-verify=8f2c41d0", dkimSelector: "lc1", expectedSpfInclude: "include:_spf.launchcheck.app",
        apiUrl: `${origin}/api/demo/customer-api`, authMode: "bearer", credential: "sk_live_wrong_key_0000",
      },
    },
    webhook: {
      label: "Webhook receiver check",
      state: { ...EMPTY, clientName: "Webhook receiver", domain: "github.com", apiUrl: `${origin}/api/demo/webhook-receiver`, authMode: "webhook", webhookSecret: "whsec_demo_launchcheck" },
    },
  };
}

export function toPayload(s: FormState) {
  const ips = s.expectedIps.split(",").map((x) => x.trim()).filter(Boolean);
  return {
    clientName: s.clientName,
    domain: s.domain,
    web: { hostname: s.hostname, expectedCname: s.expectedCname, expectedIps: ips.length ? ips : undefined, verificationTxt: s.verificationTxt },
    email: { dkimSelector: s.dkimSelector, expectedSpfInclude: s.expectedSpfInclude },
    api: { url: s.apiUrl, authMode: s.authMode, credential: s.credential, apiKeyHeader: s.apiKeyHeader, webhookSecret: s.webhookSecret },
  };
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset className="space-y-3 border-t border-line px-5 py-4 first:border-t-0">
      <legend className="sr-only">{title}</legend>
      <p className="text-[12px] font-semibold tracking-wide text-ink-2 uppercase">{title}</p>
      {children}
    </fieldset>
  );
}

export function AuditForm({ busy, errors, onSubmit }: { busy: boolean; errors: Record<string, string>; onSubmit: (s: FormState) => void }) {
  const [s, setS] = useState<FormState>(EMPTY);
  const [reveal, setReveal] = useState(false);
  // Demo endpoints are called by the server, so presets use the server's own address.
  const [demoBase, setDemoBase] = useState<string | null>(null);
  useEffect(() => {
    fetch("/api/meta").then((r) => r.json()).then((m) => setDemoBase(m.demoBaseUrl)).catch(() => {});
  }, []);
  const set = (k: keyof FormState) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setS((p) => ({ ...p, [k]: e.target.value }));
  const err = (path: string) => errors[path];

  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSubmit(s);
  };

  return (
    <Card>
      <form onSubmit={submit} noValidate>
        <div className="flex items-center justify-between gap-3 px-5 pt-4 pb-1">
          <h2 className="text-[15px] font-semibold whitespace-nowrap">New audit</h2>
          <label className="relative inline-flex items-center gap-1.5 text-[13px] text-ink-2">
            <Wand2 className="h-3.5 w-3.5" />
            <select aria-label="Fill with example values" value="" className="cursor-pointer appearance-none bg-transparent pr-1 font-medium text-accent hover:underline focus:outline-none"
              onChange={(e) => { const p = presets(demoBase ?? window.location.origin)[e.target.value]; if (p) setS(p.state); }}>
              <option value="">Try an example</option>
              {Object.entries(presets("")).map(([k, p]) => <option key={k} value={k}>{p.label}</option>)}
            </select>
          </label>
        </div>

        <Section title="Customer">
          <Field label="Customer name" htmlFor="clientName" optional>
            <Input id="clientName" value={s.clientName} onChange={set("clientName")} placeholder="Acme Retail" />
          </Field>
          <Field label="Domain" htmlFor="domain" error={err("domain")} hint="The customer's root domain.">
            <Input id="domain" value={s.domain} onChange={set("domain")} placeholder="acme.com" aria-invalid={!!err("domain")} required autoComplete="off" spellCheck={false} />
          </Field>
        </Section>

        <Section title="Website">
          <Field label="Custom hostname" htmlFor="hostname" optional error={err("web.hostname")} hint="Defaults to the domain.">
            <Input id="hostname" value={s.hostname} onChange={set("hostname")} placeholder="app.acme.com" spellCheck={false} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Expected CNAME" htmlFor="expectedCname" optional error={err("web.expectedCname")}>
              <Input id="expectedCname" value={s.expectedCname} onChange={set("expectedCname")} placeholder="edge.launchcheck.app" spellCheck={false} />
            </Field>
            <Field label="Expected IPs" htmlFor="expectedIps" optional error={err("web.expectedIps.0")}>
              <Input id="expectedIps" value={s.expectedIps} onChange={set("expectedIps")} placeholder="203.0.113.10" spellCheck={false} />
            </Field>
          </div>
          <Field label="Verification TXT" htmlFor="verificationTxt" optional>
            <Input id="verificationTxt" value={s.verificationTxt} onChange={set("verificationTxt")} placeholder="launchcheck-verify=…" spellCheck={false} />
          </Field>
        </Section>

        <Section title="Email">
          <Field label="DKIM selector" htmlFor="dkimSelector" optional error={err("email.dkimSelector")} hint="Checks <selector>._domainkey.<domain>.">
            <Input id="dkimSelector" value={s.dkimSelector} onChange={set("dkimSelector")} placeholder="lc1" spellCheck={false} />
          </Field>
          <Field label="Required SPF include" htmlFor="expectedSpfInclude" optional error={err("email.expectedSpfInclude")}>
            <Input id="expectedSpfInclude" value={s.expectedSpfInclude} onChange={set("expectedSpfInclude")} placeholder="include:_spf.launchcheck.app" spellCheck={false} />
          </Field>
        </Section>

        <Section title="API">
          <Field label="Endpoint URL" htmlFor="apiUrl" optional error={err("api.url")} hint="Leave empty to skip the API check.">
            <Input id="apiUrl" value={s.apiUrl} onChange={set("apiUrl")} placeholder="https://api.acme.com/v1/me" spellCheck={false} />
          </Field>
          {s.apiUrl && (
            <>
              <Field label="Authentication" htmlFor="authMode">
                <Select id="authMode" value={s.authMode} onChange={set("authMode")}>
                  <option value="bearer">Bearer token</option>
                  <option value="api_key">API key header</option>
                  <option value="webhook">Signed webhook ping</option>
                  <option value="none">None</option>
                </Select>
              </Field>
              {s.authMode === "api_key" && (
                <Field label="Header name" htmlFor="apiKeyHeader" optional hint="Defaults to x-api-key.">
                  <Input id="apiKeyHeader" value={s.apiKeyHeader} onChange={set("apiKeyHeader")} placeholder="x-api-key" />
                </Field>
              )}
              {(s.authMode === "bearer" || s.authMode === "api_key" || s.authMode === "webhook") && (
                <Field label={s.authMode === "webhook" ? "Signing secret" : s.authMode === "bearer" ? "Token" : "API key"} htmlFor="secret" hint="Used for this check only. Stored masked.">
                  <div className="relative">
                    <Input id="secret" type={reveal ? "text" : "password"} autoComplete="off" spellCheck={false} className="pr-10 font-mono text-[13px]"
                      value={s.authMode === "webhook" ? s.webhookSecret : s.credential} onChange={set(s.authMode === "webhook" ? "webhookSecret" : "credential")} />
                    <button type="button" onClick={() => setReveal((v) => !v)} aria-label={reveal ? "Hide secret" : "Show secret"}
                      className="absolute inset-y-0 right-0 flex w-9 items-center justify-center text-ink-3 hover:text-ink">
                      {reveal ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </Field>
              )}
            </>
          )}
        </Section>

        <div className="border-t border-line px-5 py-4">
          <Button type="submit" variant="primary" icon={Play} disabled={busy} className="w-full">
            {busy ? "Running checks…" : "Run pre-flight checks"}
          </Button>
        </div>
      </form>
    </Card>
  );
}
