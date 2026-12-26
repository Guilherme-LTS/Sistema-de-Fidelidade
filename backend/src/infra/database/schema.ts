import { pgTable, uuid, varchar, boolean, timestamp, text, integer, bigint, smallint, uniqueIndex, index, serial, numeric, decimal, jsonb, primaryKey } from "drizzle-orm/pg-core";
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
  pdvEnabled: boolean("pdv_enabled").default(false).notNull(),
  defaultServiceFeeBps: integer("default_service_fee_bps").default(1000).notNull(),
  pastDueSince: timestamp("past_due_since", { withTimezone: true, mode: "string" }),
  fiscalRegime: varchar("fiscal_regime", { length: 30 }),
  organizationId: uuid("organization_id"),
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
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow(),
});

export const tenantUsers = pgTable("tenant_users", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").references(() => tenants.id, { onDelete: "cascade" }),
  userId: uuid("user_id"), // FK to auth.users.id
  name: varchar("name").notNull(),
  phone: varchar("phone"),
  role: varchar("role").notNull().$type<"admin" | "gerente" | "operador" | "garcom" | "cozinha" | "novato">(),
  pinHash: varchar("pin_hash", { length: 255 }),
  maxDiscountBps: integer("max_discount_bps").default(0).notNull(),
  permissions: jsonb("permissions").$type<Record<string, boolean> | null>(),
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
  role: varchar("role").notNull().$type<"admin" | "gerente" | "operador" | "garcom" | "cozinha" | "novato">(),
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
  amountSpentCents: integer("amount_spent_cents"),
  pointsEarned: integer("points_earned").notNull(),
  remainingPoints: integer("remaining_points").notNull().default(0),
  source: varchar("source", { length: 40 }).default("purchase").notNull(), // 'purchase' | 'bonus_email' | 'bonus_phone' | 'bonus_review' | 'manual'
  status: varchar("status", { length: 20 }).default("active").$type<"active" | "reversed">().notNull(),
  reversedAt: timestamp("reversed_at", { withTimezone: true, mode: "string" }),
  reversalReason: text("reversal_reason"),
  availableAt: timestamp("available_at", { withTimezone: true, mode: "string" }),
  expiresAt: timestamp("expires_at", { withTimezone: true, mode: "string" }),
  externalOrderRef: varchar("external_order_ref", { length: 120 }),
  idempotencyKey: varchar("idempotency_key", { length: 120 }),
  operatorId: uuid("operator_id"),
  tenantId: uuid("tenant_id").references(() => tenants.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow(),
}, (t) => ({
  idxTenantCreated: index("idx_transactions_tenant_created").on(t.tenantId, t.createdAt),
  idxTenantExtRef: index("idx_transactions_tenant_ext_ref")
    .on(t.tenantId, t.externalOrderRef)
    .where(sql`external_order_ref IS NOT NULL`),
  unqTenantIdemp: uniqueIndex("idx_transactions_tenant_idemp_unique")
    .on(t.tenantId, t.idempotencyKey)
    .where(sql`idempotency_key IS NOT NULL`),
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

// -----------------------------------------------------------------------------
// PDV Foundation, Multi-Item Billing & Entitlements (Migration 0012)
// -----------------------------------------------------------------------------

export const tenantSubscriptionItems = pgTable("tenant_subscription_items", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  stripeSubscriptionItemId: varchar("stripe_subscription_item_id", { length: 255 }).notNull().unique(),
  stripePriceId: varchar("stripe_price_id", { length: 255 }).notNull(),
  catalogKey: varchar("catalog_key", { length: 60 }).notNull(),
  itemType: varchar("item_type", { length: 30 })
    .$type<"base_plan" | "addon_fiscal" | "addon_terminal" | "other">()
    .notNull(),
  quantity: integer("quantity").default(1).notNull(),
  interval: varchar("interval", { length: 20 }).default("month").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
}, (t) => ({
  idxTenant: index("idx_tenant_subscription_items_tenant").on(t.tenantId),
}));

export const tenantEntitlements = pgTable("tenant_entitlements", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  featureKey: varchar("feature_key", { length: 60 }).notNull(),
  status: varchar("status", { length: 20 })
    .$type<"active" | "trialing" | "grace_period" | "suspended" | "canceled">()
    .notNull(),
  stripeSubscriptionItemId: varchar("stripe_subscription_item_id", { length: 255 }),
  stripePriceId: varchar("stripe_price_id", { length: 255 }),
  quotaJson: jsonb("quota_json").$type<Record<string, unknown>>().default({}).notNull(),
  validUntil: timestamp("valid_until", { withTimezone: true, mode: "string" }),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
}, (t) => ({
  unqTenantFeature: uniqueIndex("tenant_entitlements_tenant_id_feature_key_key").on(t.tenantId, t.featureKey),
  idxTenant: index("idx_tenant_entitlements_tenant").on(t.tenantId),
}));

export const tenantFeatureTrials = pgTable("tenant_feature_trials", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  featureCode: varchar("feature_code", { length: 60 }).notNull(),
  startsAt: timestamp("starts_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  endsAt: timestamp("ends_at", { withTimezone: true, mode: "string" }).notNull(),
  convertedAt: timestamp("converted_at", { withTimezone: true, mode: "string" }),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
}, (t) => ({
  unqTenantFeatureCode: uniqueIndex("tenant_feature_trials_tenant_id_feature_code_key").on(t.tenantId, t.featureCode),
  idxTenant: index("idx_tenant_feature_trials_tenant").on(t.tenantId),
}));

export const idempotencyRecords = pgTable("idempotency_records", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  key: varchar("key", { length: 120 }).notNull(),
  requestHash: varchar("request_hash", { length: 64 }).notNull(),
  responseStatus: integer("response_status").notNull(),
  responseBody: jsonb("response_body").$type<Record<string, unknown>>().notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true, mode: "string" }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
}, (t) => ({
  unqTenantKey: uniqueIndex("idempotency_records_tenant_id_key_key").on(t.tenantId, t.key),
  idxExpiresAt: index("idx_idempotency_records_expires_at").on(t.expiresAt),
}));

