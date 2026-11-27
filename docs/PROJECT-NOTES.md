# Gazi Mail

A private email workspace for Abdullah at Gazi Dev. Built with React, TypeScript, Vinext and Cloudflare D1, using Brevo's API for individual reviewed messages.

## What it does

- Saves contacts, permission/request evidence, drafts and message records in a database scoped to the signed-in user.
- Keeps a recipient's closed or do-not-contact status separate from provider delivery events.
- Saves drafts before sending; requires an explicit review and confirmation for each recipient.
- Formats new emails with a Gazi Dev HTML design: a pine-green header, clear subject heading, readable message spacing and a reply-address footer. Desktop and mobile previews use the same renderer as the send payload. Authored text is escaped, and HTTP(S) links remain clickable. Drafts keep the original text for editing.
- Supports an optional PDF CV attachment. The attachment is held in the browser only until the reviewed send; it is not saved with a draft.
- Checks the exact verified sender before a real send. Owned domains also require domain authentication; free-provider senders use Brevo's managed-address rewrite.
- Records a Brevo message ID as **accepted**, then allows a read-only provider event refresh. **Delivered** does not prove inbox placement or a human read. Replies are not synced from Gmail.
- Prevents automatic retries after an uncertain provider response and prevents concurrent duplicate sends of the same draft.
- Offers an optional import of the two known email records: Example Agency (user-reported sent on 7 November 2026) and Example Studio (closed after a rejection supplied on 8 November). Historical sends are not Brevo events.
- Adds an outreach tracker with stage filters, a prioritised next-action queue, contact timelines and counters by contact and stored sender address. Pending drafts exclude any draft that already has a submission record; accepted, delivered, failed/uncertain and reported history remain distinct.

## Outreach tracking

Open **Outreach tracker** to see pending drafts, accepted Brevo messages, mail-server delivery, recorded replies and due actions. Open a contact's name or **View stats** for their timeline, actual sender/recipient snapshots, last send and next reminder. Stage and reply updates persist across sessions.

Default reminders use Lagos calendar dates: four days after the first recorded email to the current address, then seven days after the second. Suggestions stop after three recorded emails, a logged reply, a pause, a closed/won contact or an opt-out/suppression. A chosen next-action date can override the default for an active conversation. Logging a newer reply clears its previous reminder; editing an existing reply note keeps a subsequently chosen reminder.

Reminders do not send or schedule emails. Due actions open an editable follow-up or an existing draft, then the normal save/review/confirmation flow applies. Uncertain or deferred sends are flagged for review before more outreach. Historical sent reports are labelled separately from Brevo acceptance; every later outgoing email is not assumed to be a follow-up.

**Refresh recent delivery** checks up to 20 recent provider-ID records, including previously delivered ones, and keeps prior statuses if checks fail. It does not send emails. Replies must be recorded manually: this app does not sync Gmail or Roundcube. Earlier emails only appear when their history has been recorded/imported; the tracker does not infer that all prior prospects were contacted.

Sender statistics group immutable sender snapshots and the current configured address. They do not create or connect extra mailboxes. Pending drafts use the current sender at review time.

## Activate Brevo

The app initially works for contacts and drafts with sending disabled. It never contains a preconfigured API key.

1. Create or sign in to a Brevo account and enable the email service.
2. Add `owner@example.com` as a sender in Brevo and verify the code emailed to that address. You cannot authenticate `gmail.com` through DNS because it belongs to Google. Brevo replaces free-provider sender addresses with a Brevo-managed address when sending.
3. Add `BREVO_API_KEY` as a secret environment variable in this private Site's hosting settings. Never put a key in the frontend, a committed file, a draft or a chat message.
4. In the app, open Settings and check the connection. For Gmail, the exact sender must be active and verified. For an owned-domain sender, domain verification and authentication must also pass.
5. Review an expected individual message to a mailbox you control before sending a client proposal. This build does not send any email automatically.

Default requested From: **Abdullah | Gazi Dev <owner@example.com>**.
Default Reply-To: **owner@example.com**.

Brevo cannot preserve a personal Gmail From address unchanged: its managed sending domain replaces it. Brevo's transactional example uses `t-sender-sib.com`; marketing examples use `brevosend.com`. The exact generated recipient-visible address is not known before a real send. Gmail remains the reply address. Sending with the exact Gmail From identity requires Gmail's own sending service, which is not integrated here. Neither this app nor Brevo can guarantee inbox placement.

Use the app for requested proposals, consented contacts and expected individual correspondence consistent with Brevo's policies. A public address alone is not evidence that the recipient requested a message. There is no bulk scraped-list import or automatic follow-up sequence.

## Local development

Node.js 22.13+ is required. The supplied Sites runtime provides a loopback-only simulated ChatGPT login for local development. Production uses the private Site's hosted access policy and ChatGPT identity.

```sh
npm run dev
```

The hosted `DB` binding and schema migrations are declared in `.openai/hosting.json` and `drizzle/`. Use the Sites workflow to build and deploy. Local D1 state is separate from the hosted database.

If local sending is intentionally needed, use an ignored `.dev.vars` file with `BREVO_API_KEY`; the repository contains only `.env.example` with the variable name. Real provider calls should be tested only with your own mailbox and explicit review.

## Official references

- [Sender and free-domain limitations](https://help.brevo.com/hc/en-us/articles/16045394674066-Troubleshooting-Domain-authentication)
- [Free-provider sender rewrite rules](https://help.brevo.com/hc/en-us/articles/14925263522578-Comply-with-Gmail-Yahoo-and-Microsoft-s-requirements-for-email-senders)
- [Authenticate an owned domain](https://help.brevo.com/hc/en-us/articles/12163873383186-Authenticate-your-domain-with-Brevo-Brevo-code-DKIM-DMARC)
- [Legitimate contact records](https://help.brevo.com/hc/en-us/articles/213405965-Build-a-legitimate-contacts-database-for-optimal-deliverability-and-compliance)
- [Send API](https://developers.brevo.com/reference/send-transac-email)
- [Delivery event API](https://developers.brevo.com/reference/get-email-event-report)

On 10 November 2026 the owner reported that the previous plain-text test reached their inbox. The redesigned HTML email has not been sent by the agent or verified in a real recipient's email app. Email apps can vary in how they render spacing and colors.

Offline checks: `node --test tests/backend.test.mjs tests/outreach.test.mjs tests/worker-transport.test.mjs`. The transport tests run in Cloudflare's workerd runtime and intercept every provider request; no real emails are sent. Outbound Brevo requests use manual redirect handling so credentials are never forwarded to a redirected host.
