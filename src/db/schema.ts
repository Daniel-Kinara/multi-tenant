import {
  boolean,
  check,
  customType,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  time,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType: () => "bytea",
});

export const organizationStatus = pgEnum("organization_status", ["ACTIVE", "SUSPENDED"]);
export const memberRole = pgEnum("member_role", ["OWNER", "ADMIN", "STAFF", "RECEPTIONIST"]);
export const bookingStatus = pgEnum("booking_status", [
  "HELD",
  "PENDING_DEPOSIT",
  "CONFIRMED",
  "COMPLETED",
  "NO_SHOW",
  "CANCELLED",
  "EXPIRED",
]);
export const depositType = pgEnum("deposit_type", ["FIXED", "PERCENTAGE"]);
export const depositStatus = pgEnum("deposit_status", ["PENDING", "PAID", "REFUNDED", "FORFEITED"]);
export const deliveryStatus = pgEnum("delivery_status", ["SCHEDULED", "SENT", "FAILED", "CANCELLED"]);
export const outboxStatus = pgEnum("outbox_status", ["PENDING", "SENT"]);

const createdAt = () => timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull();
const updatedAt = () => timestamp("updated_at", { withTimezone: true, mode: "date" }).defaultNow().notNull();

// Better Auth core tables. The Better Auth Drizzle adapter is configured with these exact models.
export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull(),
  emailVerified: boolean("email_verified").default(false).notNull(),
  image: text("image"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (table) => [uniqueIndex("user_email_uq").on(sql`lower(${table.email})`)]);

export const session = pgTable("session", {
  id: text("id").primaryKey(),
  expiresAt: timestamp("expires_at", { withTimezone: true, mode: "date" }).notNull(),
  token: text("token").notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
}, (table) => [
  uniqueIndex("session_token_uq").on(table.token),
  index("session_user_id_idx").on(table.userId),
  index("session_expires_at_idx").on(table.expiresAt),
]);

export const account = pgTable("account", {
  id: text("id").primaryKey(),
  accountId: text("account_id").notNull(),
  providerId: text("provider_id").notNull(),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true, mode: "date" }),
  refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true, mode: "date" }),
  scope: text("scope"),
  password: text("password"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (table) => [
  uniqueIndex("account_provider_account_uq").on(table.providerId, table.accountId),
  index("account_user_id_idx").on(table.userId),
]);

export const verification = pgTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true, mode: "date" }).notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (table) => [index("verification_identifier_idx").on(table.identifier)]);

export const organization = pgTable("organization", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: varchar("name", { length: 160 }).notNull(),
  slug: varchar("slug", { length: 63 }).notNull(),
  logo: text("logo"),
  metadata: text("metadata"),
  status: organizationStatus("status").default("ACTIVE").notNull(),
  defaultTimezone: varchar("default_timezone", { length: 64 }).notNull(),
  currency: varchar("currency", { length: 3 }).default("KES").notNull(),
  cancellationPolicy: text("cancellation_policy").notNull().default(""),
  stripeAccountId: text("stripe_account_id"),
  stripeChargesEnabled: boolean("stripe_charges_enabled").default(false).notNull(),
  stripePayoutsEnabled: boolean("stripe_payouts_enabled").default(false).notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (table) => [
  uniqueIndex("organization_slug_uq").on(table.slug),
  uniqueIndex("organization_stripe_account_uq").on(table.stripeAccountId),
  check("organization_slug_format_ck", sql`${table.slug} ~ '^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$'`),
  check("organization_currency_ck", sql`${table.currency} ~ '^[A-Z]{3}$'`),
]);

// This small directory is intentionally global so a host can resolve to one tenant ID before RLS is set.
// It contains no customer or booking information; all organization data remains RLS protected.
export const tenantRoute = pgTable("tenant_route", {
  slug: varchar("slug", { length: 63 }).primaryKey(),
  organizationId: uuid("organization_id").notNull().references(() => organization.id, { onDelete: "cascade" }),
  status: organizationStatus("status").notNull(),
  stripeAccountId: text("stripe_account_id"),
  updatedAt: updatedAt(),
}, (table) => [
  uniqueIndex("tenant_route_organization_uq").on(table.organizationId),
  uniqueIndex("tenant_route_stripe_account_uq").on(table.stripeAccountId),
]);