export const tenantSubscriptionItemsRelations = relations(tenantSubscriptionItems, ({ one }) => ({
  tenant: one(tenants, { fields: [tenantSubscriptionItems.tenantId], references: [tenants.id] }),
}));

export const tenantEntitlementsRelations = relations(tenantEntitlements, ({ one }) => ({
  tenant: one(tenants, { fields: [tenantEntitlements.tenantId], references: [tenants.id] }),
}));

export const tenantFeatureTrialsRelations = relations(tenantFeatureTrials, ({ one }) => ({
  tenant: one(tenants, { fields: [tenantFeatureTrials.tenantId], references: [tenants.id] }),
}));

export const idempotencyRecordsRelations = relations(idempotencyRecords, ({ one }) => ({
  tenant: one(tenants, { fields: [idempotencyRecords.tenantId], references: [tenants.id] }),
}));

// -----------------------------------------------------------------------------
// Pontus PDV Core Tables (Migration 0013 - 21 tables)
// -----------------------------------------------------------------------------

export const posTerminals = pgTable("pos_terminals", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  code: varchar("code", { length: 30 }).notNull(),
  name: varchar("name", { length: 80 }).notNull(),
  terminalType: varchar("terminal_type", { length: 20 })
    .default("counter")
    .$type<"counter" | "waiter_mobile" | "kds_screen" | "totem">()
    .notNull(),
  deviceFingerprint: varchar("device_fingerprint", { length: 128 }),
  printerConfig: jsonb("printer_config").$type<Record<string, unknown> | null>(),
  isActive: boolean("is_active").default(true).notNull(),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true, mode: "string" }),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  deletedAt: timestamp("deleted_at", { withTimezone: true, mode: "string" }),
}, (t) => ({
  unqTenantCodeActive: uniqueIndex("idx_pos_terminals_tenant_code_active")
    .on(t.tenantId, t.code)
    .where(sql`deleted_at IS NULL`),
}));

export const tenantSequences = pgTable("tenant_sequences", {
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  seqKey: varchar("seq_key", { length: 60 }).notNull(),
  currentValue: bigint("current_value", { mode: "number" }).default(0).notNull(),
}, (t) => ({
  pk: primaryKey({ columns: [t.tenantId, t.seqKey] }),
}));

export const kdsStations = pgTable("kds_stations", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  name: varchar("name", { length: 80 }).notNull(),
  slug: varchar("slug", { length: 60 }).notNull(),
  targetPrepSeconds: integer("target_prep_seconds").default(900).notNull(),
  alertPrepSeconds: integer("alert_prep_seconds").default(1500).notNull(),
  printerConfig: jsonb("printer_config").$type<Record<string, unknown> | null>(),
  isActive: boolean("is_active").default(true).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  deletedAt: timestamp("deleted_at", { withTimezone: true, mode: "string" }),
}, (t) => ({
  unqTenantSlugActive: uniqueIndex("idx_kds_stations_tenant_slug_active")
    .on(t.tenantId, t.slug)
    .where(sql`deleted_at IS NULL`),
}));

export const catalogCategories = pgTable("catalog_categories", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  name: varchar("name", { length: 80 }).notNull(),
  color: varchar("color", { length: 20 }),
  kdsStationId: uuid("kds_station_id").references(() => kdsStations.id, { onDelete: "set null" }),
  sortOrder: integer("sort_order").default(0).notNull(),
  isActive: boolean("is_active").default(true).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  deletedAt: timestamp("deleted_at", { withTimezone: true, mode: "string" }),
}, (t) => ({
  idxTenantSort: index("idx_catalog_categories_tenant_sort")
    .on(t.tenantId, t.sortOrder)
    .where(sql`deleted_at IS NULL`),
}));

