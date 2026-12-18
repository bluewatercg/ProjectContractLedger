DROP PROCEDURE IF EXISTS migrate_kit_approval;
DELIMITER //
CREATE PROCEDURE migrate_kit_approval()
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'kits' AND column_name = 'reconciliation_requires_approval') THEN
    ALTER TABLE kits ADD COLUMN reconciliation_requires_approval TINYINT(1) NOT NULL DEFAULT 0;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'user_kits' AND column_name = 'can_approve') THEN
    ALTER TABLE user_kits ADD COLUMN can_approve TINYINT(1) NOT NULL DEFAULT 0;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'users' AND column_name = 'phone') THEN
    ALTER TABLE users ADD COLUMN phone VARCHAR(20) NULL;
  END IF;
  -- 保留唯一的历史空邮箱，不为已有账号虚构联系地址。新增和编辑仍校验邮箱。
  IF EXISTS (SELECT 1 FROM users WHERE email IS NULL) OR EXISTS (SELECT 1 FROM users GROUP BY LOWER(TRIM(email)) HAVING COUNT(*) > 1) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = '请先处理 NULL 或重复邮箱';
  END IF;
  UPDATE users SET email = LOWER(TRIM(email)) WHERE BINARY email <> BINARY LOWER(TRIM(email));
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'users' AND column_name = 'email' AND is_nullable = 'YES') THEN
    ALTER TABLE users MODIFY COLUMN email VARCHAR(100) NOT NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'users' AND non_unique = 0 GROUP BY index_name HAVING COUNT(*) = 1 AND MAX(column_name) = 'email') THEN
    ALTER TABLE users ADD UNIQUE KEY uq_users_email (email);
  END IF;
END //
DELIMITER ;
CALL migrate_kit_approval();
DROP PROCEDURE migrate_kit_approval;
