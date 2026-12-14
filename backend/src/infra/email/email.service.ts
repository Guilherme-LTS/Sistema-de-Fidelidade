import { Resend } from 'resend';
import { env } from '../../config/env.js';
import { invitationTemplate } from './templates/invitation.js';
import { notificationEmailTemplate, NotificationEmailTemplateParams } from './templates/notification.js';
import { otpEmailTemplate } from './templates/otp.js';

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

  async sendConsumerNotification(
    to: string,
    subject: string,
    templateParams: NotificationEmailTemplateParams
  ): Promise<boolean> {
    // Em testes automatizados não dispara chamadas reais à API do Resend
    if (env.NODE_ENV === 'test') {
      return false;
    }

    const htmlContent = notificationEmailTemplate(templateParams);

    try {
      const { error } = await this.resend.emails.send({
        from: 'Pontus <no-reply@usepontus.com.br>',
        to,
        subject,
        html: htmlContent,
      });

      if (error) {
        console.error('[EmailService] Erro ao enviar notificação via Resend:', error);
        return false;
      }

      return true;
    } catch (error) {
      console.error('[EmailService] Exceção ao enviar notificação via Resend:', error);
      return false;
    }
  }

  /**
   * Dispara notificações por e-mail em lote utilizando a Batch API do Resend
   * (até 100 e-mails por requisição HTTP), reduzindo drasticamente a latência de campanhas.
   */
  async sendConsumerNotificationBatch(
    items: Array<{
      to: string;
      subject: string;
      templateParams: NotificationEmailTemplateParams;
    }>
  ): Promise<string[]> {
    if (env.NODE_ENV === 'test' || items.length === 0) {
      return [];
    }

    const RESEND_BATCH_LIMIT = 100;
    const sentRecipients: string[] = [];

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
          data.data.forEach((entry, idx) => {
            if (entry?.id && chunk[idx]) {
              sentRecipients.push(chunk[idx].to);
            }
          });
        } else {
          sentRecipients.push(...chunk.map((item) => item.to));
        }
      } catch (error) {
        console.error('[EmailService] Exceção ao enviar lote via Resend Batch:', error);
      }
    }

    return sentRecipients;
  }

  /**
   * Envia código OTP de 6 dígitos para verificação rápida de e-mail do consumidor sem senha.
   */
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
