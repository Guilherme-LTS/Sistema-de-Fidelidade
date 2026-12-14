import { describe, it, expect } from "vitest";
import {
  renderNotificationTemplate,
  DEFAULT_NOTIFICATION_SETTINGS,
} from "../../src/modules/notificacoes/template-engine.js";
import { notificationEmailTemplate } from "../../src/infra/email/templates/notification.js";

describe("Notifications Template Engine & Email Renderer", () => {
  it("renders all supported variables and extracts first name cleanly", () => {
    const rendered = renderNotificationTemplate(
      "Olá {{nome}}! Você ganhou {{pontos}} {{moeda}} em {{restaurante}} (saldo: {{saldo}}, prêmio: {{premio}}, dias: {{dias}}).",
      {
        nome: "Maria Clara Silva",
        pontos: 40,
        moeda: "Estrelas",
        restaurante: "Bistrô da Tia",
        saldo: 120,
        premio: "Sobremesa Grátis",
        dias: 7,
      }
    );

    expect(rendered).toBe(
      "Olá Maria! Você ganhou 40 estrelas em Bistrô da Tia (saldo: 120, prêmio: Sobremesa Grátis, dias: 7)."
    );
  });

  it("provides safe fallbacks when variables are missing", () => {
    const rendered = renderNotificationTemplate(DEFAULT_NOTIFICATION_SETTINGS.pointsEarnedBody, {
      pontos: 15,
      saldo: 15,
    });
    expect(rendered).toContain("Olá Cliente!");
    expect(rendered).toContain("15 pontos");
  });

  it("escapes HTML injection payloads in notificationEmailTemplate", () => {
    const html = notificationEmailTemplate({
      tenantName: '<img src=x onerror=alert(1)> Restaurante',
      badgeText: "<b>Alerta</b>",
      title: '<script>alert("xss")</script>',
      body: 'Linha 1\n<a href="https://evil.com">Phish</a>',
      ctaLabel: "Ver Pontos",
      ctaUrl: "https://www.usepontus.com.br/painel/bistro",
      preferencesUrl: "https://www.usepontus.com.br/perfil",
      accentColor: "accent",
    });

    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<img src=x");
    expect(html).not.toContain('<a href="https://evil.com">');
    expect(html).toContain("&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;");
    expect(html).toContain("Linha 1<br />&lt;a href=");
    expect(html).toContain("#E8762C");
  });
});
