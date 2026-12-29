import { FastifyInstance } from "fastify";
import { cronController } from "./cron.controller.js";

export async function cronRoutes(app: FastifyInstance) {
  // Webhook for processing expirations. Protected by CRON_SECRET header inside the controller.
  app.post("/expire", (req, rep) => cronController.processExpirations(req, rep));
  // Webhook for sending expiring-points reminders to consumers. Protected by CRON_SECRET.
  app.post("/notify-expiring", (req, rep) => cronController.notifyExpiringPoints(req, rep));
  // Apaga os dados das lojas cujo prazo de desistência do encerramento já passou. Protegido por CRON_SECRET.
  app.post("/close-tenants", (req, rep) => cronController.closeTenants(req, rep));
  // Webhook for draining transactional notification outbox queue (Email, WhatsApp Cloud API, SMS). Protected by CRON_SECRET.
  app.post("/process-outbox", (req, rep) => cronController.processOutbox(req, rep));
}