export const catalogProducts = pgTable("catalog_products", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  categoryId: uuid("category_id").references(() => catalogCategories.id, { onDelete: "set null" }),
  sku: varchar("sku", { length: 60 }),
  barcode: varchar("barcode", { length: 60 }),
  name: varchar("name", { length: 120 }).notNull(),
  shortName: varchar("short_name", { length: 40 }),
  description: text("description"),
  imageUrl: text("image_url"),
  unit: varchar("unit", { length: 10 })
    .default("UN")
    .$type<"UN" | "KG" | "G" | "L" | "ML">()
    .notNull(),
  priceCents: integer("price_cents").notNull(),
  costCents: integer("cost_cents"),
  ncm: varchar("ncm", { length: 10 }),
  cest: varchar("cest", { length: 10 }),
  cfopDefault: varchar("cfop_default", { length: 6 }).default("5102").notNull(),
  csosnCst: varchar("csosn_cst", { length: 6 }).default("102").notNull(),
  originCode: smallint("origin_code").default(0).notNull(),
  taxRules: jsonb("tax_rules").$type<Record<string, unknown> | null>(),
  trackInventory: boolean("track_inventory").default(false).notNull(),
  stockQuantityMillis: bigint("stock_quantity_millis", { mode: "number" }).default(0).notNull(),
  minStockMillis: bigint("min_stock_millis", { mode: "number" }).default(0).notNull(),
  loyaltyEligible: boolean("loyalty_eligible").default(true).notNull(),
  isAlcoholic: boolean("is_alcoholic").default(false).notNull(),
  isActive: boolean("is_active").default(true).notNull(),
  isAvailable: boolean("is_available").default(true).notNull(),
  sortOrder: integer("sort_order").default(0).notNull(),
  version: integer("version").default(1).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  deletedAt: timestamp("deleted_at", { withTimezone: true, mode: "string" }),
}, (t) => ({
  unqTenantBarcodeActive: uniqueIndex("idx_catalog_products_tenant_barcode_active")
    .on(t.tenantId, t.barcode)
    .where(sql`barcode IS NOT NULL AND deleted_at IS NULL`),
  unqTenantSkuActive: uniqueIndex("idx_catalog_products_tenant_sku_active")
    .on(t.tenantId, t.sku)
    .where(sql`sku IS NOT NULL AND deleted_at IS NULL`),
  idxTenantCategory: index("idx_catalog_products_tenant_category")
    .on(t.tenantId, t.categoryId, t.sortOrder)
    .where(sql`deleted_at IS NULL`),
}));

export const catalogModifierGroups = pgTable("catalog_modifier_groups", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  name: varchar("name", { length: 80 }).notNull(),
  minSelect: integer("min_select").default(0).notNull(),
  maxSelect: integer("max_select").default(1).notNull(),
  allowRepeat: boolean("allow_repeat").default(false).notNull(),
  isActive: boolean("is_active").default(true).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  deletedAt: timestamp("deleted_at", { withTimezone: true, mode: "string" }),
});

export const catalogModifierOptions = pgTable("catalog_modifier_options", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  groupId: uuid("group_id").notNull().references(() => catalogModifierGroups.id, { onDelete: "cascade" }),
  name: varchar("name", { length: 80 }).notNull(),
  priceDeltaCents: integer("price_delta_cents").default(0).notNull(),
  linkedProductId: uuid("linked_product_id").references(() => catalogProducts.id, { onDelete: "set null" }),
  isActive: boolean("is_active").default(true).notNull(),
  isAvailable: boolean("is_available").default(true).notNull(),
  sortOrder: integer("sort_order").default(0).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
}, (t) => ({
  idxGroup: index("idx_catalog_modifier_options_group").on(t.groupId, t.sortOrder),
}));

export const catalogProductModifierGroups = pgTable("catalog_product_modifier_groups", {
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  productId: uuid("product_id").notNull().references(() => catalogProducts.id, { onDelete: "cascade" }),
  modifierGroupId: uuid("modifier_group_id").notNull().references(() => catalogModifierGroups.id, { onDelete: "cascade" }),
  sortOrder: integer("sort_order").default(0).notNull(),
}, (t) => ({
  pk: primaryKey({ columns: [t.productId, t.modifierGroupId] }),
}));

export const diningAreas = pgTable("dining_areas", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  name: varchar("name", { length: 80 }).notNull(),
  sortOrder: integer("sort_order").default(0).notNull(),
  isActive: boolean("is_active").default(true).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  deletedAt: timestamp("deleted_at", { withTimezone: true, mode: "string" }),
});

export const diningTables = pgTable("dining_tables", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  areaId: uuid("area_id").references(() => diningAreas.id, { onDelete: "set null" }),
  code: varchar("code", { length: 20 }).notNull(),
  label: varchar("label", { length: 60 }),
  capacity: integer("capacity").default(4).notNull(),
  status: varchar("status", { length: 20 })
    .default("free")
    .$type<"free" | "occupied" | "bill_requested" | "reserved" | "blocked">()
    .notNull(),
  currentOrderId: uuid("current_order_id"),
  posX: integer("pos_x").default(0).notNull(),
  posY: integer("pos_y").default(0).notNull(),
  version: integer("version").default(1).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  deletedAt: timestamp("deleted_at", { withTimezone: true, mode: "string" }),
}, (t) => ({
  unqTenantCodeActive: uniqueIndex("idx_dining_tables_tenant_code_active")
    .on(t.tenantId, t.code)
    .where(sql`deleted_at IS NULL`),
}));

