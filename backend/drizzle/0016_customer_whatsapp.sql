-- Migration 0016: WhatsApp autorizado pelo cliente em cada loja.
-- O aceite dado a uma loja não vale para outra, então número e data ficam no vínculo (customers), não no perfil global.
-- whatsapp_phone preenchido = autorizado. Quem tem conta própria controla isso no perfil (consumer_profiles).
-- ORDEM: aplicar ANTES do deploy do backend, que já lê estas colunas. Só acrescenta; o backend antigo não é afetado.

ALTER TABLE public.customers
  ADD COLUMN IF NOT EXISTS whatsapp_phone varchar(20),
  ADD COLUMN IF NOT EXISTS whatsapp_opt_in_at timestamptz;
