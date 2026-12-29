import { Resend } from 'resend';
import { env } from '../../config/env.js';
import { invitationTemplate } from './templates/invitation.js';
import { notificationEmailTemplate, NotificationEmailTemplateParams } from './templates/notification.js';
import { otpEmailTemplate } from './templates/otp.js';
import { tenantNoticeTemplate } from './templates/tenant-notice.js';

export class EmailService {
  private static instance: EmailService;
  private resend: Resend;

  private constructor() {
    this.resend = new Resend(env.RESEND_API_KEY);
  }

  public static getInstance(): EmailService {
    if (!EmailService.instance) {
      EmailService.instance = new EmailService();
    }
    return EmailService.instance;
  }

  async sendInvitation(email: string, token: string, tenantName: string, role: string) {
    const inviteLink = `${env.FRONTEND_URL}/convites/aceitar?token=${token}`;
    const htmlContent = invitationTemplate({ tenantName, inviteLink, role });

    try {
      const { data, error } = await this.resend.emails.send({
        from: 'Pontus <no-reply@usepontus.com.br>',
        to: email,
        subject: `Convite para participar da equipe: ${tenantName}`,
        html: htmlContent,
      });

      if (error) {
        console.error('Error sending email via Resend:', error);
        throw new Error('Falha ao enviar e-mail de convite');
      }

      return data;
    } catch (error) {
      console.error('Error in sendInvitation:', error);
      throw error;
    }
  }

  async sendConsumerNotificationDetailed(
    to: string,
    subject: string,
    templateParams: NotificationEmailTemplateParams
  ): Promise<{ ok: boolean; id: string | null }> {
    // Em testes automatizados não dispara chamadas reais à API do Resend
    if (env.NODE_ENV === 'test') {
      return { ok: false, id: null };
    }

    const htmlContent = notificationEmailTemplate(templateParams);

    try {
      const { data, error } = await this.resend.emails.send({
        from: 'Pontus <no-reply@usepontus.com.br>',
        to,
        subject,
        html: htmlContent,
      });

      if (error) {
        console.error('[EmailService] Erro ao enviar notificação via Resend:', error);
        return { ok: false, id: null };
      }

      return { ok: true, id: data?.id || null };
    } catch (error) {
      console.error('[EmailService] Exceção ao enviar notificação via Resend:', error);
      return { ok: false, id: null };
    }
  }

  async sendConsumerNotification(
    to: string,
    subject: string,
    templateParams: NotificationEmailTemplateParams
  ): Promise<boolean> {
    const res = await this.sendConsumerNotificationDetailed(to, subject, templateParams);
    return res.ok;
  }

  /**
   * Dispara notificações por e-mail em lote utilizando a Batch API do Resend
   * preservando o índice exato de cada destinatário e o ID real retornado pelo provedor.
   */
  async sendConsumerNotificationBatchDetailed(
    items: Array<{
      to: string;
      subject: string;
      templateParams: NotificationEmailTemplateParams;
    }>
  ): Promise<Array<{ index: number; to: string; ok: boolean; id: string | null }>> {
    if (env.NODE_ENV === 'test' || items.length === 0) {
      return items.map((item, index) => ({ index, to: item.to, ok: false, id: null }));
    }

    const RESEND_BATCH_LIMIT = 100;
    const results: Array<{ index: number; to: string; ok: boolean; id: string | null }> = items.map(
      (item, index) => ({ index, to: item.to, ok: false, id: null })
    );

    for (let i = 0; i < items.length; i += RESEND_BATCH_LIMIT) {
      const chunk = items.slice(i, i + RESEND_BATCH_LIMIT);
      const payload = chunk.map((item) => ({
        from: 'Pontus <no-reply@usepontus.com.br>',
        to: item.to,
        subject: item.subject,
        html: notificationEmailTemplate(item.templateParams),
      }));

      try {
        const { data, error } = await this.resend.batch.send(payload);
        if (error) {
          console.error('[EmailService] Erro ao enviar lote via Resend Batch:', error);
          continue;
        }
        if (data?.data && Array.isArray(data.data)) {
          data.data.forEach((entry, chunkIdx) => {
            const globalIdx = i + chunkIdx;
            if (entry?.id && results[globalIdx]) {
              results[globalIdx] = {
                index: globalIdx,
                to: items[globalIdx].to,
                ok: true,
                id: entry.id,
              };
            }
          });
        } else {
          chunk.forEach((item, chunkIdx) => {
            const globalIdx = i + chunkIdx;
            results[globalIdx] = {
              index: globalIdx,
              to: item.to,
              ok: true,
              id: null,
            };
          });
        }
      } catch (error) {
        console.error('[EmailService] Exceção ao enviar lote via Resend Batch:', error);
      }
    }

    return results;
  }

  async sendConsumerNotificationBatch(
    items: Array<{
      to: string;
      subject: string;
      templateParams: NotificationEmailTemplateParams;
    }>
  ): Promise<string[]> {
    const detailed = await this.sendConsumerNotificationBatchDetailed(items);
    return detailed.filter((r) => r.ok).map((r) => r.to);
  }

  /**
   * Envia código OTP de 6 dígitos para verificação rápida de e-mail do consumidor sem senha.
   */
  /** Nunca lança: quem chama já concluiu o que o aviso conta. */
  async sendTenantNotice(
    to: string,
    aviso: { tenantName: string; titulo: string; corpo: string; comLink?: boolean }
  ): Promise<boolean> {
    if (env.NODE_ENV === 'test') return true;

    try {
      const { error } = await this.resend.emails.send({
        from: 'Pontus <no-reply@usepontus.com.br>',
        to,
        subject: `${aviso.titulo}: ${aviso.tenantName}`,
        html: tenantNoticeTemplate({
          ...aviso,
          ctaUrl: aviso.comLink ? `${env.FRONTEND_URL}/admin/configuracoes` : undefined,
        }),
      });
      if (error) console.error('[EmailService] Erro ao enviar aviso à loja:', error);
      return !error;
    } catch (error) {
      console.error('[EmailService] Exceção ao enviar aviso à loja:', error);
      return false;
    }
  }

  async sendOtpEmail(to: string, tenantName: string, code: string, expiresInMinutes = 15): Promise<boolean> {
    if (env.NODE_ENV === 'test') {
      return true;
    }

    try {
      const { error } = await this.resend.emails.send({
        from: 'Pontus <no-reply@usepontus.com.br>',
        to,
        subject: `${code} é seu código de verificação — ${tenantName}`,
        html: otpEmailTemplate({ tenantName, code, expiresInMinutes }),
      });

      if (error) {
        console.error('[EmailService] Erro ao enviar e-mail OTP:', error);
        return false;
      }

      return true;
    } catch (error) {
      console.error('[EmailService] Exceção ao enviar e-mail OTP:', error);
      return false;
    }
  }
}