export const cashShifts = pgTable("cash_shifts", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  terminalId: uuid("terminal_id").notNull().references(() => posTerminals.id, { onDelete: "restrict" }),
  openedBy: uuid("opened_by").notNull(),
  closedBy: uuid("closed_by"),
  status: varchar("status", { length: 20 })
    .default("open")
    .$type<"open" | "closing" | "closed">()
    .notNull(),
  openingFloatCents: integer("opening_float_cents").notNull(),
  expectedCashCents: integer("expected_cash_cents").default(0).notNull(),
  countedCashCents: integer("counted_cash_cents"),
  varianceCents: integer("variance_cents"),
  closingTotalsByMethod: jsonb("closing_totals_by_method").$type<Record<string, number> | null>(),
  closingDeclaredByMethod: jsonb("closing_declared_by_method").$type<Record<string, number> | null>(),
  bleedAlertLimitCents: integer("bleed_alert_limit_cents"),
  notes: text("notes"),
  version: integer("version").default(1).notNull(),
  openedAt: timestamp("opened_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  closedAt: timestamp("closed_at", { withTimezone: true, mode: "string" }),
}, (t) => ({
  unqOneOpenPerTerminal: uniqueIndex("idx_cash_shifts_one_open_per_terminal")
    .on(t.tenantId, t.terminalId)
    .where(sql`status IN ('open', 'closing')`),
  idxTenantOpened: index("idx_cash_shifts_tenant_opened").on(t.tenantId, t.openedAt),
}));

export const orders = pgTable("orders", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  orderNumber: integer("order_number").notNull(),
  channel: varchar("channel", { length: 20 })
    .$type<"counter" | "table" | "comanda" | "takeout" | "delivery">()
    .notNull(),
  tableId: uuid("table_id").references(() => diningTables.id, { onDelete: "set null" }),
  comandaCode: varchar("comanda_code", { length: 30 }),
  guestCount: smallint("guest_count").default(1).notNull(),
  customerLabel: varchar("customer_label", { length: 80 }),
  deliveryInfo: jsonb("delivery_info").$type<Record<string, unknown> | null>(),
  terminalId: uuid("terminal_id").references(() => posTerminals.id, { onDelete: "set null" }),
  cashShiftId: uuid("cash_shift_id").references(() => cashShifts.id, { onDelete: "set null" }),
  customerId: integer("customer_id").references(() => customers.id, { onDelete: "set null" }),
  customerDocumentSnapshot: varchar("customer_document_snapshot", { length: 14 }),
  customerNameSnapshot: varchar("customer_name_snapshot", { length: 120 }),
  status: varchar("status", { length: 20 })
    .default("open")
    .$type<"open" | "partially_paid" | "paid" | "canceled" | "refunded">()
    .notNull(),
  deliveryStatus: varchar("delivery_status", { length: 30 }),
  subtotalCents: integer("subtotal_cents").default(0).notNull(),
  discountCents: integer("discount_cents").default(0).notNull(),
  discountReason: text("discount_reason"),
  discountApprovedBy: uuid("discount_approved_by"),
  serviceFeeBps: integer("service_fee_bps").default(0).notNull(),
  serviceFeeCents: integer("service_fee_cents").default(0).notNull(),
  deliveryFeeCents: integer("delivery_fee_cents").default(0).notNull(),
  totalCents: integer("total_cents").default(0).notNull(),
  paidCents: integer("paid_cents").default(0).notNull(),
  changeCents: integer("change_cents").default(0).notNull(),
  eligibleLoyaltyCents: integer("eligible_loyalty_cents").default(0).notNull(),
  loyaltyPointsTxId: integer("loyalty_points_tx_id").references(() => transactions.id, { onDelete: "set null" }),
  cashbackLotId: uuid("cashback_lot_id").references(() => cashbackLots.id, { onDelete: "set null" }),
  cashbackRedemptionId: uuid("cashback_redemption_id").references(() => cashbackRedemptions.id, { onDelete: "set null" }),
  notes: text("notes"),
  openedBy: uuid("opened_by").notNull(),
  closedBy: uuid("closed_by"),
  canceledBy: uuid("canceled_by"),
  cancelReason: text("cancel_reason"),
  idempotencyKey: varchar("idempotency_key", { length: 120 }),
  version: integer("version").default(1).notNull(),
  preBillPrintCount: integer("pre_bill_print_count").default(0).notNull(),
  openedAt: timestamp("opened_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  closedAt: timestamp("closed_at", { withTimezone: true, mode: "string" }),
  canceledAt: timestamp("canceled_at", { withTimezone: true, mode: "string" }),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
}, (t) => ({
  unqTenantIdemp: uniqueIndex("idx_orders_tenant_idemp_unique")
    .on(t.tenantId, t.idempotencyKey)
    .where(sql`idempotency_key IS NOT NULL`),
  unqTenantOpenComanda: uniqueIndex("idx_orders_tenant_open_comanda_unique")
    .on(t.tenantId, t.comandaCode)
    .where(sql`comanda_code IS NOT NULL AND status IN ('open', 'partially_paid')`),
  idxTenantStatusOpened: index("idx_orders_tenant_status_opened").on(t.tenantId, t.status, t.openedAt),
  idxTenantTableStatus: index("idx_orders_tenant_table_status")
    .on(t.tenantId, t.tableId, t.status)
    .where(sql`table_id IS NOT NULL`),
}));

