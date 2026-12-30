import { pgTable, uuid, varchar, boolean, timestamp, text, integer, uniqueIndex, index, serial, numeric, decimal, jsonb } from "drizzle-orm/pg-core";
import { relations, sql } from "drizzle-orm";

// -----------------------------------------------------------------------------
// Core Tables
// -----------------------------------------------------------------------------

export const tenants = pgTable("tenants", {
  id: uuid("id").primaryKey(), // PK (matches auth.users.id of the admin in most cases)
  name: varchar("name").notNull(),
  slug: varchar("slug", { length: 255 }).unique(),
  tradingName: varchar("trading_name"),
  document: varchar("document"),
  phone: varchar("phone"),
  email: varchar("email"),
  addressLine1: varchar("address_line1"),
  addressNumber: varchar("address_number"),
  addressCity: varchar("address_city"),
  addressState: varchar("address_state", { length: 2 }),
  latitude: decimal("latitude", { precision: 10, scale: 8 }),
  longitude: decimal("longitude", { precision: 11, scale: 8 }),
  logoUrl: text("logo_url"),
  regulationNotes: text("regulation_notes"),
  pointName: varchar("point_name", { length: 50 }),
  pointsConversionReal: decimal("points_conversion_real", { precision: 10, scale: 2 }).default("1.00").notNull(),
  loyaltyGracePeriodDays: integer("loyalty_grace_period_days").default(0),
  loyaltyExpirationDays: integer("loyalty_expiration_days").default(90),
  loyaltyEnabled: boolean("loyalty_enabled").default(true).notNull(),
  cashbackEnabled: boolean("cashback_enabled").default(false).notNull(),
  businessHours: jsonb("business_hours").$type<Record<string, { active: boolean; open: string; close: string }>>(),
  socialLinks: jsonb("social_links").$type<{ instagram?: string; facebook?: string; tiktok?: string; website?: string }>(),
  isActive: boolean("is_active").default(true),
  stripeCustomerId: varchar("stripe_customer_id", { length: 255 }).unique(),
  stripeSubscriptionId: varchar("stripe_subscription_id", { length: 255 }).unique(),
  stripeSubscriptionLastEventAt: integer("stripe_subscription_last_event_at"),
  stripeBillingCachedDetails: jsonb("stripe_billing_cached_details").$type<any>(),
  stripeBillingLastSyncedAt: integer("stripe_billing_last_synced_at"),
  subscriptionStatus: varchar("subscription_status", { length: 50 }).default("trialing"),
  subscriptionPriceId: varchar("subscription_price_id", { length: 255 }),
  subscriptionCurrentPeriodEnd: timestamp("subscription_current_period_end", { withTimezone: true, mode: "string" }).default(sql`(now() + interval '14 days')`),
  cancelAtPeriodEnd: boolean("cancel_at_period_end").default(false).notNull(),
  trialOnboardingShown: boolean("trial_onboarding_shown").default(false).notNull(),
  closureScheduledAt: timestamp("closure_scheduled_at", { withTimezone: true, mode: "string" }),
  closedAt: timestamp("closed_at", { withTimezone: true, mode: "string" }),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow(),
});

export const tenantUsers = pgTable("tenant_users", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").references(() => tenants.id, { onDelete: "cascade" }),
  userId: uuid("user_id"), // FK to auth.users.id
  name: varchar("name").notNull(),
  phone: varchar("phone"),
  role: varchar("role").notNull().$type<"admin" | "operador" | "novato">(),
  isActive: boolean("is_active").default(true),
  status: varchar("status", { length: 50 }).default("active").$type<"active" | "pending" | "declined">().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow(),
  deletedAt: timestamp("deleted_at", { withTimezone: true, mode: "string" }),
});

export const invitations = pgTable("invitations", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").references(() => tenants.id, { onDelete: "cascade" }),
  email: varchar("email", { length: 255 }).notNull(),
  role: varchar("role").notNull().$type<"admin" | "operador" | "novato">(),
  token: uuid("token").defaultRandom().notNull().unique(),
  status: varchar("status", { length: 50 }).default("pending").$type<"pending" | "accepted" | "expired" | "revoked">().notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true, mode: "string" }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow(),
});

export const consumerProfiles = pgTable("consumer_profiles", {
  id: uuid("id").defaultRandom().primaryKey(),
  authUserId: uuid("auth_user_id"), // FK to auth.users.id
  document: varchar("document", { length: 14 }).notNull().unique(),
  name: varchar("name", { length: 255 }),
  phone: varchar("phone"),
  contactEmail: varchar("contact_email", { length: 255 }),
  emailVerifiedAt: timestamp("email_verified_at", { withTimezone: true, mode: "string" }),
  phoneVerifiedAt: timestamp("phone_verified_at", { withTimezone: true, mode: "string" }),
  emailOptIn: boolean("email_opt_in").default(false).notNull(),
  whatsappOptIn: boolean("whatsapp_opt_in").default(false).notNull(),
  whatsappOptInAt: timestamp("whatsapp_opt_in_at", { withTimezone: true, mode: "string" }),
  smsOptIn: boolean("sms_opt_in").default(false).notNull(),
  lgpdConsent: boolean("lgpd_consent").default(false),
  consentDate: timestamp("consent_date", { withTimezone: true, mode: "string" }),
  consentIp: varchar("consent_ip", { length: 45 }),
  consentUserAgent: text("consent_user_agent"),
  consentOperatorId: uuid("consent_operator_id"),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow(),
  deletedAt: timestamp("deleted_at", { withTimezone: true, mode: "string" }),
});

