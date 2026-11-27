// Exercise the actual Cloudflare runtime. All outbound traffic is intercepted;
// no credentials or real emails are used by this test.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { Miniflare } from "miniflare";
import ts from "typescript";

const root = resolve(import.meta.dirname, "..");
async function compile(file) {
  return ts.transpileModule(await readFile(resolve(root, file), "utf8"), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  }).outputText;
}

test("Brevo transport works in workerd and never follows redirects", async (t) => {
  const requests = [];
  const mf = new Miniflare({
    compatibilityDate: "2026-05-15",
    compatibilityFlags: ["nodejs_compat"],
    modulesRoot: root,
    modules: [
      {
        type: "ESModule", path: resolve(root, "transport-test.mjs"),
        contents: `
          import { checkBrevo, sendBrevo } from "./brevo-test.mjs";
          const settings = { senderName: "Test", senderEmail: "owner@gmail.com", replyTo: "owner@gmail.com" };
          export default { async fetch(request) {
            const mode = new URL(request.url).pathname.slice(1);
            const key = "fake-" + mode;
            const result = mode.startsWith("read")
              ? await checkBrevo(key, settings)
              : await sendBrevo(key, settings, { name: "Test", email: "recipient@example.com" }, "Test", "Offline test", "test-id");
            return Response.json(result);
          }};
        `,
      },
      { type: "ESModule", path: resolve(root, "brevo-test.mjs"), contents: (await compile("lib/brevo.ts")).replace('from "./sender"', 'from "./sender-test.mjs"').replace('from "./email-template"', 'from "./email-template-test.mjs"') },
      { type: "ESModule", path: resolve(root, "sender-test.mjs"), contents: await compile("lib/sender.ts") },
      { type: "ESModule", path: resolve(root, "email-template-test.mjs"), contents: await compile("lib/email-template.ts") },
    ],
    outboundService: async (request) => {
      const url = new URL(request.url);
      const mode = request.headers.get("api-key");
      requests.push({ origin: url.origin, path: url.pathname, method: request.method, mode });
      assert.equal(url.origin, "https://api.brevo.com", "Never forward the API key to a redirect destination.");
      if (mode.endsWith("redirect")) return new Response(null, { status: 302, headers: { location: "https://untrusted.example/" } });
      if (url.pathname === "/v3/senders") return Response.json({ senders: [{ email: "owner@gmail.com", active: true }] });
      assert.equal(url.pathname, "/v3/smtp/email");
      assert.equal(request.method, "POST");
      const body = await request.json();
      assert.equal(body.sender.email, "owner@gmail.com");
      assert.ok(body.htmlContent.includes("GAZI DEV"));
      assert.ok(body.htmlContent.includes("Offline test"));
      assert.equal(body.textContent, undefined, "Use one Brevo body type per request.");
      return Response.json({ messageId: "<offline-worker@example.com>" }, { status: 201 });
    },
  });
  const run = async (mode) => (await mf.dispatchFetch(`https://test.invalid/${mode}`)).json();
  try {
    await t.test("read-only sender check reaches Brevo and verifies the sender", async () => {
      const result = await run("read");
      assert.equal(result.error, null);
      assert.equal(result.senderVerified, true);
      assert.equal(requests.at(-1).method, "GET");
    });
    await t.test("read-only checks reject redirects without another request", async () => {
      const count = requests.length;
      const result = await run("read-redirect");
      assert.equal(result.senderVerified, false);
      assert.match(result.error, /HTTP 302/);
      assert.equal(requests.length, count + 1);
    });
    await t.test("a mocked send is accepted by the runtime transport", async () => {
      const result = await run("send");
      assert.equal(result.status, "accepted");
      assert.equal(result.providerMessageId, "<offline-worker@example.com>");
    });
    await t.test("send redirects remain uncertain and are never followed or retried", async () => {
      const count = requests.length;
      const result = await run("send-redirect");
      assert.equal(result.status, "unknown");
      assert.equal(result.providerMessageId, null);
      assert.match(result.lastEvent, /HTTP 302/);
      assert.equal(requests.length, count + 1);
    });
  } finally {
    await mf.dispose();
  }
});
