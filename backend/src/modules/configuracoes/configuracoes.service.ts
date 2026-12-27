import { eq, and } from "drizzle-orm";
import { db } from "../../infra/database/db.js";
import { tenants, tenantUsers } from "../../infra/database/schema.js";
import { AppError, NotFoundError } from "../../shared/errors/app-error.js";
import { logAuditEvent } from "../../shared/audit.service.js";
import { planLimitService } from "../billing/plan-limit.service.js";

type RestauranteInput = {
  name: string;
  tradingName?: string;
  document?: string;
  phone?: string;
  email?: string;
  addressLine1?: string;
  addressNumber?: string;
  addressCity?: string;
  addressState?: string;
  latitude?: string | number;
  longitude?: string | number;
  logoUrl?: string | null;
  businessHours?: Record<string, { active: boolean; open: string; close: string }>;
  socialLinks?: { instagram?: string | null; facebook?: string | null; tiktok?: string | null; website?: string | null } | null;
};

type FidelidadeInput = {
  carenciaPontos: number;
  expiracaoPontos: number;
  pointsConversionReal: number;
  regulationNotes?: string;
  pointName?: string | null;
};

export class ConfiguracoesService {
  async getRestaurante(tenantId: string) {
    const tenant = await db.query.tenants.findFirst({
      where: eq(tenants.id, tenantId),
    });
    if (!tenant) throw new NotFoundError("Estabelecimento não encontrado.");
    
    // Ensure we always return an object even if it's null in DB
    const businessHours = tenant.businessHours || {
      monday: { active: false, open: "08:00", close: "18:00" },
      tuesday: { active: false, open: "08:00", close: "18:00" },
      wednesday: { active: false, open: "08:00", close: "18:00" },
      thursday: { active: false, open: "08:00", close: "18:00" },
      friday: { active: false, open: "08:00", close: "18:00" },
      saturday: { active: false, open: "08:00", close: "18:00" },
      sunday: { active: false, open: "08:00", close: "18:00" },
    };

    const {
      stripeCustomerId: _stripeCustomerId,
      stripeSubscriptionId: _stripeSubscriptionId,
      stripeBillingCachedDetails: _stripeBillingCachedDetails,
      stripeSubscriptionLastEventAt: _stripeSubscriptionLastEventAt,
      pastDueSince: _pastDueSince,
      ...safeTenant
    } = tenant;

    return { ...safeTenant, businessHours };
  }

  async updateRestaurante(tenantId: string, input: RestauranteInput, operatorId?: string, ipAddress?: string) {
    const normalizedSocialLinks =
      input.socialLinks === null
        ? null
        : input.socialLinks
          ? {
              instagram: input.socialLinks.instagram ?? undefined,
              facebook: input.socialLinks.facebook ?? undefined,
              tiktok: input.socialLinks.tiktok ?? undefined,
              website: input.socialLinks.website ?? undefined,
            }
          : undefined;

    const [tenant] = await db.update(tenants)
      .set({
        name: input.name,
        tradingName: input.tradingName,
        document: input.document,
        phone: input.phone,
        email: input.email,
        addressLine1: input.addressLine1,
        addressNumber: input.addressNumber,
        addressCity: input.addressCity,
        addressState: input.addressState,
        logoUrl: input.logoUrl,
        latitude: input.latitude !== undefined && input.latitude !== "" ? String(input.latitude) : undefined,
        longitude: input.longitude !== undefined && input.longitude !== "" ? String(input.longitude) : undefined,
        businessHours: input.businessHours,
        socialLinks: normalizedSocialLinks,
        updatedAt: new Date().toISOString(),
      })
      .where(eq(tenants.id, tenantId))
      .returning();
      
    if (!tenant) throw new NotFoundError("Estabelecimento não encontrado.");

    await logAuditEvent({
      tenantId,
      operatorId,
      action: 'UPDATE_CONFIG',
      entityType: 'TENANT_CONFIG',
      entityId: tenantId,
      metadata: { action: 'UPDATE_RESTAURANTE', changes: input },
      ipAddress
    });

    return tenant;
  }

  async getFidelidade(tenantId: string) {
    const tenant = await db.query.tenants.findFirst({
      where: eq(tenants.id, tenantId),
      columns: {
        loyaltyGracePeriodDays: true,
        loyaltyExpirationDays: true,
        pointsConversionReal: true,
        regulationNotes: true,
        pointName: true,
      }
    });

    if (!tenant) throw new NotFoundError("Estabelecimento não encontrado.");

    return {
      carenciaPontos: tenant.loyaltyGracePeriodDays || 0,
      expiracaoPontos: tenant.loyaltyExpirationDays || 90,
      pointsConversionReal: tenant.pointsConversionReal ? Number(tenant.pointsConversionReal) : 1.00,
      regulationNotes: tenant.regulationNotes || "",
      pointName: tenant.pointName || null,
    };
  }