export const customers = pgTable("customers", {
  id: serial("id").primaryKey(),
  tenantId: uuid("tenant_id").references(() => tenants.id, { onDelete: "cascade" }),
  consumerProfileId: uuid("consumer_profile_id").notNull().references(() => consumerProfiles.id),
  // Preenchido = o cliente autorizou esta loja a usar o número. Ver whatsapp-cliente.service.ts.
  whatsappPhone: varchar("whatsapp_phone", { length: 20 }),
  whatsappOptInAt: timestamp("whatsapp_opt_in_at", { withTimezone: true, mode: "string" }),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow(),
  deletedAt: timestamp("deleted_at", { withTimezone: true, mode: "string" }),
}, (t) => ({
  unqTenantConsumer: uniqueIndex("idx_customers_tenant_consumer_unique").on(t.tenantId, t.consumerProfileId).where(sql`deleted_at IS NULL`),
  idxTenantCreated: index("idx_customers_tenant_created").on(t.tenantId, t.createdAt),
}));

// -----------------------------------------------------------------------------
// Relations
// -----------------------------------------------------------------------------

export const tenantsRelations = relations(tenants, ({ many }) => ({
  users: many(tenantUsers),
  customers: many(customers),
  invitations: many(invitations),
}));

export const tenantUsersRelations = relations(tenantUsers, ({ one }) => ({
  tenant: one(tenants, {
    fields: [tenantUsers.tenantId],
    references: [tenants.id],
  }),
}));

export const invitationsRelations = relations(invitations, ({ one }) => ({
  tenant: one(tenants, {
    fields: [invitations.tenantId],
    references: [tenants.id],
  }),
}));

export const customersRelations = relations(customers, ({ one, many }) => ({
  tenant: one(tenants, {
    fields: [customers.tenantId],
    references: [tenants.id],
  }),
  consumerProfile: one(consumerProfiles, {
    fields: [customers.consumerProfileId],
    references: [consumerProfiles.id],
  }),
  transactions: many(transactions),
}));

