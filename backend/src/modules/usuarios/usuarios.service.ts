import { db } from "../../infra/database/db.js";
import { tenantUsers, invitations, tenants } from "../../infra/database/schema.js";
import { eq, and, isNull, ne, sql } from "drizzle-orm";
import { AppError, ForbiddenError, NotFoundError } from "../../shared/errors/app-error.js";
import { supabaseAuthGateway } from "../../infra/auth/supabase-auth.gateway.js";
import { logAuditEvent } from "../../shared/audit.service.js";
import { EmailService } from "../../infra/email/email.service.js";
import { planLimitService } from "../billing/plan-limit.service.js";
import { OPERATIONAL_ROLES, type TeamRole } from "../../shared/security/roles.js";
import {
  assertPinUniqueInTenant,
  assertStrongPin,
  hashPinAsync,
} from "../../shared/security/pin.js";

function sanitizeTenantUser<T extends { pinHash?: string | null }>(u: T) {
  const { pinHash, ...safe } = u;
  return { ...safe, hasPin: Boolean(pinHash) };
}

interface CriarUsuarioDTO {
  name?: string;
  email: string;
  password?: string;
  role: TeamRole;
}

interface AtualizarUsuarioDTO {
  name?: string;
  role?: TeamRole;
}

interface AtualizarPermissoesDTO {
  maxDiscountBps?: number;
  role?: TeamRole;
  permissions?: Record<string, boolean> | null;
}

export class UsuariosService {
  async listar(tenantId: string) {
    const usuarios = await db.query.tenantUsers.findMany({
      where: and(eq(tenantUsers.tenantId, tenantId), isNull(tenantUsers.deletedAt)),
      orderBy: (tu, { asc }) => [asc(tu.name)],
    });

    const emailMap = new Map<string, string>();
    const userIds = usuarios.map((u) => u.userId).filter((uid): uid is string => Boolean(uid));
    if (userIds.length > 0) {
      try {
        const result = await db.execute<{ id: string; email: string | null }>(
          sql`SELECT id, email FROM auth.users WHERE id IN (${sql.join(userIds.map((uid) => sql`${uid}::uuid`), sql`, `)})`
        );
        for (const row of result.rows) {
          emailMap.set(row.id, row.email || "");
        }
      } catch (err) {
        console.error("Erro ao buscar e-mails dos usuários da equipe:", err);
      }
    }

    const mappedUsuarios = usuarios.map((u) => ({
      ...sanitizeTenantUser(u),
      email: u.userId ? emailMap.get(u.userId) : null,
    }));

    const pendingInvites = await db.query.invitations.findMany({
      where: and(eq(invitations.tenantId, tenantId), eq(invitations.status, "pending")),
    });

    const mappedInvites = pendingInvites.map(inv => ({
      id: inv.id,
      tenantId: inv.tenantId!,
      userId: null,
      name: "Convidado (Pendente)",
      phone: null,
      role: inv.role,
      isActive: false,
      status: "pending" as const,
      createdAt: inv.createdAt!,
      updatedAt: inv.updatedAt!,
      deletedAt: null,
      email: inv.email,
    }));

    return [...mappedUsuarios, ...mappedInvites];
  }

  async criar(tenantId: string, operatorId: string, data: CriarUsuarioDTO) {
    const normalizedEmail = data.email.trim().toLowerCase();
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + 7);

    const existingInvite = await db.query.invitations.findFirst({
      where: and(
        eq(invitations.tenantId, tenantId),
        sql`lower(${invitations.email}) = ${normalizedEmail}`,
        eq(invitations.status, "pending")
      )
    });

    if (existingInvite) {
      throw new AppError("Já existe um convite pendente para este e-mail neste estabelecimento.", 400);
    }

    const result = await db.execute(sql`SELECT id FROM auth.users WHERE lower(email) = ${normalizedEmail} LIMIT 1`);
    if (result.rows && result.rows.length > 0) {
      const authUserId = result.rows[0].id as string;
      const existingTenantUser = await db.query.tenantUsers.findFirst({
        where: and(eq(tenantUsers.tenantId, tenantId), eq(tenantUsers.userId, authUserId), isNull(tenantUsers.deletedAt)),
      });

      if (existingTenantUser) {
        throw new AppError("Este usuário já faz parte da sua equipe.", 400);
      }
    }

    const tenant = await db.query.tenants.findFirst({ where: eq(tenants.id, tenantId) });

    if (OPERATIONAL_ROLES.includes(data.role)) {
      await planLimitService.checkOperatorLimit(tenantId);
    }