export const organizationMember = pgTable("member", {
  id: text("id").primaryKey(),
  organizationId: uuid("organization_id").notNull().references(() => organization.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  role: memberRole("role").notNull(),
  createdAt: createdAt(),
}, (table) => [
  uniqueIndex("member_organization_user_uq").on(table.organizationId, table.userId),
  index("member_user_id_idx").on(table.userId),
]);

// A user-scoped index supports the dashboard workspace picker before tenant context is known.
export const userWorkspaceIndex = pgTable("user_workspace_index", {
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  organizationId: uuid("organization_id").notNull().references(() => organization.id, { onDelete: "cascade" }),
  role: memberRole("role").notNull(),
  createdAt: createdAt(),
}, (table) => [
  primaryKey({ columns: [table.userId, table.organizationId] }),
  foreignKey({ columns: [table.organizationId, table.userId], foreignColumns: [organizationMember.organizationId, organizationMember.userId] }).onDelete("cascade"),
  index("user_workspace_org_idx").on(table.organizationId),
]);

export const invitation = pgTable("invitation", {
  id: text("id").primaryKey(),
  organizationId: uuid("organization_id").notNull().references(() => organization.id, { onDelete: "cascade" }),
  email: text("email").notNull(),
  role: memberRole("role").notNull(),
  status: varchar("status", { length: 16 }).default("PENDING").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true, mode: "date" }).notNull(),
  inviterId: text("inviter_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  tokenHash: varchar("token_hash", { length: 64 }).notNull(),
  createdAt: createdAt(),
}, (table) => [index("invitation_org_status_idx").on(table.organizationId, table.status)]);

export const staff = pgTable("staff", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").notNull().references(() => organization.id, { onDelete: "cascade" }),
  userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
  displayName: varchar("display_name", { length: 120 }).notNull(),
  timezone: varchar("timezone", { length: 64 }).notNull(),
  active: boolean("active").default(true).notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (table) => [
  uniqueIndex("staff_org_user_uq").on(table.organizationId, table.userId),
  uniqueIndex("staff_org_id_uq").on(table.organizationId, table.id),
  index("staff_org_active_idx").on(table.organizationId, table.active),
]);

export const service = pgTable("service", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").notNull().references(() => organization.id, { onDelete: "cascade" }),
  slug: varchar("slug", { length: 80 }).notNull(),
  name: varchar("name", { length: 160 }).notNull(),
  description: text("description").notNull().default(""),
  durationMinutes: integer("duration_minutes").notNull(),
  bufferBeforeMinutes: integer("buffer_before_minutes").default(0).notNull(),
  bufferAfterMinutes: integer("buffer_after_minutes").default(0).notNull(),
  priceMinor: integer("price_minor").notNull(),
  currency: varchar("currency", { length: 3 }).notNull(),
  depositType: depositType("deposit_type").notNull(),
  depositValue: integer("deposit_value").notNull(),
  cancellationNoticeHours: integer("cancellation_notice_hours").default(24).notNull(),
  active: boolean("active").default(true).notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (table) => [
  uniqueIndex("service_org_slug_uq").on(table.organizationId, table.slug),
  uniqueIndex("service_org_id_uq").on(table.organizationId, table.id),
  index("service_public_catalog_idx").on(table.organizationId, table.active, table.name),
  check("service_duration_ck", sql`${table.durationMinutes} between 5 and 1440`),
  check("service_buffers_ck", sql`${table.bufferBeforeMinutes} between 0 and 1440 and ${table.bufferAfterMinutes} between 0 and 1440`),
  check("service_price_ck", sql`${table.priceMinor} >= 0`),
  check("service_cancellation_notice_ck", sql`${table.cancellationNoticeHours} between 0 and 8760`),
  check("service_currency_ck", sql`${table.currency} ~ '^[A-Z]{3}$'`),
  check("service_deposit_ck", sql`${table.depositValue} >= 0 and ((${table.depositType} = 'FIXED' and ${table.depositValue} <= ${table.priceMinor}) or (${table.depositType} = 'PERCENTAGE' and ${table.depositValue} <= 10000))`),
]);

export const staffService = pgTable("staff_service", {
  organizationId: uuid("organization_id").notNull().references(() => organization.id, { onDelete: "cascade" }),
  staffId: uuid("staff_id").notNull().references(() => staff.id, { onDelete: "cascade" }),
  serviceId: uuid("service_id").notNull().references(() => service.id, { onDelete: "cascade" }),
}, (table) => [
  primaryKey({ columns: [table.staffId, table.serviceId] }),
  index("staff_service_org_idx").on(table.organizationId, table.serviceId),
  foreignKey({ columns: [table.organizationId, table.staffId], foreignColumns: [staff.organizationId, staff.id] }).onDelete("cascade"),
  foreignKey({ columns: [table.organizationId, table.serviceId], foreignColumns: [service.organizationId, service.id] }).onDelete("cascade"),
]);