export const transactions = pgTable("transactions", {
  id: serial("id").primaryKey(),
  customerId: integer("customer_id").references(() => customers.id, { onDelete: "cascade" }),
  amountSpent: numeric("amount_spent").notNull(),
  pointsEarned: integer("points_earned").notNull(),
  remainingPoints: integer("remaining_points").notNull().default(0),
  source: varchar("source", { length: 40 }).default("purchase").notNull(), // 'purchase' | 'bonus_email' | 'bonus_phone' | 'bonus_review' | 'manual'
  availableAt: timestamp("available_at", { withTimezone: true, mode: "string" }),
  expiresAt: timestamp("expires_at", { withTimezone: true, mode: "string" }),
  externalOrderRef: varchar("external_order_ref", { length: 120 }),
  operatorId: uuid("operator_id"),
  tenantId: uuid("tenant_id").references(() => tenants.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow(),
}, (t) => ({
  idxTenantCreated: index("idx_transactions_tenant_created").on(t.tenantId, t.createdAt),
}));

export const transactionsRelations = relations(transactions, ({ one }) => ({
  customer: one(customers, {
    fields: [transactions.customerId],
    references: [customers.id],
  }),
  tenant: one(tenants, {
    fields: [transactions.tenantId],
    references: [tenants.id],
  }),
}));

export const rewards = pgTable("rewards", {
  id: serial("id").primaryKey(),
  name: varchar("name").notNull(),
  description: text("description"),
  imageUrl: text("image_url"),
  pointsCost: integer("points_cost").notNull(),
  isActive: boolean("is_active").default(true),
  tenantId: uuid("tenant_id").references(() => tenants.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow(),
  deletedAt: timestamp("deleted_at", { withTimezone: true, mode: "string" }),
});

export const redemptions = pgTable("redemptions", {
  id: serial("id").primaryKey(),
  customerId: integer("customer_id").references(() => customers.id, { onDelete: "cascade" }),
  rewardId: integer("reward_id").references(() => rewards.id),
  pointsSpent: integer("points_spent").notNull(),
  operatorId: uuid("operator_id"),
  tenantId: uuid("tenant_id").references(() => tenants.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow(),
}, (t) => ({
  idxTenantCreated: index("idx_redemptions_tenant_created").on(t.tenantId, t.createdAt),
}));

export const rewardsRelations = relations(rewards, ({ one }) => ({
  tenant: one(tenants, {
    fields: [rewards.tenantId],
    references: [tenants.id],
  }),
}));

export const redemptionsRelations = relations(redemptions, ({ one, many }) => ({
  customer: one(customers, {
    fields: [redemptions.customerId],
    references: [customers.id],
  }),
  reward: one(rewards, {
    fields: [redemptions.rewardId],
    references: [rewards.id],
  }),
  tenant: one(tenants, {
    fields: [redemptions.tenantId],
    references: [tenants.id],
  }),
  items: many(redemptionItems),
}));

export const redemptionItems = pgTable("redemption_items", {
  id: serial("id").primaryKey(),
  redemptionId: integer("redemption_id").notNull().references(() => redemptions.id, { onDelete: "cascade" }),
  transactionId: integer("transaction_id").notNull().references(() => transactions.id, { onDelete: "cascade" }),
  pointsDeducted: integer("points_deducted").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
});

export const redemptionItemsRelations = relations(redemptionItems, ({ one }) => ({
  redemption: one(redemptions, {
    fields: [redemptionItems.redemptionId],
    references: [redemptions.id],
  }),
  transaction: one(transactions, {
    fields: [redemptionItems.transactionId],
    references: [transactions.id],
  }),
}));

// -----------------------------------------------------------------------------
// System & Audit
// -----------------------------------------------------------------------------

export const auditLogs = pgTable("audit_logs", {
  id: serial("id").primaryKey(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  operatorId: uuid("operator_id"), // Quem realizou a acao (auth.users.id ou tenant_users.id dependendo do contexto)
  action: varchar("action").notNull(),
  entityType: varchar("entity_type"),
  entityId: varchar("entity_id"),
  metadata: text("metadata"), // JSON stringified para comportar o diff/contexto
  status: varchar("status").default("SUCESSO").notNull(), // SUCESSO ou FALHA
  ipAddress: varchar("ip_address"),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
}, (t) => ({
  idxTenantCreated: index("idx_audit_logs_tenant_created").on(t.tenantId, t.createdAt),
}));

export const auditLogsRelations = relations(auditLogs, ({ one }) => ({
  tenant: one(tenants, {
    fields: [auditLogs.tenantId],
    references: [tenants.id],
  }),
}));

export const expirations = pgTable("expirations", {
  id: serial("id").primaryKey(),
  customerId: integer("customer_id").notNull().references(() => customers.id, { onDelete: "cascade" }),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  pointsExpired: integer("points_expired").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
}, (t) => ({
  idxTenantCreated: index("idx_expirations_tenant_created").on(t.tenantId, t.createdAt),
}));

export const expirationItems = pgTable("expiration_items", {
  id: serial("id").primaryKey(),
  expirationId: integer("expiration_id").notNull().references(() => expirations.id, { onDelete: "cascade" }),
  transactionId: integer("transaction_id").notNull().references(() => transactions.id, { onDelete: "cascade" }),
  pointsDeducted: integer("points_deducted").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
});

export const expirationsRelations = relations(expirations, ({ one, many }) => ({
  customer: one(customers, {
    fields: [expirations.customerId],
    references: [customers.id],
  }),
  tenant: one(tenants, {
    fields: [expirations.tenantId],
    references: [tenants.id],
  }),
  items: many(expirationItems),
}));

export const expirationItemsRelations = relations(expirationItems, ({ one }) => ({
  expiration: one(expirations, {
    fields: [expirationItems.expirationId],
    references: [expirations.id],
  }),
  transaction: one(transactions, {
    fields: [expirationItems.transactionId],
    references: [transactions.id],
  }),
}));

export const stripeWebhookEvents = pgTable("stripe_webhook_events", {
  id: varchar("id", { length: 255 }).primaryKey(),
  processedAt: timestamp("processed_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
});

export const stripeInvoices = pgTable("stripe_invoices", {
  id: varchar("id", { length: 255 }).primaryKey(), // matches Stripe invoice ID, e.g. "in_..."
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  amount: integer("amount").notNull(),
  status: varchar("status", { length: 50 }).notNull(),
  pdfUrl: text("pdf_url"),
  receiptUrl: text("receipt_url"),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
});

export const stripeInvoicesRelations = relations(stripeInvoices, ({ one }) => ({
  tenant: one(tenants, {
    fields: [stripeInvoices.tenantId],
    references: [tenants.id],
  }),
}));

// -----------------------------------------------------------------------------
// Notifications System (B2B Settings, Campaigns & B2C Inbox / Preferences)
// -----------------------------------------------------------------------------

export const tenantNotificationSettings = pgTable("tenant_notification_settings", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").notNull().unique().references(() => tenants.id, { onDelete: "cascade" }),
  pointsEarnedEnabled: boolean("points_earned_enabled").default(true).notNull(),
  pointsEarnedEmail: boolean("points_earned_email").default(true).notNull(),
  pointsEarnedTitle: varchar("points_earned_title", { length: 160 }).default("Você ganhou {{pontos}} {{moeda}}!").notNull(),
  pointsEarnedBody: text("points_earned_body").default("Olá {{nome}}! Sua compra em {{restaurante}} rendeu {{pontos}} {{moeda}}. Saldo disponível: {{saldo}} {{moeda}}.").notNull(),
  rewardUnlockedEnabled: boolean("reward_unlocked_enabled").default(true).notNull(),
  rewardUnlockedEmail: boolean("reward_unlocked_email").default(true).notNull(),
  rewardUnlockedTitle: varchar("reward_unlocked_title", { length: 160 }).default("Prêmio desbloqueado em {{restaurante}}!").notNull(),
  rewardUnlockedBody: text("reward_unlocked_body").default("Parabéns {{nome}}! Você já tem {{moeda}} suficientes para resgatar: {{premio}}.").notNull(),
  rewardRedeemedEnabled: boolean("reward_redeemed_enabled").default(true).notNull(),
  rewardRedeemedEmail: boolean("reward_redeemed_email").default(true).notNull(),
  rewardRedeemedTitle: varchar("reward_redeemed_title", { length: 160 }).default("Resgate confirmado: {{premio}}").notNull(),
  rewardRedeemedBody: text("reward_redeemed_body").default("Olá {{nome}}, seu resgate de {{premio}} ({{pontos}} {{moeda}}) em {{restaurante}} foi confirmado!").notNull(),
  pointsExpiringEnabled: boolean("points_expiring_enabled").default(true).notNull(),
  pointsExpiringEmail: boolean("points_expiring_email").default(true).notNull(),
  pointsExpiringDaysBefore: integer("points_expiring_days_before").default(7).notNull(),
  pointsExpiringTitle: varchar("points_expiring_title", { length: 160 }).default("Seus {{moeda}} estão quase vencendo!").notNull(),
  pointsExpiringBody: text("points_expiring_body").default("Atenção {{nome}}! Você tem {{pontos}} {{moeda}} em {{restaurante}} que expiram nos próximos {{dias}} dias.").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow(),
});

export const consumerNotificationPreferences = pgTable("consumer_notification_preferences", {
  id: uuid("id").defaultRandom().primaryKey(),
  consumerProfileId: uuid("consumer_profile_id").notNull().unique().references(() => consumerProfiles.id, { onDelete: "cascade" }),
  inAppEnabled: boolean("in_app_enabled").default(true).notNull(),
  emailPointsEarned: boolean("email_points_earned").default(true).notNull(),
  emailRewardUnlocked: boolean("email_reward_unlocked").default(true).notNull(),
  emailRewardRedeemed: boolean("email_reward_redeemed").default(true).notNull(),
  emailPointsExpiring: boolean("email_points_expiring").default(true).notNull(),
  emailPromotions: boolean("email_promotions").default(true).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow(),
});

export const notificationCampaigns = pgTable("notification_campaigns", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  createdBy: uuid("created_by"),
  title: varchar("title", { length: 160 }).notNull(),
  message: text("message").notNull(),
  segment: varchar("segment", { length: 40 }).notNull().$type<"all" | "with_points" | "active_30d" | "inactive_30d">(),
  sendEmail: boolean("send_email").default(false).notNull(),
  ctaLabel: varchar("cta_label", { length: 80 }),
  recipientsCount: integer("recipients_count").default(0).notNull(),
  inAppSentCount: integer("in_app_sent_count").default(0).notNull(),
  emailSentCount: integer("email_sent_count").default(0).notNull(),
  status: varchar("status", { length: 30 }).default("sent").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
}, (t) => ({
  idxTenantCreated: index("idx_notification_campaigns_tenant_created").on(t.tenantId, t.createdAt),
}));

export const notifications = pgTable("notifications", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  consumerProfileId: uuid("consumer_profile_id").notNull().references(() => consumerProfiles.id, { onDelete: "cascade" }),
  campaignId: uuid("campaign_id").references(() => notificationCampaigns.id, { onDelete: "set null" }),
  type: varchar("type", { length: 40 }).notNull().$type<
    | "POINTS_EARNED"
    | "REWARD_UNLOCKED"
    | "REWARD_REDEEMED"
    | "POINTS_EXPIRING"
    | "CUSTOM_CAMPAIGN"
    | "CASHBACK_EARNED"
    | "CASHBACK_REDEEMED"
    | "CASHBACK_EXPIRING"
    | "CASHBACK_REVERSED"
  >(),
  title: varchar("title", { length: 200 }).notNull(),
  body: text("body").notNull(),
  metadata: jsonb("metadata").$type<{
    tenantSlug?: string | null;
    tenantName?: string | null;
    tenantLogo?: string | null;
    points?: number;
    rewardName?: string;
    ctaLabel?: string | null;
    amountCents?: number;
    balanceCents?: number;
  }>(),
  dedupeKey: varchar("dedupe_key", { length: 160 }),
  isRead: boolean("is_read").default(false).notNull(),
  readAt: timestamp("read_at", { withTimezone: true, mode: "string" }),
  emailSent: boolean("email_sent").default(false).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
}, (t) => ({
  idxConsumerCreated: index("idx_notifications_consumer_created").on(t.consumerProfileId, t.createdAt),
  idxConsumerUnread: index("idx_notifications_consumer_unread").on(t.consumerProfileId, t.isRead),
  idxTenantCreated: index("idx_notifications_tenant_created").on(t.tenantId, t.createdAt),
  unqConsumerDedupe: uniqueIndex("idx_notifications_consumer_dedupe_unique")
    .on(t.consumerProfileId, t.dedupeKey)
    .where(sql`dedupe_key IS NOT NULL`),
}));

export const tenantNotificationSettingsRelations = relations(tenantNotificationSettings, ({ one }) => ({
  tenant: one(tenants, {
    fields: [tenantNotificationSettings.tenantId],
    references: [tenants.id],
  }),
}));

export const consumerNotificationPreferencesRelations = relations(consumerNotificationPreferences, ({ one }) => ({
  consumerProfile: one(consumerProfiles, {
    fields: [consumerNotificationPreferences.consumerProfileId],
    references: [consumerProfiles.id],
  }),
}));

export const notificationCampaignsRelations = relations(notificationCampaigns, ({ one, many }) => ({
  tenant: one(tenants, {
    fields: [notificationCampaigns.tenantId],
    references: [tenants.id],
  }),
  notifications: many(notifications),
}));

export const notificationsRelations = relations(notifications, ({ one }) => ({
  tenant: one(tenants, {
    fields: [notifications.tenantId],
    references: [tenants.id],
  }),
  consumerProfile: one(consumerProfiles, {
    fields: [notifications.consumerProfileId],
    references: [consumerProfiles.id],
  }),
  campaign: one(notificationCampaigns, {
    fields: [notifications.campaignId],
    references: [notificationCampaigns.id],
  }),
}));

// -----------------------------------------------------------------------------
// Lead Capture, Configurable Bonus Points & QR/NFC Reviews (Migration 0008)
// -----------------------------------------------------------------------------

export const tenantBonusSettings = pgTable("tenant_bonus_settings", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").notNull().unique().references(() => tenants.id, { onDelete: "cascade" }),
  emailCaptureEnabled: boolean("email_capture_enabled").default(false).notNull(),
  emailCaptureBonusPoints: integer("email_capture_bonus_points").default(10).notNull(),
  phoneCaptureEnabled: boolean("phone_capture_enabled").default(false).notNull(),
  phoneCaptureBonusPoints: integer("phone_capture_bonus_points").default(10).notNull(),
  reviewCaptureEnabled: boolean("review_capture_enabled").default(false).notNull(),
  reviewCaptureBonusPoints: integer("review_capture_bonus_points").default(5).notNull(),
  reviewCooldownDays: integer("review_cooldown_days").default(30).notNull(),
  requirePurchaseBeforeBonus: boolean("require_purchase_before_bonus").default(false).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow(),
});

export const customerBonusClaims = pgTable("customer_bonus_claims", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  customerId: integer("customer_id").notNull().references(() => customers.id, { onDelete: "cascade" }),
  consumerProfileId: uuid("consumer_profile_id").notNull().references(() => consumerProfiles.id, { onDelete: "cascade" }),
  bonusType: varchar("bonus_type", { length: 40 }).notNull(), // 'email_verified' | 'phone_verified' | 'review_submitted'
  pointsAwarded: integer("points_awarded").notNull(),
  transactionId: integer("transaction_id").references(() => transactions.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
}, (t) => ({
  idxClaimsOnce: uniqueIndex("idx_customer_bonus_claims_once")
    .on(t.tenantId, t.consumerProfileId, t.bonusType)
    .where(sql`bonus_type IN ('email_verified', 'phone_verified')`),
  idxClaimsLookup: index("idx_customer_bonus_claims_lookup").on(t.tenantId, t.consumerProfileId, t.createdAt),
}));

export const contactVerifications = pgTable("contact_verifications", {
  id: uuid("id").defaultRandom().primaryKey(),
  consumerProfileId: uuid("consumer_profile_id").notNull().references(() => consumerProfiles.id, { onDelete: "cascade" }),
  tenantId: uuid("tenant_id").references(() => tenants.id, { onDelete: "set null" }),
  channel: varchar("channel", { length: 20 }).notNull(), // 'email'
  targetValue: varchar("target_value", { length: 255 }).notNull(),
  codeHash: varchar("code_hash", { length: 128 }).notNull(),
  attempts: integer("attempts").default(0).notNull(),
  maxAttempts: integer("max_attempts").default(5).notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true, mode: "string" }).notNull(),
  consumedAt: timestamp("consumed_at", { withTimezone: true, mode: "string" }),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
}, (t) => ({
  idxContactVerifTarget: index("idx_contact_verifications_target").on(t.consumerProfileId, t.targetValue, t.createdAt),
}));

