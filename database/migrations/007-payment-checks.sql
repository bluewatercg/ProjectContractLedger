-- 在 006 之后、暂停收款和旧对账写入时执行。历史表只读，保留原审批和明细。
CREATE TABLE IF NOT EXISTS payment_checks (
  id INT PRIMARY KEY AUTO_INCREMENT,
  kit_id INT NOT NULL,
  payment_id INT NOT NULL,
  revision INT NOT NULL,
  status VARCHAR(16) NOT NULL,
  amount DECIMAL(15,2) NOT NULL,
  payment_date DATETIME NULL,
  payment_method VARCHAR(50) NOT NULL,
  reference_number VARCHAR(100) NULL,
  payer_name VARCHAR(200) NULL,
  payer_customer_id INT NULL,
  submitted_by INT NULL,
  submitted_at DATETIME(6) NOT NULL,
  notes TEXT NULL,
  reviewed_by INT NULL,
  reviewed_at DATETIME(6) NULL,
  review_notes TEXT NULL,
  revoked_by INT NULL,
  revoked_at DATETIME(6) NULL,
  revoke_reason VARCHAR(500) NULL,
  legacy_reconciliation_id INT NULL,
  UNIQUE KEY uk_check_revision (kit_id, payment_id, revision),
  INDEX ix_check_legacy (legacy_reconciliation_id),
  FOREIGN KEY (payment_id) REFERENCES payments(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

DROP PROCEDURE IF EXISTS migrate_checks_007;
DELIMITER $$
CREATE PROCEDURE migrate_checks_007()
BEGIN
  DECLARE EXIT HANDLER FOR SQLEXCEPTION
  BEGIN
    ROLLBACK;
    RESIGNAL;
  END;
  IF (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE()
      AND table_name IN ('reconciliations','reconciliation_details')) = 2 THEN
    START TRANSACTION;
    -- 必须有唯一的原始流水明细、已通过的审批和一致的凭据；不得按金额或流水号猜测。
    INSERT INTO payment_checks (
      kit_id, payment_id, revision, status, amount, payment_date, payment_method,
      reference_number, payer_name, payer_customer_id, submitted_by, submitted_at,
      notes, reviewed_by, reviewed_at, legacy_reconciliation_id
    )
    SELECT p.kit_id, p.id, p.revision, 'approved', p.amount, p.payment_date, p.payment_method,
           p.reference_number, p.payer_name, p.payer_customer_id, r.reconciled_by, r.reconciled_at,
           r.notes, r.approved_by, r.approved_at, r.id
    FROM payments p
    JOIN reconciliation_details d ON d.payment_id = p.id
    JOIN reconciliations r ON r.id = d.reconciliation_id AND r.kit_id = p.kit_id AND r.invoice_id = p.invoice_id
    JOIN invoices i ON i.id = r.invoice_id AND i.kit_id = r.kit_id
    LEFT JOIN payment_checks h ON h.kit_id = p.kit_id AND h.payment_id = p.id
    WHERE h.id IS NULL AND p.status = 'completed' AND p.check_status = 'unchecked' AND p.revision = 1
      AND i.status <> 'cancelled' AND r.approval_status = 'approved'
      AND r.status IN ('matched', 'partial', 'underpaid', 'overpaid')
      AND r.approved_by IS NOT NULL AND r.approved_at >= r.reconciled_at
      AND d.is_matched = 1 AND d.payment_amount = p.amount AND d.payment_date = p.payment_date
      AND HEX(d.payment_method) = HEX(CAST(p.payment_method AS CHAR))
      AND ((d.reference_number IS NOT NULL AND p.reference_number IS NOT NULL AND HEX(d.reference_number) = HEX(p.reference_number))
           OR (d.reference_number IS NULL AND p.reference_number IS NULL))
      AND NOT EXISTS (SELECT 1 FROM reconciliation_details x WHERE x.payment_id = p.id AND x.id <> d.id)
      AND r.paid_amount = (SELECT SUM(x.payment_amount) FROM reconciliation_details x WHERE x.reconciliation_id = r.id)
      AND EXISTS (SELECT 1 FROM payment_allocations a WHERE a.payment_id = p.id AND a.kit_id = p.kit_id
                  AND a.invoice_id = i.id AND a.contract_id = i.contract_id AND a.amount = p.amount);

    UPDATE payments SET check_status = 'approved', revision = revision + 1
    WHERE check_status = 'unchecked' AND revision = 1 AND status = 'completed'
      AND EXISTS (SELECT 1 FROM payment_checks h WHERE h.payment_id = payments.id AND h.kit_id = payments.kit_id
                  AND h.legacy_reconciliation_id IS NOT NULL AND h.revoked_at IS NULL AND h.revision = payments.revision);
    COMMIT;
  END IF;
END$$
DELIMITER ;
CALL migrate_checks_007();
DROP PROCEDURE migrate_checks_007;
