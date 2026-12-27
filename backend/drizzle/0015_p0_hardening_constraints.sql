-- Migration 0015: P0 hardening constraints on public.transactions
-- Fully idempotent.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'transactions_remaining_points_non_negative_check'
      AND conrelid = 'public.transactions'::regclass
  ) THEN
    ALTER TABLE public.transactions
      ADD CONSTRAINT transactions_remaining_points_non_negative_check
      CHECK (remaining_points >= 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'transactions_reversed_zero_remaining_check'
      AND conrelid = 'public.transactions'::regclass
  ) THEN
    ALTER TABLE public.transactions
      ADD CONSTRAINT transactions_reversed_zero_remaining_check
      CHECK (status <> 'reversed' OR remaining_points = 0);
  END IF;
END $$;