export const availabilityRule = pgTable("availability_rule", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").notNull().references(() => organization.id, { onDelete: "cascade" }),
  staffId: uuid("staff_id").notNull().references(() => staff.id, { onDelete: "cascade" }),
  weekday: integer("weekday").notNull(),
  localStart: time("local_start").notNull(),
  localEnd: time("local_end").notNull(),
  effectiveFrom: date("effective_from", { mode: "string" }),
  effectiveUntil: date("effective_until", { mode: "string" }),
  createdAt: createdAt(),
}, (table) => [
  index("availability_rule_staff_weekday_idx").on(table.organizationId, table.staffId, table.weekday),
  foreignKey({ columns: [table.organizationId, table.staffId], foreignColumns: [staff.organizationId, staff.id] }).onDelete("cascade"),
  check("availability_rule_weekday_ck", sql`${table.weekday} between 0 and 6`),
  check("availability_rule_time_ck", sql`${table.localStart} < ${table.localEnd}`),
  check("availability_rule_date_ck", sql`${table.effectiveUntil} is null or ${table.effectiveFrom} is null or ${table.effectiveUntil} >= ${table.effectiveFrom}`),
]);

export const availabilityOverride = pgTable("availability_override", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").notNull().references(() => organization.id, { onDelete: "cascade" }),
  staffId: uuid("staff_id").notNull().references(() => staff.id, { onDelete: "cascade" }),
  startsAt: timestamp("starts_at", { withTimezone: true, mode: "date" }).notNull(),
  endsAt: timestamp("ends_at", { withTimezone: true, mode: "date" }).notNull(),
  available: boolean("available").default(false).notNull(),
  reason: varchar("reason", { length: 240 }),
}, (table) => [
  index("availability_override_staff_range_idx").on(table.organizationId, table.staffId, table.startsAt, table.endsAt),
  foreignKey({ columns: [table.organizationId, table.staffId], foreignColumns: [staff.organizationId, staff.id] }).onDelete("cascade"),
  check("availability_override_range_ck", sql`${table.startsAt} < ${table.endsAt}`),
]);

export const calendarConnection = pgTable("calendar_connection", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").notNull().references(() => organization.id, { onDelete: "cascade" }),
  staffId: uuid("staff_id").notNull().references(() => staff.id, { onDelete: "cascade" }),
  provider: varchar("provider", { length: 16 }).notNull(),
  externalAccountId: text("external_account_id").notNull(),
  encryptedAccessToken: bytea("encrypted_access_token").notNull(),
  encryptedRefreshToken: bytea("encrypted_refresh_token"),
  tokenKeyVersion: integer("token_key_version").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true, mode: "date" }),
  calendarId: text("calendar_id").notNull(),
  syncToken: text("sync_token"),
  connectedAt: createdAt(),
  updatedAt: updatedAt(),
}, (table) => [
  uniqueIndex("calendar_connection_provider_account_uq").on(table.organizationId, table.provider, table.externalAccountId),
  uniqueIndex("calendar_connection_org_id_uq").on(table.organizationId, table.id),
  index("calendar_connection_staff_idx").on(table.organizationId, table.staffId),
  foreignKey({ columns: [table.organizationId, table.staffId], foreignColumns: [staff.organizationId, staff.id] }).onDelete("cascade"),
  check("calendar_connection_provider_ck", sql`${table.provider} in ('GOOGLE', 'MICROSOFT')`),
]);

export const calendarBusyInterval = pgTable("calendar_busy_interval", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").notNull().references(() => organization.id, { onDelete: "cascade" }),
  staffId: uuid("staff_id").notNull().references(() => staff.id, { onDelete: "cascade" }),
  connectionId: uuid("connection_id").references(() => calendarConnection.id, { onDelete: "cascade" }),
  externalEventId: text("external_event_id"),
  startsAt: timestamp("starts_at", { withTimezone: true, mode: "date" }).notNull(),
  endsAt: timestamp("ends_at", { withTimezone: true, mode: "date" }).notNull(),
  updatedAt: updatedAt(),
}, (table) => [
  index("calendar_busy_staff_range_idx").on(table.organizationId, table.staffId, table.startsAt, table.endsAt),
  uniqueIndex("calendar_busy_external_uq").on(table.connectionId, table.externalEventId),
  foreignKey({ columns: [table.organizationId, table.staffId], foreignColumns: [staff.organizationId, staff.id] }).onDelete("cascade"),
  foreignKey({ columns: [table.organizationId, table.connectionId], foreignColumns: [calendarConnection.organizationId, calendarConnection.id] }).onDelete("cascade"),
  check("calendar_busy_range_ck", sql`${table.startsAt} < ${table.endsAt}`),
]);

