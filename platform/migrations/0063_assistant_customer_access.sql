CREATE TABLE IF NOT EXISTS assistant_customer_access (
    customer_id uuid PRIMARY KEY REFERENCES customers(id) ON DELETE CASCADE,
    code_hash text NOT NULL,
    generation uuid NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS assistant_customer_access_sessions (
    token_hash text PRIMARY KEY,
    customer_id uuid NOT NULL REFERENCES assistant_customer_access(customer_id) ON DELETE CASCADE,
    generation uuid NOT NULL,
    device_id uuid NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
    actor_id text NOT NULL,
    expires_at timestamptz NOT NULL
);

CREATE INDEX IF NOT EXISTS assistant_customer_access_sessions_expiry
    ON assistant_customer_access_sessions(expires_at);
