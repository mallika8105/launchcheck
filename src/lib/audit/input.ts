import { z } from "zod";

const host = z
  .string()
  .trim()
  .toLowerCase()
  .transform((h) => h.replace(/^https?:\/\//, "").replace(/\/.*$/, "").replace(/\.$/, ""))
  .pipe(z.string().regex(/^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/, "Enter a valid domain, e.g. acme.com"));

const optional = <T extends z.ZodType>(s: T) => z.preprocess((v) => (v === "" || v === null ? undefined : v), s.optional());

export const auditInputSchema = z.object({
  clientName: optional(z.string().trim().max(120)),
  domain: host,
  web: z.object({
    hostname: optional(host),
    expectedCname: optional(host),
    expectedIps: optional(z.array(z.ipv4()).max(8)),
    verificationTxt: optional(z.string().trim().max(255)),
  }).default({}),
  email: z.object({
    dkimSelector: optional(z.string().trim().regex(/^[a-z0-9._-]{1,63}$/i, "Invalid DKIM selector")),
    expectedSpfInclude: optional(z.string().trim().regex(/^include:[^\s]+$/i, 'Use the form "include:_spf.example.com"')),
  }).default({}),
  api: z.object({
    url: optional(z.url({ protocol: /^https?$/ })),
    authMode: z.enum(["bearer", "api_key", "webhook", "none"]).default("bearer"),
    credential: optional(z.string().max(2048)),
    apiKeyHeader: optional(z.string().trim().regex(/^[a-z0-9-]{1,64}$/i)),
    webhookSecret: optional(z.string().max(512)),
  }).default({ authMode: "bearer" }),
});

export type AuditInput = z.infer<typeof auditInputSchema>;

const mask = (s?: string) => (s ? `${"•".repeat(Math.min(8, Math.max(0, s.length - 4)))}${s.slice(-4)}` : undefined);

/** What we store and show: secrets reduced to their last 4 characters. */
export function redactInput(input: AuditInput) {
  return { ...input, api: { ...input.api, credential: mask(input.api.credential), webhookSecret: mask(input.api.webhookSecret) } };
}
