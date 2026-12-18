-- Run with invoice/payment writers stopped. Re-running never reattaches cleared allocations.
DROP PROCEDURE IF EXISTS upgrade_receipts_006;
DELIMITER $$
CREATE PROCEDURE upgrade_receipts_006()
BEGIN
  DECLARE EXIT HANDLER FOR SQLEXCEPTION
  BEGIN
    ROLLBACK;
    RESIGNAL;
  END;
  IF EXISTS (
    SELECT 1 FROM payments p
    LEFT JOIN invoices i ON i.id = p.invoice_id AND i.kit_id = p.kit_id
    LEFT JOIN contracts c ON c.id = i.contract_id AND c.kit_id = p.kit_id
    WHERE p.invoice_id IS NOT NULL AND (c.id IS NULL OR p.amount <= 0)
  ) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = '收款存在跨套账、无效关联或非正金额，请先人工核对';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'payments' AND column_name = 'revision') THEN
    ALTER TABLE payments
      MODIFY COLUMN invoice_id INT NULL,
      ADD COLUMN payer_name VARCHAR(200) NULL,
      ADD COLUMN reminder_date DATE NULL,
      ADD COLUMN revision INT NOT NULL DEFAULT 1,
      ADD COLUMN check_status VARCHAR(16) NOT NULL DEFAULT 'unchecked',
      ADD INDEX ix_payment_check (kit_id, status, check_status, payment_date),
      ADD INDEX ix_payment_reminder (kit_id, reminder_date);
  END IF;
  CREATE TABLE IF NOT EXISTS payment_plans (
    id INT PRIMARY KEY AUTO_INCREMENT,
    kit_id INT NOT NULL,
    contract_id INT NOT NULL,
    phase_name VARCHAR(120) NOT NULL,
    due_date DATE NOT NULL,
    planned_amount DECIMAL(15,2) NOT NULL,
    CHECK (planned_amount > 0),
    INDEX ix_payment_plan_contract (kit_id, contract_id, due_date),
    FOREIGN KEY (contract_id) REFERENCES contracts(id) ON DELETE RESTRICT
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  CREATE TABLE IF NOT EXISTS payment_allocations (
    id INT PRIMARY KEY AUTO_INCREMENT,
    kit_id INT NOT NULL,
    payment_id INT NOT NULL,
    contract_id INT NOT NULL,
    invoice_id INT NULL,
    plan_id INT NULL,
    amount DECIMAL(15,2) NOT NULL,
    CHECK (amount > 0),
    INDEX ix_receipt_contract (kit_id, contract_id, payment_id),
    INDEX ix_receipt_invoice (kit_id, invoice_id, payment_id),
    INDEX ix_receipt_plan (kit_id, plan_id, payment_id),
    FOREIGN KEY (payment_id) REFERENCES payments(id) ON DELETE RESTRICT,
    FOREIGN KEY (contract_id) REFERENCES contracts(id) ON DELETE RESTRICT,
    FOREIGN KEY (invoice_id) REFERENCES invoices(id) ON DELETE RESTRICT,
    FOREIGN KEY (plan_id) REFERENCES payment_plans(id) ON DELETE RESTRICT
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  CREATE TABLE IF NOT EXISTS payment_changes (
    id INT PRIMARY KEY AUTO_INCREMENT,
    kit_id INT NOT NULL,
    payment_id INT NOT NULL,
    revision INT NOT NULL,
    changed_by INT NOT NULL,
    reason VARCHAR(500) NOT NULL,
    previous_data JSON NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uk_payment_change (kit_id, payment_id, revision)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  START TRANSACTION;
  INSERT INTO payment_allocations (kit_id, payment_id, contract_id, invoice_id, amount)
    SELECT p.kit_id, p.id, i.contract_id, p.invoice_id, p.amount
    FROM payments p JOIN invoices i ON i.id=p.invoice_id AND i.kit_id=p.kit_id
    WHERE p.invoice_id IS NOT NULL AND p.revision=1 AND NOT EXISTS (
      SELECT 1 FROM payment_allocations a WHERE a.payment_id=p.id
    );
  IF EXISTS (
    SELECT 1 FROM payments p JOIN invoices i ON i.id=p.invoice_id AND i.kit_id=p.kit_id
    WHERE p.revision=1 AND p.invoice_id IS NOT NULL AND (
      (SELECT COUNT(*) FROM payment_allocations x WHERE x.payment_id=p.id) <> 1
      OR NOT EXISTS (
        SELECT 1 FROM payment_allocations a WHERE a.payment_id=p.id AND a.kit_id=p.kit_id
          AND a.contract_id=i.contract_id AND a.invoice_id=p.invoice_id AND a.amount=p.amount
      )
    )
  ) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = '历史收款逐笔核验不通过，已回滚分配';
  END IF;
  COMMIT;
END$$
DELIMITER ;
CALL upgrade_receipts_006();
DROP PROCEDURE upgrade_receipts_006;

CREATE OR REPLACE SQL SECURITY INVOKER VIEW invoice_receipts AS
SELECT p.id, p.kit_id, a.invoice_id, a.amount, p.payment_date, p.payment_method,
       p.reference_number, p.notes, p.payer_customer_id, p.payer_name, p.status,
       p.check_status, p.revision, p.reminder_date, p.created_at, p.updated_at
FROM payments p JOIN (
  SELECT x.kit_id, x.invoice_id, x.payment_id, SUM(x.amount) amount
  FROM payment_allocations x
  JOIN invoices i ON i.id=x.invoice_id AND i.kit_id=x.kit_id AND i.contract_id=x.contract_id
  GROUP BY x.kit_id, x.invoice_id, x.payment_id
) a ON a.kit_id=p.kit_id AND a.payment_id=p.id;
