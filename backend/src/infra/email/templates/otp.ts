function escapeHtml(unsafe: string): string {
  return unsafe
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export interface OtpEmailTemplateParams {
  tenantName: string;
  code: string;
  expiresInMinutes: number;
}

/**
 * Template HTML oficial Pontus para verificação rápida de e-mail por OTP (6 dígitos) sem senha.
 */
export function otpEmailTemplate(params: OtpEmailTemplateParams): string {
  const safeTenantName = escapeHtml(params.tenantName);
  const safeCode = escapeHtml(params.code);

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Seu código de verificação Pontus</title>
</head>
<body style="margin:0;padding:0;background-color:#F4FAF6;font-family:'Inter',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0D1F16;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#F4FAF6;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:540px;background-color:#FFFFFF;border-radius:16px;overflow:hidden;border:1px solid #D1E3D8;box-shadow:0 4px 16px rgba(0,99,35,0.06);">
          <tr>
            <td style="background-color:#006323;padding:24px 32px;text-align:left;">
              <span style="font-size:22px;font-weight:700;letter-spacing:-0.02em;color:#F4FAF6;">Pont<span style="color:#E8762C;">us</span></span>
              <span style="display:block;font-size:12px;color:#D1E3D8;margin-top:4px;">${safeTenantName}</span>
            </td>
          </tr>
          <tr>
            <td style="padding:32px;text-align:center;">
              <div style="display:inline-block;background-color:#E2EFE6;color:#006323;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;padding:5px 12px;border-radius:999px;margin-bottom:16px;">
                Confirmação de E-mail
              </div>
              <h1 style="margin:0 0 12px 0;font-size:22px;line-height:1.3;color:#0D1F16;font-weight:700;">
                Seu código de verificação
              </h1>
              <p style="margin:0 0 24px 0;font-size:15px;line-height:1.6;color:#334E3E;">
                Digite os 6 dígitos abaixo para confirmar seu e-mail em <strong>${safeTenantName}</strong> e garantir seus pontos bônus.
              </p>
              <div style="display:inline-block;background-color:#F4FAF6;border:2px dashed #2E9B4F;border-radius:12px;padding:16px 32px;margin-bottom:24px;">
                <span style="font-size:34px;font-weight:800;letter-spacing:0.28em;color:#006323;font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;">
                  ${safeCode}
                </span>
              </div>
              <p style="margin:0;font-size:13px;color:#4B6B58;">
                Este código expira em <strong>${params.expiresInMinutes} minutos</strong>. Se você não solicitou, basta ignorar este e-mail.
              </p>
            </td>
          </tr>
          <tr>
            <td style="background-color:#F4FAF6;padding:18px 32px;border-top:1px solid #D1E3D8;text-align:center;">
              <p style="margin:0;font-size:12px;color:#4B6B58;">
                Enviado por <strong>${safeTenantName}</strong> via plataforma <strong>Pontus</strong>.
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
