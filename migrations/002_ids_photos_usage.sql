-- Encrypted ID numbers, photo size, and daily read/write counts per client.
ALTER TABLE employee_profiles
  ADD COLUMN profile_photo_size INT UNSIGNED AFTER profile_photo,
  ADD COLUMN aadhaar_encrypted VARBINARY(64) AFTER profile_photo_size,
  ADD COLUMN pan_encrypted VARBINARY(64) AFTER aadhaar_encrypted;

CREATE TABLE tenant_usage (
  tenant_id BIGINT UNSIGNED NOT NULL,
  usage_date DATE NOT NULL,                  -- client's local date
  read_count INT UNSIGNED NOT NULL DEFAULT 0,
  write_count INT UNSIGNED NOT NULL DEFAULT 0,
  last_used_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (tenant_id, usage_date),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id)
);
