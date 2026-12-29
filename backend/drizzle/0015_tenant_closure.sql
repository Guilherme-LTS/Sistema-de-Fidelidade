-- Migration 0015: encerramento da conta da loja, com prazo para desistir.
-- closure_scheduled_at: quando os dados serão apagados (NULL = nenhum pedido em andamento).
-- closed_at: quando foram apagados. A linha da loja fica, sem dados, para as cobranças guardadas por lei.
-- ORDEM: aplicar ANTES do deploy do backend, que já lê estas colunas. Só acrescenta; o backend antigo não é afetado.

ALTER TABLE public.tenants
  ADD COLUMN IF NOT EXISTS closure_scheduled_at timestamptz,
  ADD COLUMN IF NOT EXISTS closed_at timestamptz;
