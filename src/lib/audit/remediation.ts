import type { Finding } from "../checks/types";
import type { AuditInput } from "./input";

export interface DnsRecord {
  type: "CNAME" | "A" | "TXT";
  host: string;
  value: string;
}

export interface Fix {
  code: string;
  /** who has to act */
  owner: "customer" | "support";
  summary: string;
  steps: string[];
  record?: DnsRecord;
}

const DNS_PANEL = "In your DNS provider (Cloudflare, GoDaddy, Route 53…), open the DNS records for";

/** Host label as DNS panels expect it: "app" for app.acme.com, "@" for the apex. */
export function relativeHost(fqdn: string, zone: string): string {
  if (fqdn === zone) return "@";
  return fqdn.endsWith(`.${zone}`) ? fqdn.slice(0, -(zone.length + 1)) : fqdn;
}

/** Turns a non-passing finding into instructions a customer can follow without a call. */
export function remediate(f: Finding, input: AuditInput): Fix | null {
  if (f.status === "PASS") return null;
  const domain = input.domain;
  const web = input.web.hostname ?? domain;
  const cname = input.web.expectedCname;
  const include = input.email.expectedSpfInclude ?? "include:<your-provider-spf>";
  const selector = input.email.dkimSelector ?? "<selector>";

  switch (f.code) {
    case "DNS_CNAME_MISMATCH":
    case "DNS_CNAME_MISSING":
      return {
        code: f.code, owner: "customer",
        summary: `Point ${web} at ${cname}`,
        steps: [
          `${DNS_PANEL} ${domain}.`,
          f.code === "DNS_CNAME_MISSING" ? `Delete the existing A/AAAA records for "${relativeHost(web, domain)}" (a name can't have both).` : `Edit the existing CNAME for "${relativeHost(web, domain)}" (currently ${f.observed}).`,
          `Set it to the record below. On Cloudflare, set Proxy status to "DNS only" until verification passes.`,
          "Changes usually apply within minutes; allow up to the old record's TTL.",
        ],
        record: { type: "CNAME", host: relativeHost(web, domain), value: cname ?? "<expected target>" },
      };
    case "DNS_A_MISMATCH":
      return {
        code: f.code, owner: "customer",
        summary: `Point ${web} at ${f.expected}`,
        steps: [`${DNS_PANEL} ${domain}.`, `Replace the A records for "${relativeHost(web, domain)}" (now ${f.observed}) with: ${f.expected}.`],
        record: { type: "A", host: relativeHost(web, domain), value: (f.expected ?? "").split(",")[0]!.trim() },
      };
    case "DNS_NO_RECORDS":
      return {
        code: f.code, owner: "customer",
        summary: `${web} has no DNS record yet`,
        steps: [`${DNS_PANEL} ${domain}.`, `Add the record below.`, "If the domain was registered recently, confirm its nameservers point at this DNS provider."],
        record: cname ? { type: "CNAME", host: relativeHost(web, domain), value: cname } : undefined,
      };
    case "DNS_VERIFICATION_TXT_MISSING":
      return {
        code: f.code, owner: "customer",
        summary: "Add the domain verification TXT record",
        steps: [`${DNS_PANEL} ${domain}.`, "Add a TXT record exactly as below. Keep any existing TXT records."],
        record: { type: "TXT", host: relativeHost(web, domain), value: f.expected ?? "" },
      };
    case "DNS_LOOKUP_FAILED":
      return { code: f.code, owner: "support", summary: "DNS servers did not answer", steps: ["Re-run the audit in a minute.", "If it keeps failing, check the domain's nameservers with `dig NS " + domain + "`; they may be misconfigured or down."] };

    case "SPF_MISSING":
      return {
        code: f.code, owner: "customer", summary: "Add an SPF record",
        steps: [`${DNS_PANEL} ${domain}.`, "Add the TXT record below at the root of the domain.", "If you already send from other services (Google Workspace, Microsoft 365), add their include too, in the same record."],
        record: { type: "TXT", host: "@", value: `v=spf1 ${include} ~all` },
      };
    case "SPF_INCLUDE_MISSING":
      return {
        code: f.code, owner: "customer", summary: `Add ${include} to your existing SPF record`,
        steps: [`${DNS_PANEL} ${domain}.`, "Edit the existing TXT record that starts with v=spf1. Don't create a second one.", `Insert ${include} before the final ~all / -all.`],
        record: { type: "TXT", host: "@", value: insertInclude(f.observed, include) },
      };
    case "SPF_MULTIPLE":
      return { code: f.code, owner: "customer", summary: "Merge your SPF records into one", steps: ["Receivers reject mail when a domain has two SPF records.", "Combine every include: / ip4: from both records into one record and delete the other.", `Example: v=spf1 include:_spf.google.com ${include} ~all`] };
    case "SPF_PERMISSIVE_ALL":
      return { code: f.code, owner: "customer", summary: "Stop allowing every server to send as your domain", steps: [`Change the ending "${f.observed?.split(" ").pop()}" in your SPF record to "~all" (soft fail) or "-all" (hard fail).`] };
    case "SPF_NEUTRAL_ALL":
    case "SPF_NO_ALL":
      return { code: f.code, owner: "customer", summary: "End your SPF record with ~all", steps: ["Add or change the final mechanism to ~all so unlisted servers are marked as suspicious."] };
    case "SPF_INVALID_SYNTAX":
      return { code: f.code, owner: "customer", summary: "Fix the SPF syntax", steps: [f.title + ".", 'Mechanisms need a colon, e.g. "include:_spf.google.com", and terms are separated by single spaces.'] };
    case "SPF_TOO_MANY_LOOKUPS":
      return { code: f.code, owner: "customer", summary: "Reduce SPF DNS lookups to 10 or fewer", steps: ["Remove includes for services you no longer use.", "Replace stable providers with their ip4:/ip6: ranges, or use an SPF flattening service."] };

    case "DKIM_MISSING":
    case "DKIM_INVALID":
    case "DKIM_REVOKED":
      return {
        code: f.code, owner: "customer", summary: f.code === "DKIM_MISSING" ? "Publish the DKIM key" : "Replace the DKIM record",
        steps: [`${DNS_PANEL} ${domain}.`, `Add a TXT record named "${selector}._domainkey" with the public key from your onboarding email.`, "Paste it as one line; some panels need long values split into 255-character strings automatically."],
        record: { type: "TXT", host: `${selector}._domainkey`, value: "v=DKIM1; k=rsa; p=<public key from onboarding email>" },
      };
    case "DMARC_MISSING":
    case "DMARC_MONITOR_ONLY":
    case "DMARC_INVALID":
      return {
        code: f.code, owner: "customer", summary: "Enforce a DMARC policy",
        steps: ["Start with p=quarantine once SPF and DKIM pass; move to p=reject after reviewing reports.", "Recommended, not required for onboarding."],
        record: { type: "TXT", host: "_dmarc", value: `v=DMARC1; p=quarantine; rua=mailto:dmarc@${domain}` },
      };

    case "SSL_EXPIRED":
    case "SSL_EXPIRING_SOON":
      return { code: f.code, owner: "customer", summary: f.code === "SSL_EXPIRED" ? "Renew the expired certificate" : "Renew the certificate soon", steps: [`The certificate for ${web}: ${f.title.charAt(0).toLowerCase()}${f.title.slice(1)} (${f.observed}).`, "Renew it with your CA, or enable automatic renewal (Let's Encrypt / your host's managed certificates).", "Install the renewed certificate with its full intermediate chain."] };
    case "SSL_HOSTNAME_MISMATCH":
      return { code: f.code, owner: "customer", summary: `Issue a certificate that covers ${web}`, steps: [`The server presents a certificate for ${f.observed}.`, `Reissue it with ${web} in the Subject Alternative Names, or use a wildcard (*.${domain}).`, "If you just pointed DNS at us, wait for our certificate to be provisioned and re-run the audit."] };
    case "SSL_SELF_SIGNED":
    case "SSL_UNTRUSTED_CHAIN":
      return { code: f.code, owner: "customer", summary: "Use a certificate from a public CA", steps: [`Browsers and API clients reject this certificate (${f.observed}).`, "Install a certificate from a public CA (e.g. Let's Encrypt) and include the intermediate certificates in the chain."] };
    case "SSL_NOT_YET_VALID":
      return { code: f.code, owner: "customer", summary: "Certificate start date is in the future", steps: ["Check the server clock, or wait until the certificate becomes valid."] };
    case "TLS_VERSION_OUTDATED":
      return { code: f.code, owner: "customer", summary: "Enable TLS 1.2 or newer", steps: ["Disable TLS 1.0 and 1.1 on the server or load balancer and enable TLS 1.2 and 1.3."] };
    case "TLS_CONNECT_FAILED":
      return { code: f.code, owner: "support", summary: `Port 443 on ${web} is not reachable`, steps: ["Confirm DNS points at the right place (see Web DNS).", "Check that a firewall or security group allows inbound 443.", "Re-run: a single failed connection can be a network blip."] };

    case "API_401_UNAUTHORIZED":
      return { code: f.code, owner: "customer", summary: "The API key was rejected", steps: ["Copy the key again from the dashboard; check for leading/trailing spaces.", "Make sure it's a live key for live endpoints (and test for test).", input.api.authMode === "bearer" ? 'Send it as "Authorization: Bearer <key>".' : `Send it in the "${input.api.apiKeyHeader ?? "x-api-key"}" header.`] };
    case "API_403_FORBIDDEN":
      return { code: f.code, owner: "customer", summary: "The key works but lacks permission", steps: ["Grant the key the required scopes / role in your account settings.", "If the API has IP allow-listing, add our egress IPs."] };
    case "API_404_NOT_FOUND":
      return { code: f.code, owner: "customer", summary: "Check the endpoint URL", steps: [`${input.api.url} returned 404.`, "Verify the base URL and API version path (e.g. /v1/)."] };
    case "API_5XX":
      return { code: f.code, owner: "support", summary: "The customer API is failing", steps: [`It answered ${f.observed}. This is a server-side issue on their end.`, "Escalate with the timestamp and response preview below."] };
    case "API_TIMEOUT":
    case "API_SLOW":
      return { code: f.code, owner: "customer", summary: f.code === "API_TIMEOUT" ? "The API did not respond in time" : "The API is slow", steps: ["Check for cold starts, rate limiting, or a slow dependency.", "Set up a scheduled monitor for this endpoint to track P95 latency."] };
    case "API_RATE_LIMITED":
      return { code: f.code, owner: "customer", summary: "Raise the rate limit for our integration", steps: ["Allow-list the integration or raise its limit; retry later."] };
    case "API_DNS_FAILED":
    case "API_UNREACHABLE":
    case "API_TLS_ERROR":
    case "API_UNEXPECTED_STATUS":
      return { code: f.code, owner: "support", summary: "Could not complete the API call", steps: [`${f.title} (${f.observed ?? "no detail"}).`, "Confirm the URL is public and reachable from the internet, and its certificate is valid."] };
    case "API_AUTH_NOT_ENFORCED":
      return { code: f.code, owner: "customer", summary: "Require authentication on this endpoint", steps: ["The endpoint returned data without credentials. Reject unauthenticated requests with 401."] };
    case "WEBHOOK_SIGNATURE_REJECTED":
      return { code: f.code, owner: "customer", summary: "Update the webhook signing secret", steps: ["Copy the current signing secret from the dashboard into your receiver's config.", "Verify the HMAC over the raw request body (before JSON parsing), using the header x-launchcheck-signature: t=<ts>,v1=<hex>."] };
    case "CHECK_TIMEOUT":
    case "CHECK_CRASHED":
      return { code: f.code, owner: "support", summary: "Check did not complete", steps: ["Re-run the audit. If it keeps happening, escalate with this report."] };
    default:
      return { code: f.code, owner: "support", summary: f.title, steps: ["Review the details and escalate if needed."] };
  }
}

/** Puts the include right before the final all-mechanism of an existing SPF record. */
export function insertInclude(record: string | undefined, include: string): string {
  if (!record) return `v=spf1 ${include} ~all`;
  const terms = record.trim().split(/\s+/);
  const allIdx = terms.findIndex((t) => /^[+\-~?]?all$/i.test(t) || /^redirect=/i.test(t));
  if (allIdx === -1) return `${terms.join(" ")} ${include} ~all`;
  terms.splice(allIdx, 0, include);
  return terms.join(" ");
}