export const consumerSignupRequests = pgTable("consumer_signup_requests", {
  id: uuid("id").defaultRandom().primaryKey(),
  document: varchar("document", { length: 14 }).notNull(),
  name: varchar("name", { length: 255 }).notNull(),
  email: varchar("email", { length: 255 }).notNull(),
  emailCodeHash: varchar("email_code_hash", { length: 128 }).notNull(),
  emailAttempts: integer("email_attempts").default(0).notNull(),
  emailVerifiedAt: timestamp("email_verified_at", { withTimezone: true, mode: "string" }),
  counterCodeHash: varchar("counter_code_hash", { length: 128 }),
  counterAttempts: integer("counter_attempts").default(0).notNull(),
  counterConfirmedAt: timestamp("counter_confirmed_at", { withTimezone: true, mode: "string" }),
  counterConfirmedTenantId: uuid("counter_confirmed_tenant_id").references(() => tenants.id, { onDelete: "set null" }),
  counterConfirmedBy: uuid("counter_confirmed_by"),
  consentIp: varchar("consent_ip", { length: 45 }),
  consentUserAgent: text("consent_user_agent"),
  expiresAt: timestamp("expires_at", { withTimezone: true, mode: "string" }).notNull(),
  consumedAt: timestamp("consumed_at", { withTimezone: true, mode: "string" }),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
}, (t) => ({
  idxSignupRequestsDocument: index("idx_consumer_signup_requests_document").on(t.document, t.createdAt),
  idxSignupRequestsEmail: index("idx_consumer_signup_requests_email").on(t.email, t.createdAt),
}));

