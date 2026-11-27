import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';

// Runs only against the local loopback preview and an isolated test profile.
// It cannot send a real email: require an unconfigured provider before testing.
const base = process.env.GAZI_QA_URL || 'http://127.0.0.1:5173';
if (!['127.0.0.1', 'localhost'].includes(new URL(base).hostname)) throw new Error('QA must use a loopback preview.');
const qa = path.resolve('.qa');
fs.mkdirSync(qa, { recursive: true });
const profile = path.join(qa, `browser-${Date.now()}`);
const browser = spawn('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', [
  '--headless=new', '--no-sandbox', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
  '--disable-background-networking', '--disable-component-update', '--disable-extensions', '--disable-sync',
  '--metrics-recording-only', '--hide-scrollbars', '--mute-audio', '--remote-debugging-address=127.0.0.1',
  '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank',
], { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
browser.stderr.on('data', data => fs.appendFileSync(path.join(qa, 'browser.log'), data));
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
let socket;
const checks = [];
try {
  const anonymous = await fetch(`${base}/api/workspace`);
  assert.equal(anonymous.status, 401, 'Anonymous requests must be rejected.');
  checks.push('Anonymous API requests rejected');
  let port;
  for (let n = 0; n < 100; n++) {
    const active = path.join(profile, 'DevToolsActivePort');
    if (fs.existsSync(active)) { port = Number(fs.readFileSync(active, 'utf8').split('\n')[0]); break; }
    if (browser.exitCode !== null) throw new Error('Isolated browser exited.');
    await pause(100);
  }
  if (!port) throw new Error('Browser did not become ready.');
  const tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  socket = new WebSocket(tabs.find(tab => tab.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.addEventListener('open', resolve, { once: true }); socket.addEventListener('error', reject, { once: true }); });
  let nextId = 0;
  const pending = new Map();
  const errors = [];
  socket.addEventListener('message', event => {
    const message = JSON.parse(event.data);
    if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails.text);
    if (!message.id) return;
    const job = pending.get(message.id);
    if (!job) return;
    pending.delete(message.id); clearTimeout(job.timer);
    message.error ? job.reject(new Error(JSON.stringify(message.error))) : job.resolve(message.result);
  });
  const call = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++nextId;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`Timed out: ${method}`)); }, 30000);
    pending.set(id, { resolve, reject, timer }); socket.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async expression => {
    const result = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.text);
    return result.result.value;
  };
  const until = async (expression, label) => {
    for (let n = 0; n < 150; n++) {
      if (await evaluate(expression)) return;
      await pause(200);
    }
    throw new Error(`UI did not become ready: ${label}`);
  };
  const api = (route, method = 'GET', body) => evaluate(`(async()=>{const r=await fetch(${JSON.stringify(route)}, {method:${JSON.stringify(method)},headers:{'content-type':'application/json'},${body === undefined ? '' : `body:JSON.stringify(${JSON.stringify(body)}),`}credentials:'same-origin'}); return {status:r.status,data:await r.json()};})()`);
  await call('Page.enable'); await call('Runtime.enable');
  await call('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1050, deviceScaleFactor: 1, mobile: false });
  await call('Page.navigate', { url: `${base}/signin-with-chatgpt?return_to=%2F` });
  for (let n = 0; n < 150; n++) {
    const ready = await evaluate('document.readyState === "complete" && document.body.innerText.includes("Gazi")');
    if (ready) break;
    await pause(200);
  }
  let state = await api('/api/workspace');
  assert.equal(state.status, 200, JSON.stringify(state.data));
  assert.equal(state.data.connection.configured, false, 'Refuse send tests when a real provider key is configured.');
  checks.push('Signed-in workspace loads with provider safely unconfigured');
  assert.equal(state.data.settings.senderEmail, 'owner@example.com');
  const gmailSettings = await api('/api/settings', 'PUT', { senderName: 'Abdullah | Gazi Dev', senderEmail: 'owner@example.com', replyTo: 'owner@example.com' });
  assert.equal(gmailSettings.status, 200, 'The requested Gmail sender must be saveable.');
  state = await api('/api/workspace');
  assert.equal(state.data.settings.senderEmail, 'owner@example.com');
  assert.equal(state.data.settings.replyTo, 'owner@example.com');
  assert.equal(state.data.connection.senderMode, 'brevo_rewrite');
  assert.equal(state.data.connection.domainAuthenticated, false);
  assert.ok(state.data.connection.warning, 'The provider-managed address rewrite must be disclosed.');
  checks.push('Gmail sender and reply address save correctly; sender rewrite is disclosed without claiming Gmail domain authentication');
  const contact = await api('/api/contacts', 'POST', { name: 'QA Temporary Contact', company: 'QA only', email: `qa-${Date.now()}@example.test`, basis: 'unverified', evidence: '', status: 'active', notes: 'Temporary loopback test; not a real recipient.' });
  assert.ok(contact.status >= 200 && contact.status < 300, JSON.stringify(contact));
  assert.ok(contact.data.id);
  const draft = await api('/api/drafts', 'POST', { contactId: contact.data.id, subject: 'Local QA draft', body: 'Temporary draft. Never send.' });
  assert.ok(draft.data.id, JSON.stringify(draft));
  const blocked = await api('/api/send', 'POST', { draftId: draft.data.id, idempotencyKey: crypto.randomUUID(), confirmed: true });
  assert.ok(blocked.status >= 400, 'Unverified recipients must not be sent mail.');
  state = await api('/api/workspace');
  assert.ok(state.data.drafts.some(item => item.id === draft.data.id));
  assert.ok(!state.data.messages.some(item => item.contactId === contact.data.id), 'Blocked send must not invent a sent record.');
  checks.push('Contact and draft persist; unconfigured sending rejected without a fake send record');
  const updated = await api(`/api/contacts/${contact.data.id}`, 'PATCH', { status: 'closed' });
  assert.equal(updated.data.status, 'closed');
  const blockedClosed = await api('/api/send', 'POST', { draftId: draft.data.id, idempotencyKey: crypto.randomUUID(), confirmed: true });
  assert.ok(blockedClosed.status >= 400);
  checks.push('Closed contact saved; sending remains disabled while provider is unconfigured');
  assert.ok((await api(`/api/drafts/${draft.data.id}`, 'DELETE', {})).status < 300);
  assert.ok((await api(`/api/contacts/${contact.data.id}`, 'DELETE', {})).status < 300);
  checks.push('Temporary draft/contact can be deleted');
  await call('Page.reload');
  let overviewReady = false;
  for (let n = 0; n < 150; n++) {
    overviewReady = await evaluate('!!document.querySelector(".stat-card") && !document.querySelector(".loading-state")');
    if (overviewReady) break;
    await pause(200);
  }
  assert.ok(overviewReady, 'Overview data must finish loading before layout checks.');
  // Exercise the actual contact form and composer, as well as direct API persistence.
  await evaluate(`document.querySelector('.compose-nav').click()`);
  await until('!!document.querySelector("#recipient")', 'composer');
  await evaluate(`document.querySelector('[aria-label="Add a contact"]').click()`);
  await until('!!document.querySelector(".contact-form")', 'contact dialog');
  const qaEmail = `qa-ui-${Date.now()}@example.test`;
  await evaluate(`(()=>{const fields=document.querySelectorAll('.contact-form input');const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;for(const [field,value] of [[fields[0],'QA UI Contact'],[fields[1],'Local browser test'],[fields[2],${JSON.stringify(qaEmail)}]]){setter.call(field,value);field.dispatchEvent(new Event('input',{bubbles:true}));}})()`);
  await pause(100);
  await evaluate(`document.querySelector('.contact-form').requestSubmit()`);
  await until('!document.querySelector(".contact-form")', 'contact saved');
  state = await api('/api/workspace');
  const uiContact = state.data.contacts.find(item => item.email === qaEmail);
  assert.ok(uiContact, 'The UI contact form must persist through the backend.');
  await evaluate(`(()=>{const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;setter.call(document.querySelector('#subject'),'UI saved draft');document.querySelector('#subject').dispatchEvent(new Event('input',{bubbles:true}));const area=document.querySelector('#message-body');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(area,'This is a browser interaction test. Never send.');area.dispatchEvent(new Event('input',{bubbles:true}));})()`);
  await pause(100);
  await evaluate(`document.querySelector('.composer form').requestSubmit()`);
  await until('document.querySelector(".composer-top")?.innerText.includes("Draft saved")', 'draft saved through UI');
  state = await api('/api/workspace');
  const uiDraft = state.data.drafts.find(item => item.contactId === uiContact.id);
  assert.ok(uiDraft);
  assert.equal(uiDraft.subject, 'UI saved draft');
  const reviewButtonDisabled = await evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent.includes('Review & send'))?.disabled`);
  assert.equal(reviewButtonDisabled, true, 'Sending must be visibly disabled until setup and contact eligibility are complete.');
  await evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim().startsWith('Preview')).click()`);
  await until('!!document.querySelector("dialog[open] .email-preview")', 'email preview');
  const previewText = await evaluate(`document.querySelector('dialog[open]').innerText`);
  assert.ok(previewText.includes('owner@example.com'), 'The requested Gmail sender must be shown in the review.');
  assert.ok(!previewText.includes('support@randompicksng.com'), 'The old business sender must not appear in a new message.');
  assert.ok(/Brevo.*(?:replace|rewrite|managed|chang)/is.test(previewText), 'Review must disclose the provider-managed sender address.');
  assert.equal(await evaluate(`document.querySelector('dialog[open] input[type="checkbox"]').disabled`), true);
  const preview = await call('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
  fs.writeFileSync(path.join(qa, 'review.png'), Buffer.from(preview.data, 'base64'));
  await evaluate(`document.querySelector('dialog[open] [aria-label="Close dialog"]').click()`);
  await api(`/api/drafts/${uiDraft.id}`, 'DELETE', {});
  await api(`/api/contacts/${uiContact.id}`, 'DELETE', {});
  checks.push('UI contact form and composer save real records; preview works; send and confirmation remain disabled');
  await call('Page.reload');
  await until('!!document.querySelector(".stat-card") && !document.querySelector(".loading-state")', 'final overview');
  const layout = await evaluate(`({title:document.title,width:innerWidth,scrollWidth:document.documentElement.scrollWidth,text:document.body.innerText})`);
  assert.ok(layout.text.includes('Abdullah'));
  assert.ok(layout.scrollWidth <= layout.width + 1, 'Desktop must not overflow horizontally.');
  const desktop = await call('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
  fs.writeFileSync(path.join(qa, 'desktop.png'), Buffer.from(desktop.data, 'base64'));
  await call('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await pause(300);
  const mobile = await evaluate('({width:innerWidth,scrollWidth:document.documentElement.scrollWidth})');
  assert.ok(mobile.scrollWidth <= mobile.width + 1, `Mobile must not overflow: ${JSON.stringify(mobile)}`);
  const shot = await call('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
  fs.writeFileSync(path.join(qa, 'mobile.png'), Buffer.from(shot.data, 'base64'));
  checks.push('Desktop and mobile layout fit viewport');
  assert.equal(errors.length, 0, `Browser runtime exceptions: ${errors.join(', ')}`);
  const report = { checks, browserExceptions: errors, realEmailsSent: 0, desktop: 'desktop.png', mobile: 'mobile.png', limitations: ['No Brevo API key supplied; live sender verification and delivery not tested.'] };
  fs.writeFileSync(path.join(qa, 'verification.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
} finally { socket?.close(); browser.kill(); }
