function escapeHtml(unsafe: string): string {
  return unsafe
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export interface NotificationEmailTemplateParams {
  tenantName: string;
  badgeText: string;
  title: string;
  body: string;
  ctaLabel?: string;
  ctaUrl?: string;
  preferencesUrl: string;
  accentColor?: "primary" | "accent";
}

/**
 * Template HTML oficial da Pontus para notificações ao consumidor final.
 * Paleta oficial: Verde Primário #006323, Verde Médio #2E9B4F, Laranja Destaque #E8762C,
 * Fundo #F4FAF6 e Texto #0D1F16. Todo conteúdo dinâmico é escapado contra HTML Injection.
 */
export function notificationEmailTemplate(params: NotificationEmailTemplateParams): string {
  const safeTenantName = escapeHtml(params.tenantName);
  const safeBadge = escapeHtml(params.badgeText);
  const safeTitle = escapeHtml(params.title);
  const safeBody = escapeHtml(params.body).replace(/\n/g, "<br />");
  const safeCtaLabel = escapeHtml(params.ctaLabel || "Ver meus pontos");
  const safeCtaUrl = escapeHtml(params.ctaUrl || params.preferencesUrl);
  const safePreferencesUrl = escapeHtml(params.preferencesUrl);

  const buttonBg = params.accentColor === "accent" ? "#E8762C" : "#006323";

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeTitle}</title>
</head>
<body style="margin:0;padding:0;background-color:#F4FAF6;font-family:'Inter',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0D1F16;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#F4FAF6;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:580px;background-color:#FFFFFF;border-radius:16px;overflow:hidden;border:1px solid #D1E3D8;box-shadow:0 4px 16px rgba(0,99,35,0.06);">
          <tr>
            <td style="background-color:#006323;padding:24px 32px;text-align:left;">
              <span style="font-size:22px;font-weight:700;letter-spacing:-0.02em;color:#F4FAF6;">Pont<span style="color:#E8762C;">us</span></span>
              <span style="display:block;font-size:12px;color:#D1E3D8;margin-top:4px;">${safeTenantName}</span>
            </td>
          </tr>
          <tr>
            <td style="padding:32px;">
              <div style="display:inline-block;background-color:#E2EFE6;color:#006323;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;padding:5px 12px;border-radius:999px;margin-bottom:16px;">
                ${safeBadge}
              </div>
              <h1 style="margin:0 0 14px 0;font-size:22px;line-height:1.3;color:#0D1F16;font-weight:700;">
                ${safeTitle}
              </h1>
              <p style="margin:0 0 28px 0;font-size:15px;line-height:1.65;color:#334E3E;">
                ${safeBody}
              </p>
              <table role="presentation" cellspacing="0" cellpadding="0">
                <tr>
                  <td style="border-radius:10px;background-color:${buttonBg};">
                    <a href="${safeCtaUrl}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:13px 26px;font-size:14px;font-weight:600;color:#FFFFFF;text-decoration:none;border-radius:10px;">
                      ${safeCtaLabel}
                    </a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="background-color:#F4FAF6;padding:20px 32px;border-top:1px solid #D1E3D8;text-align:center;">
              <p style="margin:0 0 8px 0;font-size:12px;color:#4B6B58;">
                Enviado por <strong>${safeTenantName}</strong> através da plataforma <strong>Pontus</strong>.
              </p>
              <p style="margin:0;font-size:11px;color:#4B6B58;">
                Deseja ajustar quais e-mails recebe?
                <a href="${safePreferencesUrl}" style="color:#006323;font-weight:600;text-decoration:underline;">Gerenciar preferências</a>
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}