export const tenantReviews = pgTable("tenant_reviews", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  customerId: integer("customer_id").references(() => customers.id, { onDelete: "set null" }),
  consumerProfileId: uuid("consumer_profile_id").notNull().references(() => consumerProfiles.id, { onDelete: "cascade" }),
  rating: integer("rating").notNull(),
  comment: text("comment"),
  source: varchar("source", { length: 30 }).default("qr_nfc").notNull(), // 'qr_nfc' | 'web'
  bonusPointsAwarded: integer("bonus_points_awarded").default(0).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
}, (t) => ({
  idxReviewsTenantCreated: index("idx_tenant_reviews_tenant_created").on(t.tenantId, t.createdAt),
  idxReviewsTenantConsumer: index("idx_tenant_reviews_tenant_consumer").on(t.tenantId, t.consumerProfileId, t.createdAt),
}));

export const tenantBonusSettingsRelations = relations(tenantBonusSettings, ({ one }) => ({
  tenant: one(tenants, {
    fields: [tenantBonusSettings.tenantId],
    references: [tenants.id],
  }),
}));

export const customerBonusClaimsRelations = relations(customerBonusClaims, ({ one }) => ({
  tenant: one(tenants, {
    fields: [customerBonusClaims.tenantId],
    references: [tenants.id],
  }),
  customer: one(customers, {
    fields: [customerBonusClaims.customerId],
    references: [customers.id],
  }),
  consumerProfile: one(consumerProfiles, {
    fields: [customerBonusClaims.consumerProfileId],
    references: [consumerProfiles.id],
  }),
}));