  async updateFidelidade(tenantId: string, input: FidelidadeInput, operatorId?: string, ipAddress?: string) {
    const currentConfig = await db.query.tenants.findFirst({
      where: eq(tenants.id, tenantId),
      columns: {
        loyaltyGracePeriodDays: true,
        loyaltyExpirationDays: true,
        pointsConversionReal: true,
        regulationNotes: true,
        pointName: true,
      }
    });

    const previousConversion = currentConfig?.pointsConversionReal ? Number(currentConfig.pointsConversionReal) : 1.00;
    const cleanPointName = input.pointName?.trim() ? input.pointName.trim() : null;

    const [tenant] = await db.update(tenants)
      .set({
        loyaltyGracePeriodDays: input.carenciaPontos,
        loyaltyExpirationDays: input.expiracaoPontos,
        pointsConversionReal: input.pointsConversionReal.toString(),
        regulationNotes: input.regulationNotes || null,
        pointName: cleanPointName,
        updatedAt: new Date().toISOString(),
      })
      .where(eq(tenants.id, tenantId))
      .returning();

    if (!tenant) throw new NotFoundError("Estabelecimento não encontrado.");

    const conversionChanged = previousConversion !== input.pointsConversionReal;
    const metadata: any = { 
      action: 'UPDATE_FIDELIDADE', 
      changes: { ...input, pointName: cleanPointName },
      previous: {
        carenciaPontos: currentConfig?.loyaltyGracePeriodDays || 0,
        expiracaoPontos: currentConfig?.loyaltyExpirationDays || 90,
        pointsConversionReal: previousConversion,
        pointName: currentConfig?.pointName || null,
      }
    };

    if (conversionChanged) {
      metadata.customDescription = `Regra de Conversão Alterada. Valor anterior: R$ ${previousConversion.toFixed(2).replace(".", ",")} → 1 ponto. Novo valor: R$ ${input.pointsConversionReal.toFixed(2).replace(".", ",")} → 1 ponto.`;
    }

    await logAuditEvent({
      tenantId,
      operatorId,
      action: 'UPDATE_CONFIG',
      entityType: 'LOYALTY_CONFIG',
      entityId: tenantId,
      metadata,
      ipAddress
    });

    return {
      carenciaPontos: tenant.loyaltyGracePeriodDays || 0,
      expiracaoPontos: tenant.loyaltyExpirationDays || 90,
      pointsConversionReal: tenant.pointsConversionReal ? Number(tenant.pointsConversionReal) : 1.00,
      regulationNotes: tenant.regulationNotes || "",
      pointName: tenant.pointName || null,
    };
  }

  async getModulos(tenantId: string) {
    const tenant = await db.query.tenants.findFirst({
      where: eq(tenants.id, tenantId),
      columns: {
        loyaltyEnabled: true,
        cashbackEnabled: true,
        pdvEnabled: true,
        defaultServiceFeeBps: true,
      },
    });

    if (!tenant) throw new NotFoundError("Estabelecimento não encontrado.");

    return {
      loyaltyEnabled: tenant.loyaltyEnabled,
      cashbackEnabled: tenant.cashbackEnabled,
      pdvEnabled: tenant.pdvEnabled,
      defaultServiceFeeBps: tenant.defaultServiceFeeBps,
    };
  }

  async updateModulos(
    tenantId: string,
    input: {
      loyaltyEnabled: boolean;
      cashbackEnabled: boolean;
      pdvEnabled?: boolean;
      defaultServiceFeeBps?: number;
    },
    operatorId?: string,
    ipAddress?: string
  ) {
    const previous = await db.query.tenants.findFirst({
      where: eq(tenants.id, tenantId),
      columns: {
        loyaltyEnabled: true,
        cashbackEnabled: true,
        pdvEnabled: true,
        defaultServiceFeeBps: true,
      },
    });

    if (!previous) throw new NotFoundError("Estabelecimento não encontrado.");

    if (input.pdvEnabled === true) {
      const entitlements = await planLimitService.getTenantEntitlements(tenantId);
      if (!entitlements.pdvCore) {
        throw new AppError(
          "Seu plano atual não inclui o módulo PDV ou o período de teste expirou.",
          402,
          "PDV_ENTITLEMENT_REQUIRED"
        );
      }
    }

    const [updated] = await db
      .update(tenants)
      .set({
        loyaltyEnabled: input.loyaltyEnabled,
        cashbackEnabled: input.cashbackEnabled,
        ...(input.pdvEnabled !== undefined ? { pdvEnabled: input.pdvEnabled } : {}),
        ...(input.defaultServiceFeeBps !== undefined
          ? { defaultServiceFeeBps: input.defaultServiceFeeBps }
          : {}),
        updatedAt: new Date().toISOString(),
      })
      .where(eq(tenants.id, tenantId))
      .returning({
        loyaltyEnabled: tenants.loyaltyEnabled,
        cashbackEnabled: tenants.cashbackEnabled,
        pdvEnabled: tenants.pdvEnabled,
        defaultServiceFeeBps: tenants.defaultServiceFeeBps,
      });

    await logAuditEvent({
      tenantId,
      operatorId,
      action: "UPDATE_MODULES_CONFIG",
      entityType: "TENANT_CONFIG",
      entityId: tenantId,
      metadata: {
        previous,
        next: updated,
      },
      ipAddress,
    });

    return updated;
  }
}

export const configuracoesService = new ConfiguracoesService();