    const [novoConvite] = await db.insert(invitations).values({
      tenantId,
      email: normalizedEmail,
      role: data.role,
      expiresAt: expiresAt.toISOString(),
      status: "pending"
    }).returning();

    const emailService = EmailService.getInstance();
    await emailService.sendInvitation(normalizedEmail, novoConvite.token, tenant?.name || 'Estabelecimento', data.role);

    await logAuditEvent({
      tenantId,
      operatorId,
      action: "INVITE_USER",
      entityType: "CONVITE",
      entityId: novoConvite.id,
      metadata: { role: data.role, email: normalizedEmail },
    });

    return { id: novoConvite.id, email: normalizedEmail, name: data.name, role: data.role, status: "pending", isActive: false };
  }

  private async assertCanChangeRole(
    tenantId: string,
    operatorId: string,
    usuario: { id: string; role: string },
    newRole: TeamRole
  ): Promise<void> {
    if (
      usuario.id === operatorId &&
      usuario.role === "admin" &&
      newRole !== "admin"
    ) {
      const otherAdmins = await db
        .select({ id: tenantUsers.id })
        .from(tenantUsers)
        .where(
          and(
            eq(tenantUsers.tenantId, tenantId),
            eq(tenantUsers.role, "admin"),
            eq(tenantUsers.isActive, true),
            eq(tenantUsers.status, "active"),
            isNull(tenantUsers.deletedAt),
            ne(tenantUsers.id, usuario.id)
          )
        )
        .limit(1);

      if (otherAdmins.length === 0) {
        throw new AppError(
          "Não é possível alterar sua própria permissão pois não há outro administrador ativo no estabelecimento.",
          400,
          "LAST_ADMIN_PROTECTION"
        );
      }
    }

    if (
      !OPERATIONAL_ROLES.includes(usuario.role as TeamRole) &&
      OPERATIONAL_ROLES.includes(newRole)
    ) {
      await planLimitService.checkOperatorLimit(tenantId);
    }
  }

  async atualizar(tenantId: string, operatorId: string, id: string, data: AtualizarUsuarioDTO) {
    const usuario = await db.query.tenantUsers.findFirst({
      where: and(eq(tenantUsers.id, id), eq(tenantUsers.tenantId, tenantId), isNull(tenantUsers.deletedAt)),
    });

    if (!usuario) {
      throw new NotFoundError("Usuário não encontrado.");
    }

    if (data.role && data.role !== usuario.role) {
      await this.assertCanChangeRole(tenantId, operatorId, usuario, data.role);
      if (usuario.userId) {
        await supabaseAuthGateway.admin.updateUserById(usuario.userId, {
          app_metadata: { tenant_id: tenantId, role: data.role },
        });
      }
    }

    const [usuarioAtualizado] = await db.update(tenantUsers)
      .set({
        name: data.name !== undefined ? data.name : usuario.name,
        role: data.role !== undefined ? data.role : usuario.role,
        updatedAt: new Date().toISOString(),
      })
      .where(and(eq(tenantUsers.id, id), eq(tenantUsers.tenantId, tenantId)))
      .returning();

    await logAuditEvent({
      tenantId,
      operatorId,
      action: "UPDATE_USER",
      entityType: "USUARIO",
      entityId: id,
      metadata: { alteracoes: data },
    });

    return sanitizeTenantUser(usuarioAtualizado);
  }

  async alterarStatus(tenantId: string, operatorId: string, id: string, isActive: boolean) {
    const usuario = await db.query.tenantUsers.findFirst({
      where: and(eq(tenantUsers.id, id), eq(tenantUsers.tenantId, tenantId), isNull(tenantUsers.deletedAt)),
    });

    if (!usuario) {
      throw new NotFoundError("Usuário não encontrado.");
    }

    if (id === operatorId && !isActive) {
      throw new AppError("Você não pode desativar sua própria conta.", 400);
    }

    if (isActive && !usuario.isActive && OPERATIONAL_ROLES.includes(usuario.role as TeamRole)) {
      await planLimitService.checkOperatorLimit(tenantId);
    }

    const [usuarioAtualizado] = await db.update(tenantUsers)
      .set({ isActive, updatedAt: new Date().toISOString() })
      .where(and(eq(tenantUsers.id, id), eq(tenantUsers.tenantId, tenantId)))
      .returning();

    await logAuditEvent({
      tenantId,
      operatorId,
      action: isActive ? "ACTIVATE_USER" : "DEACTIVATE_USER",
      entityType: "USUARIO",
      entityId: id,
      metadata: {},
    });

    return sanitizeTenantUser(usuarioAtualizado);
  }

  async excluir(tenantId: string, operatorId: string, id: string) {
    const usuario = await db.query.tenantUsers.findFirst({
      where: and(eq(tenantUsers.id, id), eq(tenantUsers.tenantId, tenantId), isNull(tenantUsers.deletedAt)),
    });

    if (usuario) {
      if (usuario.id === operatorId) {
        throw new AppError("Você não pode excluir sua própria conta.", 400);
      }

      await db.update(tenantUsers)
        .set({ deletedAt: new Date().toISOString(), isActive: false })
        .where(and(eq(tenantUsers.id, id), eq(tenantUsers.tenantId, tenantId)));

      await logAuditEvent({
        tenantId,
        operatorId,
        action: "DELETE_USER",
        entityType: "USUARIO",
        entityId: id,
        metadata: { name: usuario.name },
      });
      return;
    }

    const invite = await db.query.invitations.findFirst({
      where: and(eq(invitations.id, id), eq(invitations.tenantId, tenantId)),
    });

    if (invite) {
      await db.delete(invitations)
        .where(and(eq(invitations.id, id), eq(invitations.tenantId, tenantId)));

      await logAuditEvent({
        tenantId,
        operatorId,
        action: "DELETE_USER",
        entityType: "CONVITE",
        entityId: id,
        metadata: { email: invite.email },
      });
      return;
    }

    throw new NotFoundError("Usuário ou convite não encontrado.");
  }

  async definirPin(
    tenantId: string,
    operatorId: string,
    callerRole: TeamRole,
    id: string,
    pin: string
  ) {
    const usuario = await db.query.tenantUsers.findFirst({
      where: and(eq(tenantUsers.id, id), eq(tenantUsers.tenantId, tenantId), isNull(tenantUsers.deletedAt)),
    });

    if (!usuario) {
      throw new NotFoundError("Usuário não encontrado.");
    }

    if (
      callerRole === "gerente" &&
      (usuario.role === "admin" || (usuario.role === "gerente" && usuario.id !== operatorId))
    ) {
      throw new ForbiddenError(
        "Gerentes não podem alterar o PIN de administradores ou de outros gerentes."
      );
    }

    assertStrongPin(pin);
    await assertPinUniqueInTenant(tenantId, pin, id);

    const pinHash = await hashPinAsync(pin);

    await db
      .update(tenantUsers)
      .set({ pinHash, updatedAt: new Date().toISOString() })
      .where(and(eq(tenantUsers.id, id), eq(tenantUsers.tenantId, tenantId)));

    await logAuditEvent({
      tenantId,
      operatorId,
      action: "UPDATE_USER_PIN",
      entityType: "USUARIO",
      entityId: id,
      metadata: { targetName: usuario.name },
    });

    return { id: usuario.id, hasPin: true };
  }

  async atualizarPermissoes(
    tenantId: string,
    operatorId: string,
    id: string,
    data: AtualizarPermissoesDTO
  ) {
    const usuario = await db.query.tenantUsers.findFirst({
      where: and(eq(tenantUsers.id, id), eq(tenantUsers.tenantId, tenantId), isNull(tenantUsers.deletedAt)),
    });

    if (!usuario) {
      throw new NotFoundError("Usuário não encontrado.");
    }

    if (data.role && data.role !== usuario.role) {
      await this.assertCanChangeRole(tenantId, operatorId, usuario, data.role);
      if (usuario.userId) {
        await supabaseAuthGateway.admin.updateUserById(usuario.userId, {
          app_metadata: { tenant_id: tenantId, role: data.role },
        });
      }
    }

    const [atualizado] = await db
      .update(tenantUsers)
      .set({
        maxDiscountBps:
          data.maxDiscountBps !== undefined ? data.maxDiscountBps : usuario.maxDiscountBps,
        role: data.role !== undefined ? data.role : usuario.role,
        permissions:
          data.permissions !== undefined ? data.permissions : usuario.permissions,
        updatedAt: new Date().toISOString(),
      })
      .where(and(eq(tenantUsers.id, id), eq(tenantUsers.tenantId, tenantId)))
      .returning({
        id: tenantUsers.id,
        name: tenantUsers.name,
        role: tenantUsers.role,
        maxDiscountBps: tenantUsers.maxDiscountBps,
        permissions: tenantUsers.permissions,
      });

    await logAuditEvent({
      tenantId,
      operatorId,
      action: "UPDATE_USER_PERMISSIONS",
      entityType: "USUARIO",
      entityId: id,
      metadata: { alteracoes: data },
    });

    return atualizado;
  }
}

export const usuariosService = new UsuariosService();