export const tenantReviewsRelations = relations(tenantReviews, ({ one }) => ({
  tenant: one(tenants, {
    fields: [tenantReviews.tenantId],
    references: [tenants.id],
  }),
  consumerProfile: one(consumerProfiles, {
    fields: [tenantReviews.consumerProfileId],
    references: [consumerProfiles.id],
  }),
}));

// -----------------------------------------------------------------------------
// Notification Outbox Multi-Canal (Migration 0009)
// -----------------------------------------------------------------------------

export const notificationOutbox = pgTable("notification_outbox", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  consumerProfileId: uuid("consumer_profile_id").notNull().references(() => consumerProfiles.id, { onDelete: "cascade" }),
  campaignId: uuid("campaign_id").references(() => notificationCampaigns.id, { onDelete: "set null" }),
  notificationId: uuid("notification_id").references(() => notifications.id, { onDelete: "set null" }),
  channel: varchar("channel", { length: 20 }).notNull(), // 'email' | 'whatsapp' | 'sms'
  recipientAddress: varchar("recipient_address", { length: 255 }).notNull(),
  subject: varchar("subject", { length: 200 }),
  payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
  status: varchar("status", { length: 20 }).default("pending").notNull(), // 'pending' | 'processing' | 'sent' | 'dead_letter'
  attempts: integer("attempts").default(0).notNull(),
  maxAttempts: integer("max_attempts").default(4).notNull(),
  nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  lockedAt: timestamp("locked_at", { withTimezone: true, mode: "string" }),
  sentAt: timestamp("sent_at", { withTimezone: true, mode: "string" }),
  providerMessageId: varchar("provider_message_id", { length: 160 }),
  lastError: text("last_error"),
  dedupeKey: varchar("dedupe_key", { length: 180 }),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
}, (t) => ({
  idxOutboxPending: index("idx_notification_outbox_pending").on(t.status, t.nextAttemptAt),
  idxOutboxTenantCreated: index("idx_notification_outbox_tenant_created").on(t.tenantId, t.createdAt),
  idxOutboxDedupeUnique: uniqueIndex("idx_notification_outbox_dedupe_unique")
    .on(t.dedupeKey)
    .where(sql`dedupe_key IS NOT NULL`),
}));