export const inventoryMovements = pgTable("inventory_movements", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  productId: uuid("product_id").notNull().references(() => catalogProducts.id, { onDelete: "restrict" }),
  orderId: uuid("order_id"),
  deltaMillis: bigint("delta_millis", { mode: "number" }).notNull(),
  balanceAfterMillis: bigint("balance_after_millis", { mode: "number" }).notNull(),
  reason: varchar("reason", { length: 30 })
    .$type<"sale" | "sale_reversal" | "restock" | "waste" | "audit_adjust">()
    .notNull(),
  operatorId: uuid("operator_id"),
  notes: text("notes"),
  idempotencyKey: varchar("idempotency_key", { length: 120 }),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
}, (t) => ({
  unqTenantIdemp: uniqueIndex("idx_inventory_movements_tenant_idemp_unique")
    .on(t.tenantId, t.idempotencyKey)
    .where(sql`idempotency_key IS NOT NULL`),
  idxTenantProductCreated: index("idx_inventory_movements_tenant_product_created").on(t.tenantId, t.productId, t.createdAt),
}));

export const orderItems = pgTable("order_items", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  orderId: uuid("order_id").notNull().references(() => orders.id, { onDelete: "cascade" }),
  productId: uuid("product_id").references(() => catalogProducts.id, { onDelete: "set null" }),
  kdsStationId: uuid("kds_station_id").references(() => kdsStations.id, { onDelete: "set null" }),
  productNameSnapshot: varchar("product_name_snapshot", { length: 120 }).notNull(),
  skuSnapshot: varchar("sku_snapshot", { length: 60 }),
  ncmSnapshot: varchar("ncm_snapshot", { length: 10 }),
  cfopSnapshot: varchar("cfop_snapshot", { length: 6 }),
  csosnSnapshot: varchar("csosn_snapshot", { length: 6 }),
  unitSnapshot: varchar("unit_snapshot", { length: 10 }).default("UN").notNull(),
  unitPriceCents: integer("unit_price_cents").notNull(),
  quantityMillis: integer("quantity_millis").notNull(),
  modifiersTotalCents: integer("modifiers_total_cents").default(0).notNull(),
  discountCents: integer("discount_cents").default(0).notNull(),
  lineTotalCents: integer("line_total_cents").notNull(),
  loyaltyEligible: boolean("loyalty_eligible").default(true).notNull(),
  isAlcoholic: boolean("is_alcoholic").default(false).notNull(),
  notes: text("notes"),
  seatLabel: varchar("seat_label", { length: 20 }),
  kdsStatus: varchar("kds_status", { length: 20 })
    .default("pending")
    .$type<"pending" | "sent" | "preparing" | "ready" | "served" | "canceled">()
    .notNull(),
  wasProduced: boolean("was_produced").default(false).notNull(),
  addedBy: uuid("added_by").notNull(),
  canceledBy: uuid("canceled_by"),
  cancelReason: text("cancel_reason"),
  canceledAt: timestamp("canceled_at", { withTimezone: true, mode: "string" }),
  idempotencyKey: varchar("idempotency_key", { length: 120 }),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  sentToKdsAt: timestamp("sent_to_kds_at", { withTimezone: true, mode: "string" }),
  readyAt: timestamp("ready_at", { withTimezone: true, mode: "string" }),
}, (t) => ({
  idxOrder: index("idx_order_items_order").on(t.orderId),
  unqTenantIdemp: uniqueIndex("idx_order_items_tenant_idemp_unique")
    .on(t.tenantId, t.idempotencyKey)
    .where(sql`idempotency_key IS NOT NULL`),
}));

export const orderItemModifiers = pgTable("order_item_modifiers", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  orderItemId: uuid("order_item_id").notNull().references(() => orderItems.id, { onDelete: "cascade" }),
  modifierOptionId: uuid("modifier_option_id"),
  nameSnapshot: varchar("name_snapshot", { length: 80 }).notNull(),
  priceDeltaCents: integer("price_delta_cents").default(0).notNull(),
  quantity: integer("quantity").default(1).notNull(),
}, (t) => ({
  idxItem: index("idx_order_item_modifiers_item").on(t.orderItemId),
}));

export const orderEvents = pgTable("order_events", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  orderId: uuid("order_id").notNull().references(() => orders.id, { onDelete: "cascade" }),
  eventType: varchar("event_type", { length: 40 }).notNull(),
  actorId: uuid("actor_id").notNull(),
  supervisorId: uuid("supervisor_id"),
  terminalId: uuid("terminal_id"),
  payload: jsonb("payload").$type<Record<string, unknown> | null>(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
}, (t) => ({
  idxOrderCreated: index("idx_order_events_order_created").on(t.orderId, t.createdAt),
}));

