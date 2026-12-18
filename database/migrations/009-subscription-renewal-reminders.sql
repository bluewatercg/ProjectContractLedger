DROP PROCEDURE IF EXISTS migrate_subscription_schedule;
DELIMITER $$
CREATE PROCEDURE migrate_subscription_schedule()
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = DATABASE()
      AND table_name = 'subscription_records' AND column_name = 'remind_days_after') THEN
    ALTER TABLE subscription_records
      MODIFY reminder_mode ENUM('once','daily','none') NOT NULL DEFAULT 'daily',
      ADD COLUMN remind_days_after INT NOT NULL DEFAULT 0 COMMENT '到期次日起再提醒天数';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = DATABASE()
      AND table_name = 'subscription_renewal_records' AND column_name = 'remind_days_after') THEN
    ALTER TABLE subscription_renewal_records
      MODIFY reminder_mode ENUM('daily','once','none') DEFAULT 'daily',
      ADD COLUMN remind_days_after INT NOT NULL DEFAULT 0,
      ADD COLUMN previous_expiry_date DATE NULL,
      ADD COLUMN new_expiry_date DATE NULL,
      ADD COLUMN renewal_period_value INT NULL,
      ADD COLUMN renewal_period_unit ENUM('day','month','year') NULL;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = DATABASE()
      AND table_name = 'subscription_renewal_attachments' AND column_name = 'renewal_log_id' AND is_nullable = 'NO') THEN
    ALTER TABLE subscription_renewal_attachments MODIFY renewal_log_id INT NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.statistics WHERE table_schema = DATABASE()
      AND table_name = 'subscription_push_logs' AND index_name = 'uk_subscription_push_logs_subscription_date') THEN
    ALTER TABLE subscription_push_logs ADD UNIQUE KEY uk_subscription_push_logs_subscription_date (subscription_id, push_date);
  END IF;
  UPDATE subscription_records SET next_reminder_start_date = DATE_SUB(current_expiry_date, INTERVAL remind_days_before DAY)
    WHERE current_expiry_date IS NOT NULL AND next_reminder_start_date IS NULL AND reminder_mode <> 'none';
END$$
DELIMITER ;
CALL migrate_subscription_schedule();
DROP PROCEDURE migrate_subscription_schedule;