export const notificationOutboxRelations = relations(notificationOutbox, ({ one }) => ({
  tenant: one(tenants, {
    fields: [notificationOutbox.tenantId],
    references: [tenants.id],
  }),
  consumerProfile: one(consumerProfiles, {
    fields: [notificationOutbox.consumerProfileId],
    references: [consumerProfiles.id],
  }),
  campaign: one(notificationCampaigns, {
    fields: [notificationOutbox.campaignId],
    references: [notificationCampaigns.id],
  }),
  notification: one(notifications, {
    fields: [notificationOutbox.notificationId],
    references: [notifications.id],
  }),
}));

// -----------------------------------------------------------------------------
// Closed-Loop Cashback Module (Migration 0011)
// -----------------------------------------------------------------------------

export const tenantCashbackSettings = pgTable("tenant_cashback_settings", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").notNull().unique().references(() => tenants.id, { onDelete: "cascade" }),
  rateBps: integer("rate_bps").default(500).notNull(),
  minPurchaseCents: integer("min_purchase_cents").default(0).notNull(),
  gracePeriodDays: integer("grace_period_days").default(0).notNull(),
  expirationDays: integer("expiration_days").default(45).notNull(),
  minRedemptionCents: integer("min_redemption_cents").default(100).notNull(),
  minOrderForRedemptionCents: integer("min_order_for_redemption_cents").default(0).notNull(),
  maxRedemptionPercentBps: integer("max_redemption_percent_bps").default(3000).notNull(),
  earnOnRedemptionOrder: varchar("earn_on_redemption_order", { length: 20 })
    .default("net_paid_only")
    .$type<"net_paid_only" | "none">()
    .notNull(),
  hybridEarnMode: varchar("hybrid_earn_mode", { length: 30 })
    .default("both")
    .$type<"both" | "choose_at_checkout">()
    .notNull(),
  allowCombinedRedemption: boolean("allow_combined_redemption").default(false).notNull(),
  requirePinAboveCents: integer("require_pin_above_cents"),
  expiringReminderDays: integer("expiring_reminder_days").default(7).notNull(),
  regulationNotes: text("regulation_notes"),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
});

export const cashbackLots = pgTable("cashback_lots", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  customerId: integer("customer_id").notNull().references(() => customers.id, { onDelete: "cascade" }),
  source: varchar("source", { length: 30 }).default("purchase").notNull(),
  grossOrderCents: integer("gross_order_cents").default(0).notNull(),
  netOrderCents: integer("net_order_cents").default(0).notNull(),
  rateBpsApplied: integer("rate_bps_applied").default(0).notNull(),
  amountCents: integer("amount_cents").notNull(),
  remainingCents: integer("remaining_cents").notNull(),
  status: varchar("status", { length: 20 })
    .default("active")
    .$type<"active" | "consumed" | "expired" | "reversed">()
    .notNull(),
  availableAt: timestamp("available_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true, mode: "string" }).notNull(),
  externalOrderRef: varchar("external_order_ref", { length: 120 }),
  idempotencyKey: varchar("idempotency_key", { length: 120 }),
  operatorId: uuid("operator_id"),
  metadata: jsonb("metadata").$type<Record<string, unknown>>(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
}, (t) => ({
  idxCashbackLotsFifo: index("idx_cashback_lots_fifo").on(t.tenantId, t.customerId, t.status, t.expiresAt),
  idxCashbackLotsTenantCreated: index("idx_cashback_lots_tenant_created").on(t.tenantId, t.createdAt),
  unqCashbackLotsIdempotency: uniqueIndex("idx_cashback_lots_tenant_idempotency_unique")
    .on(t.tenantId, t.idempotencyKey)
    .where(sql`idempotency_key IS NOT NULL`),
}));

export const cashbackRedemptions = pgTable("cashback_redemptions", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  customerId: integer("customer_id").notNull().references(() => customers.id, { onDelete: "cascade" }),
  grossOrderCents: integer("gross_order_cents").notNull(),
  redeemedCents: integer("redeemed_cents").notNull(),
  netPaidCents: integer("net_paid_cents").notNull(),
  status: varchar("status", { length: 20 })
    .default("completed")
    .$type<"completed" | "reversed">()
    .notNull(),
  externalOrderRef: varchar("external_order_ref", { length: 120 }),
  idempotencyKey: varchar("idempotency_key", { length: 120 }),
  operatorId: uuid("operator_id"),
  pinVerified: boolean("pin_verified").default(false).notNull(),
  reversedAt: timestamp("reversed_at", { withTimezone: true, mode: "string" }),
  reversalReason: text("reversal_reason"),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
}, (t) => ({
  idxCashbackRedemptionsTenantCreated: index("idx_cashback_redemptions_tenant_created").on(t.tenantId, t.createdAt),
  idxCashbackRedemptionsCustomer: index("idx_cashback_redemptions_customer").on(t.tenantId, t.customerId, t.createdAt),
  unqCashbackRedemptionsIdempotency: uniqueIndex("idx_cashback_redemptions_tenant_idempotency_unique")
    .on(t.tenantId, t.idempotencyKey)
    .where(sql`idempotency_key IS NOT NULL`),
}));

