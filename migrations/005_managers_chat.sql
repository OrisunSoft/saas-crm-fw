-- Managers with their own features, and the team chat.
-- Run once on databases made before 24 December 2026.
-- A role with a user_id belongs to one manager, so that their ticks change nobody else.
ALTER TABLE roles
  ADD COLUMN user_id BIGINT UNSIGNED AFTER tenant_id,
  ADD UNIQUE KEY (tenant_id, user_id),
  ADD FOREIGN KEY (user_id) REFERENCES users(id);

-- A message without a recipient is for the whole team.
CREATE TABLE chat_messages (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tenant_id BIGINT UNSIGNED NOT NULL,
  sender_id BIGINT UNSIGNED NOT NULL,
  recipient_id BIGINT UNSIGNED,
  body VARCHAR(2000) NOT NULL,                   -- emptied when the message is deleted
  mentions JSON,                                 -- user ids of the tagged people
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  deleted_at DATETIME,
  deleted_by BIGINT UNSIGNED,
  INDEX (tenant_id, recipient_id, sender_id, id),
  FOREIGN KEY (tenant_id, sender_id) REFERENCES memberships(tenant_id, user_id),
  FOREIGN KEY (tenant_id, recipient_id) REFERENCES memberships(tenant_id, user_id),
  FOREIGN KEY (tenant_id, deleted_by) REFERENCES memberships(tenant_id, user_id)
);

-- How far each person has read each chat. chat_with is a user id, or 0 for the whole team.
CREATE TABLE chat_reads (
  tenant_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  chat_with BIGINT UNSIGNED NOT NULL,
  last_read_id BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (tenant_id, user_id, chat_with),
  FOREIGN KEY (tenant_id, user_id) REFERENCES memberships(tenant_id, user_id)
);

INSERT INTO permissions (code, module_code) VALUES ('chat.use','core');

INSERT INTO role_permissions (role_id, permission_code)
SELECT id, 'chat.use' FROM roles WHERE is_system = TRUE OR role_name = 'Manager';