export const booking = pgTable("booking", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").notNull().references(() => organization.id, { onDelete: "restrict" }),
  serviceId: uuid("service_id").notNull().references(() => service.id, { onDelete: "restrict" }),
  staffId: uuid("staff_id").notNull().references(() => staff.id, { onDelete: "restrict" }),
  customerUserId: text("customer_user_id").references(() => user.id, { onDelete: "set null" }),
  reference: varchar("reference", { length: 32 }).notNull(),
  accessTokenHash: varchar("access_token_hash", { length: 64 }).notNull(),
  customerName: varchar("customer_name", { length: 160 }).notNull(),
  customerEmail: text("customer_email").notNull(),
  customerPhoneE164: varchar("customer_phone_e164", { length: 16 }),
  intakeAnswers: jsonb("intake_answers").$type<Record<string, string>>().notNull().default({}),
  customerTimezone: varchar("customer_timezone", { length: 64 }).notNull(),
  providerTimezone: varchar("provider_timezone", { length: 64 }).notNull(),
  startsAt: timestamp("starts_at", { withTimezone: true, mode: "date" }).notNull(),
  endsAt: timestamp("ends_at", { withTimezone: true, mode: "date" }).notNull(),
  occupiedStartsAt: timestamp("occupied_starts_at", { withTimezone: true, mode: "date" }).notNull(),
  occupiedEndsAt: timestamp("occupied_ends_at", { withTimezone: true, mode: "date" }).notNull(),
  serviceNameSnapshot: varchar("service_name_snapshot", { length: 160 }).notNull(),
  priceMinor: integer("price_minor").notNull(),
  depositAmountMinor: integer("deposit_amount_minor").notNull(),
  currency: varchar("currency", { length: 3 }).notNull(),
  status: bookingStatus("status").default("HELD").notNull(),
  depositStatus: depositStatus("deposit_status").default("PENDING").notNull(),
  holdExpiresAt: timestamp("hold_expires_at", { withTimezone: true, mode: "date" }),
  paymentIntentId: text("payment_intent_id"),
  idempotencyKey: varchar("idempotency_key", { length: 128 }).notNull(),
  cancellationReason: varchar("cancellation_reason", { length: 240 }),
  cancelledAt: timestamp("cancelled_at", { withTimezone: true, mode: "date" }),
  version: integer("version").default(1).notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (table) => [
  uniqueIndex("booking_reference_uq").on(table.reference),
  uniqueIndex("booking_org_id_uq").on(table.organizationId, table.id),
  uniqueIndex("booking_access_token_hash_uq").on(table.accessTokenHash),
  uniqueIndex("booking_org_idempotency_uq").on(table.organizationId, table.idempotencyKey),
  uniqueIndex("booking_payment_intent_uq").on(table.paymentIntentId),
  index("booking_org_start_idx").on(table.organizationId, table.startsAt),
  index("booking_staff_start_idx").on(table.organizationId, table.staffId, table.startsAt),
  foreignKey({ columns: [table.organizationId, table.serviceId], foreignColumns: [service.organizationId, service.id] }).onDelete("restrict"),
  foreignKey({ columns: [table.organizationId, table.staffId], foreignColumns: [staff.organizationId, staff.id] }).onDelete("restrict"),
  index("booking_hold_expiry_idx").on(table.holdExpiresAt).where(sql`${table.status} in ('HELD', 'PENDING_DEPOSIT')`),
  check("booking_time_range_ck", sql`${table.startsAt} < ${table.endsAt}`),
  check("booking_occupied_range_ck", sql`${table.occupiedStartsAt} < ${table.occupiedEndsAt}`),
  check("booking_money_ck", sql`${table.priceMinor} >= 0 and ${table.depositAmountMinor} between 0 and ${table.priceMinor}`),
  check("booking_phone_e164_ck", sql`${table.customerPhoneE164} is null or ${table.customerPhoneE164} ~ '^\\+[1-9][0-9]{7,14}$'`),
]);