export const salePayments = pgTable("sale_payments", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  orderId: uuid("order_id").notNull().references(() => orders.id, { onDelete: "restrict" }),
  cashShiftId: uuid("cash_shift_id").notNull().references(() => cashShifts.id, { onDelete: "restrict" }),
  method: varchar("method", { length: 30 })
    .$type<
      | "cash"
      | "pix_static"
      | "pix_dynamic"
      | "credit_card"
      | "debit_card"
      | "voucher_meal"
      | "cashback"
      | "store_credit"
      | "other"
    >()
    .notNull(),
  status: varchar("status", { length: 20 })
    .default("captured")
    .$type<"pending" | "authorized" | "captured" | "failed" | "voided" | "refunded">()
    .notNull(),
  amountCents: integer("amount_cents").notNull(),
  tenderedCents: integer("tendered_cents").notNull(),
  changeCents: integer("change_cents").notNull(),
  fiscalTreatment: varchar("fiscal_treatment", { length: 20 })
    .default("payment")
    .$type<"payment" | "discount">()
    .notNull(),
  cardBrand: varchar("card_brand", { length: 30 }),
  installments: integer("installments").default(1).notNull(),
  nsu: varchar("nsu", { length: 60 }),
  authCode: varchar("auth_code", { length: 60 }),
  acquirer: varchar("acquirer", { length: 40 }),
  providerRef: varchar("provider_ref", { length: 120 }),
  cashbackRedemptionId: uuid("cashback_redemption_id").references(() => cashbackRedemptions.id, { onDelete: "set null" }),
  operatorId: uuid("operator_id").notNull(),
  idempotencyKey: varchar("idempotency_key", { length: 120 }),
  paidAt: timestamp("paid_at", { withTimezone: true, mode: "string" }),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
}, (t) => ({
  unqTenantIdemp: uniqueIndex("idx_sale_payments_tenant_idemp_unique")
    .on(t.tenantId, t.idempotencyKey)
    .where(sql`idempotency_key IS NOT NULL`),
  idxOrder: index("idx_sale_payments_order").on(t.orderId),
  idxShift: index("idx_sale_payments_shift").on(t.cashShiftId),
}));

export const saleRefunds = pgTable("sale_refunds", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  orderId: uuid("order_id").notNull().references(() => orders.id, { onDelete: "restrict" }),
  paymentId: uuid("payment_id").notNull().references(() => salePayments.id, { onDelete: "restrict" }),
  cashShiftId: uuid("cash_shift_id").references(() => cashShifts.id, { onDelete: "set null" }),
  amountCents: integer("amount_cents").notNull(),
  refundMethod: varchar("refund_method", { length: 30 }).notNull(),
  status: varchar("status", { length: 20 })
    .default("completed")
    .$type<"pending" | "completed" | "failed" | "manual_required">()
    .notNull(),
  reason: text("reason").notNull(),
  providerRefundRef: varchar("provider_refund_ref", { length: 120 }),
  operatorId: uuid("operator_id").notNull(),
  supervisorId: uuid("supervisor_id").notNull(),
  idempotencyKey: varchar("idempotency_key", { length: 120 }),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  completedAt: timestamp("completed_at", { withTimezone: true, mode: "string" }),
}, (t) => ({
  unqTenantIdemp: uniqueIndex("idx_sale_refunds_tenant_idemp_unique")
    .on(t.tenantId, t.idempotencyKey)
    .where(sql`idempotency_key IS NOT NULL`),
  idxOrder: index("idx_sale_refunds_order").on(t.orderId),
}));

export const cashMovements = pgTable("cash_movements", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  cashShiftId: uuid("cash_shift_id").notNull().references(() => cashShifts.id, { onDelete: "restrict" }),
  orderId: uuid("order_id"),
  paymentId: uuid("payment_id"),
  refundId: uuid("refund_id"),
  type: varchar("type", { length: 30 })
    .$type<
      | "opening_float"
      | "sale_cash_in"
      | "change_out"
      | "supply_in"
      | "bleed_out"
      | "expense_out"
      | "refund_cash_out"
      | "closing_variance"
    >()
    .notNull(),
  amountCents: integer("amount_cents").notNull(),
  balanceAfterCents: integer("balance_after_cents").notNull(),
  reason: text("reason"),
  operatorId: uuid("operator_id").notNull(),
  supervisorId: uuid("supervisor_id"),
  idempotencyKey: varchar("idempotency_key", { length: 120 }),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
}, (t) => ({
  unqTenantIdemp: uniqueIndex("idx_cash_movements_tenant_idemp_unique")
    .on(t.tenantId, t.idempotencyKey)
    .where(sql`idempotency_key IS NOT NULL`),
  idxShiftCreated: index("idx_cash_movements_shift_created").on(t.cashShiftId, t.createdAt),
}));

