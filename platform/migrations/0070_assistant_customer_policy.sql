-- Per-customer rule for each assistant action group: free (no code), code (special access code), off (blocked).
-- A missing row or key means "code", which is how every till behaved before this table existed.
CREATE TABLE IF NOT EXISTS assistant_customer_policy (
    customer_id uuid PRIMARY KEY REFERENCES customers(id) ON DELETE CASCADE,
    modes jsonb NOT NULL DEFAULT '{}'::jsonb,
    updated_at timestamptz NOT NULL DEFAULT now()
);