export const calendarBookingEvent = pgTable("calendar_booking_event", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").notNull().references(() => organization.id, { onDelete: "cascade" }),
  bookingId: uuid("booking_id").notNull().references(() => booking.id, { onDelete: "cascade" }),
  connectionId: uuid("connection_id").notNull().references(() => calendarConnection.id, { onDelete: "cascade" }),
  externalEventId: text("external_event_id").notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (table) => [
  uniqueIndex("calendar_booking_connection_uq").on(table.bookingId, table.connectionId),
  uniqueIndex("calendar_booking_external_uq").on(table.connectionId, table.externalEventId),
  foreignKey({ columns: [table.organizationId, table.bookingId], foreignColumns: [booking.organizationId, booking.id] }).onDelete("cascade"),
  foreignKey({ columns: [table.organizationId, table.connectionId], foreignColumns: [calendarConnection.organizationId, calendarConnection.id] }).onDelete("cascade"),
]);

export const paymentEvent = pgTable("payment_event", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").notNull().references(() => organization.id, { onDelete: "restrict" }),
  bookingId: uuid("booking_id").notNull().references(() => booking.id, { onDelete: "restrict" }),
  provider: varchar("provider", { length: 16 }).notNull().default("STRIPE"),
  providerEventId: text("provider_event_id").notNull(),
  paymentIntentId: text("payment_intent_id").notNull(),
  eventType: varchar("event_type", { length: 100 }).notNull(),
  amountMinor: integer("amount_minor").notNull(),
  currency: varchar("currency", { length: 3 }).notNull(),
  processedAt: timestamp("processed_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
  createdAt: createdAt(),
}, (table) => [
  uniqueIndex("payment_event_provider_event_uq").on(table.provider, table.providerEventId),
  uniqueIndex("payment_event_provider_intent_type_uq").on(table.provider, table.paymentIntentId, table.eventType),
  index("payment_event_booking_idx").on(table.organizationId, table.bookingId, table.createdAt),
  foreignKey({ columns: [table.organizationId, table.bookingId], foreignColumns: [booking.organizationId, booking.id] }).onDelete("restrict"),
]);

export const reminderSchedule = pgTable("reminder_schedule", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").notNull().references(() => organization.id, { onDelete: "cascade" }),
  bookingId: uuid("booking_id").notNull().references(() => booking.id, { onDelete: "cascade" }),
  channel: varchar("channel", { length: 8 }).notNull(),
  offsetMinutes: integer("offset_minutes").notNull(),
  dueAt: timestamp("due_at", { withTimezone: true, mode: "date" }).notNull(),
  status: deliveryStatus("status").default("SCHEDULED").notNull(),
  providerMessageId: text("provider_message_id"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (table) => [
  uniqueIndex("reminder_booking_channel_offset_uq").on(table.bookingId, table.channel, table.offsetMinutes),
  index("reminder_due_idx").on(table.dueAt).where(sql`${table.status} = 'SCHEDULED'`),
  foreignKey({ columns: [table.organizationId, table.bookingId], foreignColumns: [booking.organizationId, booking.id] }).onDelete("cascade"),
  check("reminder_channel_ck", sql`${table.channel} in ('EMAIL', 'SMS')`),
  check("reminder_offset_ck", sql`${table.offsetMinutes} > 0`),
]);

export const outboxEvent = pgTable("outbox_event", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").notNull().references(() => organization.id, { onDelete: "cascade" }),
  eventName: varchar("event_name", { length: 100 }).notNull(),
  idempotencyKey: varchar("idempotency_key", { length: 160 }).notNull(),
  payload: jsonb("payload").$type<Record<string, string | number | boolean>>().notNull(),
  status: outboxStatus("status").default("PENDING").notNull(),
  attempts: integer("attempts").default(0).notNull(),
  createdAt: createdAt(),
  sentAt: timestamp("sent_at", { withTimezone: true, mode: "date" }),
}, (table) => [
  uniqueIndex("outbox_org_idempotency_uq").on(table.organizationId, table.idempotencyKey),
  index("outbox_pending_idx").on(table.organizationId, table.createdAt).where(sql`${table.status} = 'PENDING'`),
]);

export const tenantScopedTables = [
  organization,
  organizationMember,
  userWorkspaceIndex,
  invitation,
  staff,
  service,
  staffService,
  availabilityRule,
  availabilityOverride,
  calendarConnection,
  calendarBusyInterval,
  booking,
  calendarBookingEvent,
  paymentEvent,
  reminderSchedule,
  outboxEvent,
] as const;

export type OrganizationRole = (typeof memberRole.enumValues)[number];
export type BookingStatus = (typeof bookingStatus.enumValues)[number];
