-- Run once on databases created before these columns were in saas_master_schema.sql.
ALTER TABLE tenants
  ADD COLUMN max_managers INT UNSIGNED NOT NULL DEFAULT 5 AFTER max_users,
  ADD COLUMN storage_limit_mb INT UNSIGNED NOT NULL DEFAULT 1024 AFTER max_managers;
