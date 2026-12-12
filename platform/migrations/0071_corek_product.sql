BEGIN;

ALTER TABLE activation_keys
  DROP CONSTRAINT IF EXISTS activation_keys_product_check,
  ADD CONSTRAINT activation_keys_product_check
    CHECK (product IN ('restaurant', 'market', 'geyim', 'aptek', 'topdan', 'corek'));

ALTER TABLE billing_subscriptions
  DROP CONSTRAINT IF EXISTS billing_subscriptions_product_check,
  ADD CONSTRAINT billing_subscriptions_product_check
    CHECK (product IN ('market', 'restaurant', 'geyim', 'aptek', 'topdan', 'service', 'corek'));

COMMIT;
