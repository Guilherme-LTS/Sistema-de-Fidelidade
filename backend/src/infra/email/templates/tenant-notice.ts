import { escapeHtml } from "./escape-html.js";

export interface TenantNoticeTemplateParams {
  tenantName: string;
  titulo: string;
  corpo: string;
  ctaUrl?: string;
}

/** Aviso de serviço para quem administra a loja (sem link de descadastro: não é divulgação). */
export function tenantNoticeTemplate({ tenantName, titulo, corpo, ctaUrl }: TenantNoticeTemplateParams): string {
  const botao = ctaUrl
    ? `<a href="${escapeHtml(ctaUrl)}" style="display:inline-block;margin-top:24px;background-color:#006323;color:#FFFFFF;text-decoration:none;font-size:15px;font-weight:700;padding:14px 28px;border-radius:12px;">Abrir configurações</a>`
    : "";
  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(titulo)}</title>
</head>
<body style="margin:0;padding:0;background-color:#F4FAF6;font-family:'Inter',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0D1F16;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#F4FAF6;padding:32px 16px;">
    <tr><td align="center">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:580px;background-color:#FFFFFF;border-radius:16px;overflow:hidden;border:1px solid #D1E3D8;">
        <tr><td style="background-color:#006323;padding:24px 32px;">
          <span style="font-size:22px;font-weight:700;color:#F4FAF6;">Pont<span style="color:#E8762C;">us</span></span>
          <span style="display:block;font-size:12px;color:#D1E3D8;margin-top:4px;">${escapeHtml(tenantName)}</span>
        </td></tr>
        <tr><td style="padding:32px;">
          <h1 style="margin:0 0 14px 0;font-size:22px;line-height:1.3;font-weight:700;">${escapeHtml(titulo)}</h1>
          <p style="margin:0;font-size:15px;line-height:1.6;color:#334E3E;">${escapeHtml(corpo).replace(/\n/g, "<br />")}</p>
          ${botao}
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}
