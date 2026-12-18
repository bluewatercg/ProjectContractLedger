import { InvoiceService } from '../../src/service/invoice.service';
import { InvoicePlanAllocationService } from '../../src/service/invoice-plan-allocation.service';
import { Invoice } from '../../src/entity/invoice.entity';

function fixture() {
  const service = new InvoiceService();
  const invoice = { id: 11, kit_id: 1, contract_id: 3, amount: '100.00', tax_rate: 0, total_amount: '100.00', status: 'sent' };
  const manager = {
    findOne: async () => invoice,
    sum: async () => 75,
    save: jest.fn(async row => row),
  };
  const replace = jest.fn();
  Object.assign(service, {
    dataSource: { transaction: fn => fn(manager) },
    invoicePlanAllocationService: { replaceInvoiceAllocations: replace, recalcPlansForInvoice: jest.fn() },
  });
  return { service, manager, replace };
}

it('keeps omitted splits, rejects a smaller total and only clears explicit splits', async () => {
  const { service, manager, replace } = fixture();
  await service.updateInvoice(11, { notes: '更新备注' }, 1);
  expect(replace).not.toHaveBeenCalled();
  await expect(service.updateInvoice(11, { amount: 74.99 }, 1)).rejects.toThrow('已分摊');
  expect(manager.save).toHaveBeenCalledTimes(1);
  await service.updateInvoice(11, { plan_allocations: [] }, 1);
  expect(replace).toHaveBeenCalledWith(expect.not.objectContaining({ plan_allocations: [] }), 1, [], manager);
});

it('rejects even a cent beyond the invoice total', async () => {
  const plans = new InvoicePlanAllocationService();
  const manager: any = { find: async () => [{ id: 4, contract_id: 3, kit_id: 1 }] };
  await expect(plans.replaceInvoiceAllocations(
    Object.assign(new Invoice(), { id: 11, contract_id: 3, total_amount: 100 }),
    1, [{ plan_id: 4, allocated_amount: 100.01 }], manager
  )).rejects.toThrow('超过发票总额');
});