export const cashbackRedemptionItems = pgTable("cashback_redemption_items", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  redemptionId: uuid("redemption_id").notNull().references(() => cashbackRedemptions.id, { onDelete: "cascade" }),
  lotId: uuid("lot_id").notNull().references(() => cashbackLots.id, { onDelete: "restrict" }),
  deductedCents: integer("deducted_cents").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
}, (t) => ({
  idxCashbackRedemptionItemsRedemption: index("idx_cashback_redemption_items_redemption").on(t.redemptionId),
  idxCashbackRedemptionItemsLot: index("idx_cashback_redemption_items_lot").on(t.lotId),
}));

export const cashbackLedger = pgTable("cashback_ledger", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  customerId: integer("customer_id").notNull().references(() => customers.id, { onDelete: "cascade" }),
  entryType: varchar("entry_type", { length: 40 })
    .$type<
      | "CREDIT_EARN"
      | "DEBIT_REDEMPTION"
      | "DEBIT_EXPIRATION"
      | "DEBIT_REVERSAL_CLAWBACK"
      | "CREDIT_REVERSAL_RESTORE"
      | "CREDIT_MANUAL_ADJUST"
      | "DEBIT_MANUAL_ADJUST"
    >()
    .notNull(),
  deltaCents: integer("delta_cents").notNull(),
  balanceAfterCents: integer("balance_after_cents").notNull(),
  lotId: uuid("lot_id").references(() => cashbackLots.id, { onDelete: "set null" }),
  redemptionId: uuid("redemption_id").references(() => cashbackRedemptions.id, { onDelete: "set null" }),
  reason: text("reason"),
  operatorId: uuid("operator_id"),
  idempotencyKey: varchar("idempotency_key", { length: 120 }),
  metadata: jsonb("metadata").$type<Record<string, unknown>>(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
}, (t) => ({
  idxCashbackLedgerTenantCustomerCreated: index("idx_cashback_ledger_tenant_customer_created").on(t.tenantId, t.customerId, t.createdAt),
  idxCashbackLedgerTenantCreated: index("idx_cashback_ledger_tenant_created").on(t.tenantId, t.createdAt),
  unqCashbackLedgerIdempotency: uniqueIndex("idx_cashback_ledger_tenant_idempotency_unique")
    .on(t.tenantId, t.idempotencyKey)
    .where(sql`idempotency_key IS NOT NULL`),
}));

export const tenantCashbackSettingsRelations = relations(tenantCashbackSettings, ({ one }) => ({
  tenant: one(tenants, {
    fields: [tenantCashbackSettings.tenantId],
    references: [tenants.id],
  }),
}));

export const cashbackLotsRelations = relations(cashbackLots, ({ one, many }) => ({
  tenant: one(tenants, {
    fields: [cashbackLots.tenantId],
    references: [tenants.id],
  }),
  customer: one(customers, {
    fields: [cashbackLots.customerId],
    references: [customers.id],
  }),
  redemptionItems: many(cashbackRedemptionItems),
}));

export const cashbackRedemptionsRelations = relations(cashbackRedemptions, ({ one, many }) => ({
  tenant: one(tenants, {
    fields: [cashbackRedemptions.tenantId],
    references: [tenants.id],
  }),
  customer: one(customers, {
    fields: [cashbackRedemptions.customerId],
    references: [customers.id],
  }),
  items: many(cashbackRedemptionItems),
}));

export const cashbackRedemptionItemsRelations = relations(cashbackRedemptionItems, ({ one }) => ({
  tenant: one(tenants, {
    fields: [cashbackRedemptionItems.tenantId],
    references: [tenants.id],
  }),
  redemption: one(cashbackRedemptions, {
    fields: [cashbackRedemptionItems.redemptionId],
    references: [cashbackRedemptions.id],
  }),
  lot: one(cashbackLots, {
    fields: [cashbackRedemptionItems.lotId],
    references: [cashbackLots.id],
  }),
}));

export const cashbackLedgerRelations = relations(cashbackLedger, ({ one }) => ({
  tenant: one(tenants, {
    fields: [cashbackLedger.tenantId],
    references: [tenants.id],
  }),
  customer: one(customers, {
    fields: [cashbackLedger.customerId],
    references: [customers.id],
  }),
  lot: one(cashbackLots, {
    fields: [cashbackLedger.lotId],
    references: [cashbackLots.id],
  }),
  redemption: one(cashbackRedemptions, {
    fields: [cashbackLedger.redemptionId],
    references: [cashbackRedemptions.id],
  }),
}));