export const kdsTickets = pgTable("kds_tickets", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  orderId: uuid("order_id").notNull().references(() => orders.id, { onDelete: "restrict" }),
  stationId: uuid("station_id").notNull().references(() => kdsStations.id, { onDelete: "restrict" }),
  orderNumberSnapshot: integer("order_number_snapshot").notNull(),
  channelSnapshot: varchar("channel_snapshot", { length: 20 }).notNull(),
  tableLabelSnapshot: varchar("table_label_snapshot", { length: 40 }),
  customerLabelSnapshot: varchar("customer_label_snapshot", { length: 80 }),
  status: varchar("status", { length: 20 })
    .default("queued")
    .$type<"queued" | "in_progress" | "ready" | "bumped" | "canceled">()
    .notNull(),
  priority: smallint("priority").default(0).notNull(),
  version: integer("version").default(1).notNull(),
  firedAt: timestamp("fired_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  startedAt: timestamp("started_at", { withTimezone: true, mode: "string" }),
  readyAt: timestamp("ready_at", { withTimezone: true, mode: "string" }),
  bumpedAt: timestamp("bumped_at", { withTimezone: true, mode: "string" }),
}, (t) => ({
  idxStationStatusFired: index("idx_kds_tickets_station_status_fired").on(t.tenantId, t.stationId, t.status, t.firedAt),
}));

export const kdsTicketItems = pgTable("kds_ticket_items", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  ticketId: uuid("ticket_id").notNull().references(() => kdsTickets.id, { onDelete: "cascade" }),
  orderItemId: uuid("order_item_id").notNull().references(() => orderItems.id, { onDelete: "cascade" }),
  status: varchar("status", { length: 20 })
    .default("queued")
    .$type<"queued" | "in_progress" | "ready" | "bumped" | "canceled">()
    .notNull(),
}, (t) => ({
  idxTicket: index("idx_kds_ticket_items_ticket").on(t.ticketId),
}));

// PDV Relations
export const posTerminalsRelations = relations(posTerminals, ({ one, many }) => ({
  tenant: one(tenants, { fields: [posTerminals.tenantId], references: [tenants.id] }),
  cashShifts: many(cashShifts),
}));

export const kdsStationsRelations = relations(kdsStations, ({ one, many }) => ({
  tenant: one(tenants, { fields: [kdsStations.tenantId], references: [tenants.id] }),
  categories: many(catalogCategories),
  tickets: many(kdsTickets),
}));

export const catalogCategoriesRelations = relations(catalogCategories, ({ one, many }) => ({
  tenant: one(tenants, { fields: [catalogCategories.tenantId], references: [tenants.id] }),
  kdsStation: one(kdsStations, { fields: [catalogCategories.kdsStationId], references: [kdsStations.id] }),
  products: many(catalogProducts),
}));

export const catalogProductsRelations = relations(catalogProducts, ({ one, many }) => ({
  tenant: one(tenants, { fields: [catalogProducts.tenantId], references: [tenants.id] }),
  category: one(catalogCategories, { fields: [catalogProducts.categoryId], references: [catalogCategories.id] }),
  modifierGroups: many(catalogProductModifierGroups),
  inventoryMovements: many(inventoryMovements),
}));

export const catalogModifierGroupsRelations = relations(catalogModifierGroups, ({ one, many }) => ({
  tenant: one(tenants, { fields: [catalogModifierGroups.tenantId], references: [tenants.id] }),
  options: many(catalogModifierOptions),
  products: many(catalogProductModifierGroups),
}));

export const catalogModifierOptionsRelations = relations(catalogModifierOptions, ({ one }) => ({
  tenant: one(tenants, { fields: [catalogModifierOptions.tenantId], references: [tenants.id] }),
  group: one(catalogModifierGroups, { fields: [catalogModifierOptions.groupId], references: [catalogModifierGroups.id] }),
  linkedProduct: one(catalogProducts, { fields: [catalogModifierOptions.linkedProductId], references: [catalogProducts.id] }),
}));

export const catalogProductModifierGroupsRelations = relations(catalogProductModifierGroups, ({ one }) => ({
  tenant: one(tenants, { fields: [catalogProductModifierGroups.tenantId], references: [tenants.id] }),
  product: one(catalogProducts, { fields: [catalogProductModifierGroups.productId], references: [catalogProducts.id] }),
  modifierGroup: one(catalogModifierGroups, { fields: [catalogProductModifierGroups.modifierGroupId], references: [catalogModifierGroups.id] }),
}));

export const diningAreasRelations = relations(diningAreas, ({ one, many }) => ({
  tenant: one(tenants, { fields: [diningAreas.tenantId], references: [tenants.id] }),
  tables: many(diningTables),
}));

export const diningTablesRelations = relations(diningTables, ({ one, many }) => ({
  tenant: one(tenants, { fields: [diningTables.tenantId], references: [tenants.id] }),
  area: one(diningAreas, { fields: [diningTables.areaId], references: [diningAreas.id] }),
  orders: many(orders),
}));

