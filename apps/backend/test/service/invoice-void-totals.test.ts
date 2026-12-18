import { ContractService } from '../../src/service/contract.service';

const makeInvoice = (overrides: Record<string, unknown>) => ({
  id: 1,
  invoice_number: 'INV1',
  total_amount: 0,
  bad_debt_amount: 0,
  status: 'sent',
  payments: [],
  ...overrides,
});

const makeContract = (amount: number, invoices: ReturnType<typeof makeInvoice>[]) => ({
  total_amount: amount,
  invoices,
});

describe('calculateFinancialStats excludes cancelled invoices', () => {
  const service = new ContractService();

  it('treats a single cancelled invoice as zero invoiced', () => {
    const contract = makeContract(100000, [
      makeInvoice({
        id: 1,
        invoice_number: 'INV1',
        total_amount: 30000,
        status: 'cancelled',
      }),
    ]);

    const stats = service.calculateFinancialStats(contract);

    expect(stats.invoicedAmount).toBe(0);
    expect(stats.uninvoicedAmount).toBe(100000);
    expect(stats.paidAmount).toBe(0);
    expect(stats.unpaidAmount).toBe(0);
    expect(stats.invoiceCount).toBe(0);
    expect(stats.billingStatus).toBe('pending_invoice');
  });

  it('only counts valid invoices when mixed with cancelled ones', () => {
    const contract = makeContract(100000, [
      makeInvoice({
        id: 1,
        invoice_number: 'INV1',
        total_amount: 50000,
        status: 'sent',
      }),
      makeInvoice({
        id: 2,
        invoice_number: 'INV2',
        total_amount: 30000,
        status: 'cancelled',
      }),
    ]);

    const stats = service.calculateFinancialStats(contract);

    expect(stats.invoicedAmount).toBe(50000);
    expect(stats.uninvoicedAmount).toBe(50000);
    expect(stats.invoiceCount).toBe(1);
  });
});

describe('contract invoice balances', () => {
  const service = new ContractService();
  it('keeps overpayments separate from open invoices and excludes drafts', () => {
    const stats = service.calculateFinancialStats(makeContract(300, [
      makeInvoice({ status: 'paid', total_amount: 100, payments: [{ status: 'completed', amount: 200 }] }),
      makeInvoice({ id: 2, total_amount: 100, payments: [{ status: 'pending', amount: 100 }] }),
      makeInvoice({ id: 3, total_amount: 100, status: 'draft' }),
    ]));
    expect(stats).toMatchObject({ invoicedAmount: 200, paidAmount: 200, unpaidAmount: 100, overpaidAmount: 100, uninvoicedAmount: 100, billingStatus: 'pending_payment' });
  });

  it('labels a settled partial invoice as remaining to invoice', () => {
    const stats = service.calculateFinancialStats({
      kit_id: 1,
      total_amount: 100000,
      invoices: [
        makeInvoice({
          kit_id: 1,
          total_amount: 30000,
          status: 'paid',
          payments: [{ kit_id: 1, status: 'completed', amount: 30000 }],
        }),
      ],
    });
    expect(stats).toMatchObject({
      billingStatus: 'partial_invoice',
      billingStatusText: '剩余待开票',
      invoicedAmount: 30000,
      uninvoicedAmount: 70000,
      unpaidAmount: 0,
    });
  });

  it('retains one cent collectible after a partial write-off', () => {
    const stats = service.calculateFinancialStats(makeContract(100, [
      makeInvoice({total_amount: 100, bad_debt_amount: 10, payments: [{status:'completed', amount: 89.99}]}),
    ]));
    expect(stats).toMatchObject({unpaidAmount: 0.01, billingStatus:'pending_payment'});
  });
});
