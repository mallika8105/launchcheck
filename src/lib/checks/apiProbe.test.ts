import { afterAll, beforeAll, describe, expect, it } from "vitest";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { probeApi, SIGNATURE_HEADER, signWebhook, verifyWebhookSignature } from "./apiProbe";

const KEY = "sk_test_123";
const SECRET = "whsec_test";
let base = "";
let server: http.Server;

beforeAll(async () => {
  server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const url = req.url ?? "";
      if (url === "/v1/me") return res.writeHead(req.headers.authorization === `Bearer ${KEY}` ? 200 : 401).end("{}");
      if (url === "/v1/open") return res.writeHead(200).end("{}"); // forgets to check auth
      if (url === "/v1/keyed") return res.writeHead(req.headers["x-api-key"] === KEY ? 200 : 403).end();
      if (url === "/v1/slow") return setTimeout(() => res.writeHead(200).end(), 120);
      if (url === "/v1/hang") return; // never answers
      if (url === "/v1/boom") return res.writeHead(503).end();
      if (url === "/hooks") return res.writeHead(verifyWebhookSignature(SECRET, body, req.headers[SIGNATURE_HEADER] as string) ? 200 : 401).end();
      res.writeHead(404).end();
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));

const codes = (r: { findings: { code: string }[] }) => r.findings.map((f) => f.code);

describe("probeApi", () => {
  it("passes a valid bearer token", async () => {
    const r = await probeApi({ url: `${base}/v1/me`, authMode: "bearer", credential: KEY });
    expect(codes(r)).toEqual(["API_AUTH_OK", "API_LATENCY_OK"]);
    expect(r.data?.httpStatus).toBe(200);
  });
  it("reports a rejected token as 401", async () => {
    const r = await probeApi({ url: `${base}/v1/me`, authMode: "bearer", credential: "wrong" });
    expect(codes(r)).toEqual(["API_401_UNAUTHORIZED"]);
  });
  it("supports API keys in a custom header", async () => {
    expect((await probeApi({ url: `${base}/v1/keyed`, authMode: "api_key", credential: KEY })).status).toBe("PASS");
    expect(codes(await probeApi({ url: `${base}/v1/keyed`, authMode: "api_key", credential: "nope" }))).toEqual(["API_403_FORBIDDEN"]);
  });
  it("warns when the endpoint does not enforce auth", async () => {
    const r = await probeApi({ url: `${base}/v1/open`, authMode: "bearer", credential: KEY });
    expect(codes(r)).toContain("API_AUTH_NOT_ENFORCED");
    expect(r.status).toBe("WARN");
  });
  it("warns on slow responses", async () => {
    expect(codes(await probeApi({ url: `${base}/v1/slow`, authMode: "none", slowMs: 50 }))).toContain("API_SLOW");
  });
  it("fails on 5xx, 404, timeouts and refused connections", async () => {
    expect(codes(await probeApi({ url: `${base}/v1/boom`, authMode: "none" }))).toEqual(["API_5XX"]);
    expect(codes(await probeApi({ url: `${base}/nope`, authMode: "none" }))).toEqual(["API_404_NOT_FOUND"]);
    expect(codes(await probeApi({ url: `${base}/v1/hang`, authMode: "none", timeoutMs: 150 }))).toEqual(["API_TIMEOUT"]);
    expect(codes(await probeApi({ url: "http://127.0.0.1:1/x", authMode: "none" }))).toEqual(["API_UNREACHABLE"]);
  });
  it("delivers a signed webhook the receiver can verify", async () => {
    expect(codes(await probeApi({ url: `${base}/hooks`, authMode: "webhook", webhookSecret: SECRET }))).toEqual(["WEBHOOK_ACCEPTED", "API_LATENCY_OK"]);
    expect(codes(await probeApi({ url: `${base}/hooks`, authMode: "webhook", webhookSecret: "other" }))).toEqual(["WEBHOOK_SIGNATURE_REJECTED"]);
  });
});

describe("webhook signatures", () => {
  it("rejects old timestamps (replay protection)", () => {
    const body = "{}";
    const old = signWebhook(SECRET, body, Math.floor(Date.now() / 1000) - 3600);
    expect(verifyWebhookSignature(SECRET, body, old)).toBe(false);
    expect(verifyWebhookSignature(SECRET, body, signWebhook(SECRET, body))).toBe(true);
  });
});