export const cashShiftsRelations = relations(cashShifts, ({ one, many }) => ({
  tenant: one(tenants, { fields: [cashShifts.tenantId], references: [tenants.id] }),
  terminal: one(posTerminals, { fields: [cashShifts.terminalId], references: [posTerminals.id] }),
  movements: many(cashMovements),
  orders: many(orders),
  payments: many(salePayments),
}));

export const ordersRelations = relations(orders, ({ one, many }) => ({
  tenant: one(tenants, { fields: [orders.tenantId], references: [tenants.id] }),
  table: one(diningTables, { fields: [orders.tableId], references: [diningTables.id] }),
  terminal: one(posTerminals, { fields: [orders.terminalId], references: [posTerminals.id] }),
  cashShift: one(cashShifts, { fields: [orders.cashShiftId], references: [cashShifts.id] }),
  customer: one(customers, { fields: [orders.customerId], references: [customers.id] }),
  loyaltyPointsTx: one(transactions, { fields: [orders.loyaltyPointsTxId], references: [transactions.id] }),
  cashbackLot: one(cashbackLots, { fields: [orders.cashbackLotId], references: [cashbackLots.id] }),
  cashbackRedemption: one(cashbackRedemptions, { fields: [orders.cashbackRedemptionId], references: [cashbackRedemptions.id] }),
  items: many(orderItems),
  events: many(orderEvents),
  payments: many(salePayments),
  refunds: many(saleRefunds),
  kdsTickets: many(kdsTickets),
}));

export const orderItemsRelations = relations(orderItems, ({ one, many }) => ({
  tenant: one(tenants, { fields: [orderItems.tenantId], references: [tenants.id] }),
  order: one(orders, { fields: [orderItems.orderId], references: [orders.id] }),
  product: one(catalogProducts, { fields: [orderItems.productId], references: [catalogProducts.id] }),
  kdsStation: one(kdsStations, { fields: [orderItems.kdsStationId], references: [kdsStations.id] }),
  modifiers: many(orderItemModifiers),
}));

export const orderItemModifiersRelations = relations(orderItemModifiers, ({ one }) => ({
  tenant: one(tenants, { fields: [orderItemModifiers.tenantId], references: [tenants.id] }),
  orderItem: one(orderItems, { fields: [orderItemModifiers.orderItemId], references: [orderItems.id] }),
}));

export const orderEventsRelations = relations(orderEvents, ({ one }) => ({
  tenant: one(tenants, { fields: [orderEvents.tenantId], references: [tenants.id] }),
  order: one(orders, { fields: [orderEvents.orderId], references: [orders.id] }),
}));

export const salePaymentsRelations = relations(salePayments, ({ one, many }) => ({
  tenant: one(tenants, { fields: [salePayments.tenantId], references: [tenants.id] }),
  order: one(orders, { fields: [salePayments.orderId], references: [orders.id] }),
  cashShift: one(cashShifts, { fields: [salePayments.cashShiftId], references: [cashShifts.id] }),
  cashbackRedemption: one(cashbackRedemptions, { fields: [salePayments.cashbackRedemptionId], references: [cashbackRedemptions.id] }),
  refunds: many(saleRefunds),
}));

export const saleRefundsRelations = relations(saleRefunds, ({ one }) => ({
  tenant: one(tenants, { fields: [saleRefunds.tenantId], references: [tenants.id] }),
  order: one(orders, { fields: [saleRefunds.orderId], references: [orders.id] }),
  payment: one(salePayments, { fields: [saleRefunds.paymentId], references: [salePayments.id] }),
  cashShift: one(cashShifts, { fields: [saleRefunds.cashShiftId], references: [cashShifts.id] }),
}));

export const cashMovementsRelations = relations(cashMovements, ({ one }) => ({
  tenant: one(tenants, { fields: [cashMovements.tenantId], references: [tenants.id] }),
  cashShift: one(cashShifts, { fields: [cashMovements.cashShiftId], references: [cashShifts.id] }),
}));

export const inventoryMovementsRelations = relations(inventoryMovements, ({ one }) => ({
  tenant: one(tenants, { fields: [inventoryMovements.tenantId], references: [tenants.id] }),
  product: one(catalogProducts, { fields: [inventoryMovements.productId], references: [catalogProducts.id] }),
}));

export const kdsTicketsRelations = relations(kdsTickets, ({ one, many }) => ({
  tenant: one(tenants, { fields: [kdsTickets.tenantId], references: [tenants.id] }),
  order: one(orders, { fields: [kdsTickets.orderId], references: [orders.id] }),
  station: one(kdsStations, { fields: [kdsTickets.stationId], references: [kdsStations.id] }),
  items: many(kdsTicketItems),
}));

export const kdsTicketItemsRelations = relations(kdsTicketItems, ({ one }) => ({
  tenant: one(tenants, { fields: [kdsTicketItems.tenantId], references: [tenants.id] }),
  ticket: one(kdsTickets, { fields: [kdsTicketItems.ticketId], references: [kdsTickets.id] }),
  orderItem: one(orderItems, { fields: [kdsTicketItems.orderItemId], references: [orderItems.id] }),
}));

