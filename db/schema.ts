import { index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

export const mailContacts = sqliteTable("mail_contacts", {
  id: text("id").primaryKey(), ownerId: text("owner_id").notNull(),
  name: text("name").notNull(), company: text("company").notNull(), email: text("email").notNull(),
  basis: text("basis").notNull(), evidence: text("evidence").notNull(), status: text("status").notNull(),
  notes: text("notes").notNull(), createdAt: text("created_at").notNull(),
  pipelineStage: text("pipeline_stage").notNull().default("new"),
  nextActionOn: text("next_action_on"), followUpsPaused: integer("follow_ups_paused", { mode: "boolean" }).notNull().default(false),
  lastReplyAt: text("last_reply_at"), replyNote: text("reply_note").notNull().default(""),
}, (t) => [index("contacts_owner_idx").on(t.ownerId), uniqueIndex("contacts_owner_email_uidx").on(t.ownerId, t.email)]);

export const mailDrafts = sqliteTable("mail_drafts", {
  id: text("id").primaryKey(), ownerId: text("owner_id").notNull(), contactId: text("contact_id").notNull(),
  subject: text("subject").notNull(), body: text("body").notNull(),
  createdAt: text("created_at").notNull(), updatedAt: text("updated_at").notNull(),
}, (t) => [index("drafts_owner_idx").on(t.ownerId), index("drafts_contact_idx").on(t.ownerId, t.contactId)]);

export const mailMessages = sqliteTable("mail_messages", {
  id: text("id").primaryKey(), ownerId: text("owner_id").notNull(), contactId: text("contact_id").notNull(),
  draftId: text("draft_id"), idempotencyKey: text("idempotency_key"),
  recipientEmail: text("recipient_email").notNull(), senderEmail: text("sender_email").notNull(),
  subject: text("subject").notNull(), body: text("body").notNull(), status: text("status").notNull(),
  providerMessageId: text("provider_message_id"), lastEvent: text("last_event").notNull(),
  sentAt: text("sent_at").notNull(), updatedAt: text("updated_at").notNull(), attachmentName: text("attachment_name"),
}, (t) => [
  index("messages_owner_idx").on(t.ownerId), index("messages_recipient_idx").on(t.ownerId, t.recipientEmail),
  uniqueIndex("messages_owner_key_uidx").on(t.ownerId, t.idempotencyKey),
  uniqueIndex("messages_owner_draft_uidx").on(t.ownerId, t.draftId),
]);

export const mailSettings = sqliteTable("mail_settings", {
  ownerId: text("owner_id").primaryKey(), senderName: text("sender_name").notNull(),
  senderEmail: text("sender_email").notNull(), replyTo: text("reply_to").notNull(),
  checkedAt: text("checked_at"), senderVerified: text("sender_verified").notNull().default("false"),
  domainAuthenticated: text("domain_authenticated").notNull().default("false"), connectionError: text("connection_error"),
});
