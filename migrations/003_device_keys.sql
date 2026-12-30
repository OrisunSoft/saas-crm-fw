-- Every attendance machine needs its own secret key. Without one, its punches are refused.
ALTER TABLE biometric_devices
  ADD COLUMN secret_hash CHAR(64) AFTER serial_number;  -- SHA-256 of the key
