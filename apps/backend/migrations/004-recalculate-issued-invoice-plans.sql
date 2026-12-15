CREATE TEMPORARY TABLE draft_plan_review AS
SELECT p.kit_id, p.contract_id, p.id AS plan_id, p.status AS old_status,
       p.actual_invoiced_amount AS old_amount, t.actual AS new_amount,
       CASE
         WHEN t.all_bad_debt = 1 THEN 'bad_debt'
         WHEN t.actual <= 0 THEN 'pending'
         WHEN t.actual < p.planned_amount THEN 'partial_invoiced'
         ELSE 'invoiced'
       END AS new_status
FROM contract_invoice_plan p
JOIN (
  SELECT a.plan_id, a.kit_id, i.contract_id,
         SUM(CASE WHEN i.status IN ('draft', 'cancelled') THEN 0 ELSE a.allocated_amount END) AS actual,
         MIN(CASE WHEN i.status NOT IN ('draft', 'cancelled') THEN i.status = 'bad_debt' END) AS all_bad_debt
  FROM invoice_plan_allocations a
  JOIN invoices i ON i.id = a.invoice_id AND i.kit_id = a.kit_id
  GROUP BY a.plan_id, a.kit_id, i.contract_id
  HAVING MAX(i.status = 'draft') = 1
) t ON t.plan_id = p.id AND t.kit_id = p.kit_id AND t.contract_id = p.contract_id
WHERE p.status <> 'cancelled';

SELECT * FROM draft_plan_review
WHERE old_status <> new_status OR old_amount <> new_amount;

UPDATE contract_invoice_plan p
JOIN draft_plan_review r ON r.plan_id = p.id AND r.kit_id = p.kit_id AND r.contract_id = p.contract_id
SET p.actual_invoiced_amount = r.new_amount, p.status = r.new_status
WHERE p.status = r.old_status AND p.actual_invoiced_amount = r.old_amount
  AND (r.old_status <> r.new_status OR r.old_amount <> r.new_amount);

DROP TEMPORARY TABLE draft_plan_review;
