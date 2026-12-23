const assert = require('node:assert/strict');
const fs = require('node:fs/promises');

const origin = 'http://127.0.0.1:4178';
const stamp = '2026-12-14 10:00:00';
const customer = { id: 21, name: '合同客户甲', status: 'active', kit_id: 1 };
const kits = [1, 2].map(id => ({ id, name: id === 1 ? '甲套账' : '乙套账', code: `KIT${id}`, status: 'active', created_at: stamp }));
const user = { id: 1, username: 'fixture_admin', full_name: '隔离验证用户', role: 'admin', status: 'active' };
const plan = { id: 11, contract_id: 101, phase_name: '第一期', planned_amount: 1000, actual_invoiced_amount: 0, status: 'pending', pay_ratio: 100, planned_invoice_date: '2026-12-14', remind_days_before: 0 };
const contract = id => ({
  id, kit_id: id === 102 ? 2 : 1, contract_number: `CT-${id}`, customer_id: 21, customer,
  title: `合同 ${id} ${'很长的项目标题'.repeat(12)}`, total_amount: 1000, status: 'active',
  start_date: '2026-01-01', end_date: '2026-12-31', created_at: stamp, updated_at: stamp,
  is_renewable: true, renewal_reminder_days: '30', contract_type: id === 103 ? 'renewal' : 'main',
  previous_contract_id: id === 103 ? 100 : null,
  description: '合同描述', terms: '合同条款\n'.repeat(45), notes: '合同备注',
  billingStatus: 'pending_payment', billingStatusText: '待收款', invoicedAmount: 1000, paidAmount: 100,
  invoice_plans: [plan],
  contractTimeline: { chainId: 'fixture-chain', contractCount: 2, totalAmount: 2000, activeAmount: 1000, hasBrokenLink: false, hasCycle: false, items: [{ id: 100, contract_number: 'CT-100', title: '上一期合同', total_amount: 1000, status: 'completed', start_date: '2025-01-01', end_date: '2025-12-31' }, { id, contract_number: `CT-${id}`, title: '当前合同', total_amount: 1000, status: 'active', isCurrent: true }] },
});
const receipt = (id, invoiceId, status = 'completed') => ({
  id, invoice_id: invoiceId, amount: 100, payment_date: '2026-12-10', payment_method: 'bank_transfer',
  reference_number: `receipt-${invoiceId}`, status, created_at: stamp, updated_at: stamp,
  revision: 1, check_status: 'unchecked',
  allocations: [{ contract_id: 101, invoice_id: invoiceId, amount: 100, contract: contract(101), invoice: { invoice_number: `INV-${invoiceId}` } }],
});
const invoice = id => ({
  id, kit_id: 1, contract_id: 101, contract: contract(101), invoice_number: `INV-${id}`,
  amount: 1000, total_amount: 1000, tax_rate: 0, tax_amount: 0, due_date: '2026-12-31',
  status: id === 202 ? 'cancelled' : 'sent', created_at: stamp, updated_at: stamp,
  issue_date: `2026-12-${String(id % 100).padStart(2, '0')}`,
  payments: id === 205 ? [] : [receipt(id + 1000, id, id === 203 ? 'pending' : id === 204 ? 'failed' : 'completed')],
  plan_allocations: [], notes: '发票备注',
});
const reconciliation = id => ({ id, reconciliation_number: `REC-${id}`, invoice_id: 201, invoice: invoice(201), invoice_amount: 1000, paid_amount: id === 401 ? 100 : 1200, difference_amount: id === 401 ? 900 : 200, status: id === 401 ? 'underpaid' : 'overpaid', approval_status: 'pending', reconciled_at: stamp, created_at: stamp, updated_at: stamp, details: [] });
const pageOf = (items, url) => {
  const size = Number(url.searchParams.get('limit') || url.searchParams.get('pageSize') || 20);
  const page = Number(url.searchParams.get('page') || 1);
  return { items: items.slice((page - 1) * size, page * size), total: items.length, page, limit: size, totalPages: Math.ceil(items.length / size) };
};
const report = (type, url) => {
  const start = url.searchParams.get('startDate');
  const group = url.searchParams.get('groupBy');
  const fullYear = group === 'month' && start?.endsWith('-01-01') && url.searchParams.get('endDate') === `${start.slice(0, 4)}-12-31`;
  const year = start?.slice(0, 4) || '2024';
  const amount = { contracts: 1200, invoices: 900, payments: 700 }[type] || 0;
  const trend = Array.from({ length: fullYear ? 12 : 1 }, (_, index) => {
    const period = fullYear ? `${year}-${String(index + 1).padStart(2, '0')}` : group === 'year' ? year : start;
    const count = Number(!fullYear || index === 0);
    return { period, periodLabel: period, count, amount: count * amount, percentage: count * 100,
      checkedCount: count, pendingCount: 0, uncheckedCount: 0 };
  });
  return {
    summary: { totalCount: 1, totalAmount: amount, activeCount: 1, completedCount: 0, averageAmount: amount,
      paidAmount: 700, unpaidAmount: 200, overpaidAmount: 0, allocatedAmount: 700, unallocatedAmount: 0,
      uninvoicedAmount: 0, checkedCount: 1, pendingCount: 0, uncheckedCount: 0 },
    trend,
    statusDistribution: [{ status: 'active', statusLabel: '正常', count: 1, amount, percentage: 100 }],
    methodDistribution: [{ method: 'bank_transfer', methodLabel: '银行转账', count: 1, amount, percentage: 100 }],
  };
};
function tree() {
  let child;
  for (let n = 40; n >= 1; n--) child = { id: n, name: `${n}`.padStart(2, '0') + '长'.repeat(48), parent_id: n === 1 ? null : n - 1, sort_order: n, status: 'active', children: child ? [child] : [] };
  return [child, { id: 80, name: '可拖动分类', status: 'active', parent_id: null, children: [] }, { id: 81, name: '禁用'.repeat(25), status: 'disabled', parent_id: null, children: [] }];
}
const ok = data => ({ success: true, data });
const pause = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };

let activeState;
async function setup(page, login = true) {
  await fs.mkdir('/tmp/ledger-ui-check', { recursive: true });
  await fs.writeFile('/tmp/ledger-ui-check/upload.png', Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64'));
  const state = { requests: [], overrides: [], pageErrors: [], unexpected: [], emptyContracts: false, emptyReports: false, allKits: false, uploaded: false };
  activeState = state;
  state.hold = (method, route, response) => {
    const gate = pause(), started = pause(), finished = pause();
    let settled = false;
    finished.promise.then(() => { settled = true; });
    const entry = { method, route, response, gate, started, finished };
    state.overrides.push(entry);
    const bounded = promise => Promise.race([promise, new Promise((_, reject) => { const timer = setTimeout(() => { if (!settled) reject(new Error(`Fixture request timeout: ${method} ${route}`)); }, 8000); timer.unref?.(); })]);
    return { release: gate.resolve, get started() { return bounded(started.promise); }, get finished() { return bounded(finished.promise); } };
  };
  state.reply = (method, route, response) => { const held = state.hold(method, route, response); held.release(); return held; };
  const fallback = (method, route, url, body) => {
    if (route === '/auth/login') return ok({ token: 'isolated-ui-fixture', user, kits, defaultKit: kits[0] });
    if (route === '/auth/me') return ok(user);
    if (/^\/kits\/user\//.test(route)) return ok(route.endsWith('/2') ? [] : kits);
    if (route === '/kits') return ok(kits);
    if (route === '/users') return ok({ list: [user, { ...user, id: 2, username: 'second', full_name: '未授权用户' }], total: 2 });
    if (route === '/customers') return ok(pageOf([customer], url));
    if (/^\/customers\/\d+$/.test(route)) return ok(customer);
    if (route === '/contracts/previous-options') return ok([{ ...contract(100), status: 'completed' }]);
    if (route === '/contracts' && method === 'GET') return ok(pageOf(state.emptyContracts || url.searchParams.get('search') ? [] : [contract(101), contract(102)], url));
    if (route === '/contracts' && method === 'POST') return ok({ id: 104, ...body });
    if (/^\/contracts\/\d+$/.test(route)) {
      const id = Number(route.split('/').pop());
      return ok(method === 'PUT' ? { id, ...body } : {
        ...contract(id), invoices: [invoice(201)], invoiceCount: 1, uninvoicedAmount: 0,
        invoicePaidAmount: 100, receiptCount: 1, unpaidAmount: 900,
        invoiceStats: [{ id: 201, total_amount: 1000, paidAmount: 100, unpaidAmount: 900, overpaidAmount: 0 }],
      });
    }
    if (/\/(contracts|invoices)\/\d+\/attachments$/.test(route)) {
      if (method === 'POST') { state.uploaded = true; return ok({ attachment_id: 1, file_name: 'upload.png', file_type: 'image/png', file_size: 68, uploaded_at: stamp }); }
      return ok([]);
    }
    if (/\/invoice-plans$/.test(route)) return ok([plan]);
    if (route === '/invoices' && method === 'POST') return ok({ id: 210, ...body });
    if (route === '/invoices') return ok(pageOf([201, 202, 203, 204, 205, 206].map(invoice), url));
    if (/^\/invoices\/\d+$/.test(route)) return ok(method === 'PUT' ? { id: Number(route.split('/').pop()), ...body } : invoice(Number(route.split('/').pop())));
    if (/^\/payments\/\d+$/.test(route)) {
      const id = Number(route.split('/').pop());
      const history = [{ revision: 1, changed_by: 91, changed_by_name: '经办人甲', reason: '补充流水号', created_at: stamp, previous_data: { amount: 100, allocations: [] } }];
      return ok({ ...receipt(id, 201), history, invoice: invoice(201), payer_customer_id: id === 303 ? null : id === 302 ? 21 : 22, ...(id === 301 ? { payer_customer: { id: 22, name: '实际付款方乙' } } : {}) });
    }
    if (route === '/payments') return ok(pageOf(Array.from({ length: 40 }, (_, i) => ({ ...receipt(301 + i, 201), invoice: invoice(201) })), url));
    if (route === '/reconciliations/stats/summary') return ok({ total: 4, checked: 1, pending: 1, unchecked: 2, thisYear: 4 });
    if (route === '/reconciliations/checks/list') {
      const rows = ['unchecked', 'rejected', 'pending', 'approved'].map((check_status, index) => ({
        ...receipt(119 - index, 201), check_status, revision: 1 + index, payer_name: index ? customer.name : null,
        check_id: index || null, submitted_by: 1, submitter: '隔离验证用户', review_notes: index === 1 ? '补充回单' : null,
        amount: index ? 100 : 26000, links: index ? [] : [{ contract_id: 101, contract_number: 'CT-101', title: '运维协议', business_category_name: '技术服务', customer_name: customer.name,
          invoice_id: 201, invoice_number: 'INV-201', total_amount: 86000, amount: 26000, checked: 60000, received: 86000,
          receipts: [{ ...receipt(102, 201), amount: 60000, check_status: 'approved' }, { ...receipt(119, 201), amount: 26000, check_status }] }],
      }));
      rows[2].payer_name = '代付单位乙';
      rows[2].links = [{ contract_id: 101, contract_number: 'CT-101', title: '运维协议', business_category_name: null, customer_name: customer.name, invoice_id: null, amount: 100 }];
      const id = Number(url.searchParams.get('paymentId'));
      const selected = id ? rows.filter(r => r.id === id) : url.searchParams.get('status') === 'unchecked' ? rows.slice(0, 2) : rows;
      return ok({ ...pageOf(selected, url), requiresApproval: true, canApprove: true, approvers: ['隔离验证用户', '复核人'] });
    }
    if (/^\/reconciliations\/checks\/\d+\/history$/.test(route)) return ok([{ id: 22, amount: 100, payment_date: stamp, status: 'pending', submitted_at: stamp, submitter: '隔离验证用户', notes: '核对历史意见' }]);
    if (method === 'POST' && route === '/reconciliations/checks') return ok({ count: body.items.length, status: 'pending' });
    if (method === 'PUT' && route === '/reconciliations/checks/117/review') return ok({ status: body.approved ? 'approved' : 'rejected' });
    if (route === '/reconciliations') return ok(pageOf([401, 402].map(reconciliation), url));
    if (/^\/reconciliations\/\d+$/.test(route)) return ok(reconciliation(Number(route.split('/').pop())));
    if (route === '/business-categories') return ok(tree());
    if (route === '/business-categories/move') return ok(null);
    if (route.startsWith('/reports/')) {
      const type = route.split('/').pop();
      if (type === 'operations') return ok({ today: stamp.slice(0, 10), rows: [] });
      if (type === 'financial-summary') {
        const contracts = report('contracts', url), invoices = report('invoices', url), payments = report('payments', url);
        return ok({ contracts, invoices, payments, reconciliations: report('reconciliations', url),
          trend: contracts.trend.map(({ period, periodLabel, amount }, i) => ({
            period, periodLabel, contractAmount: amount, invoiceAmount: invoices.trend[i].amount, paymentAmount: payments.trend[i].amount,
          })),
          financialHealth: { activeRate: 100, allocationRate: 100, collectionEfficiency: 700 / 9, checkedRate: 100 } });
      }
      const data = report(type, url);
      if (state.emptyReports) data.trend = [];
      return ok(data);
    }
    if (route === '/statistics/available-years') return ok([2026]);
    if (route === '/statistics/dashboard') return ok({ customers: { total: 1, active: 1 }, contracts: { total: 1, active: 1, draft: 0, cancelled: 0, completed: 0, totalAmount: 1000 }, invoices: { totalCount: 1, overdueAmount: 0, paid: 0, overdue: 0, totalAmount: 1000 }, payments: { unallocatedAmount: 0, total: 1, completed: 1, totalAmount: 100 }, summary: { totalRevenue: 1000, invoicedAmount: 1000, paidAmount: 100, unpaidAmount: 900, uninvoicedAmount: 0, activeCustomers: 1, activeContracts: 1 } });
    if (route === '/statistics/revenue/trend') return ok(Array.from({ length: 12 }, (_, i) => ({ monthName: `${i + 1}月`, revenue: 1000, payments: 100 })));
    if (route === '/statistics/customers/contribution') return ok([{ name: customer.name, total: 1000 }]);
    if (route.endsWith('/status') && route.startsWith('/statistics/')) return ok([{ status: 'active', count: 1 }]);
    if (route === '/statistics/aging-analysis') return ok({ totalInvoices: 1, summary: [{ bucket: 'current', bucketLabel: '未到期', amount: 900, percentage: 100 }] });
    if (route === '/reminders') return ok({ total: 2, high: 1, medium: 0, low: 1, items: [{ id: 101, type: 'contract_renewal', occurrence: 'renewal-101', dueDate: '2026-12-31', actionUrl: '/contracts/101', category: 'fulfillment', targetId: 101, targetType: 'contract', title: '合同即将到期', description: '联系续签', priority: 'low', daysUntilDue: 17, contractNumber: 'CT-101', customerName: customer.name, amount: 1000 }, { id: 201, type: 'payment_collection', occurrence: 'invoice-201', dueDate: '2026-12-16', actionUrl: '/invoices/201', category: 'payment', targetId: 201, targetType: 'invoice', title: '需要跟进收款', description: 'INV-201', invoiceNumber: 'INV-201', priority: 'high', daysUntilDue: 2, customerName: customer.name, amount: 900 }] });
    if (/^\/attachments\/\d+\/base64$/.test(route)) return ok({ base64: Buffer.from('%PDF-1.4\n1 0 obj <</Type/Catalog/Pages 2 0 R>> endobj\n2 0 obj <</Type/Pages/Count 0/Kids []>> endobj\ntrailer <</Root 1 0 R>>\n%%EOF').toString('base64'), file_name: 'fixture.pdf' });
    state.unexpected.push(`${method} ${route}`);
    return { success: false, message: `未配置隔离接口 ${method} ${route}` };
  };
  page.on('pageerror', error => state.pageErrors.push(error.message));
  await page.setRequestInterception(true);
  page.on('request', async request => {
    try {
      const url = new URL(request.url());
      if (/^\/api\/v\d+(?=\/)/.test(url.pathname)) {
        const route = url.pathname.replace(/^\/api\/v\d+/, '');
        const method = request.method();
        let body;
        try { body = JSON.parse(request.postData() || 'null'); } catch { body = request.postData(); }
        state.requests.push({ method, route, url: request.url(), body, headers: request.headers() });
        const index = state.overrides.findIndex(item => item.method === method && item.route === route);
        const entry = index >= 0 ? state.overrides.splice(index, 1)[0] : null;
        const result = entry?.response ?? { body: fallback(method, route, url, body) };
        if (entry) { entry.started.resolve(); await entry.gate.promise; }
        if (result.abort) await request.abort('failed');
        else await request.respond({ status: result.status || 200, contentType: 'application/json', body: JSON.stringify(result.body) });
        entry?.finished.resolve();
        return;
      }
      if (url.origin === origin || ['blob:', 'data:', 'chrome:', 'chrome-extension:'].includes(url.protocol)) return request.continue();
      if (request.resourceType() === 'image') return request.respond({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"/>' });
      if (url.hostname === 'fonts.googleapis.com') return request.respond({ contentType: 'text/css', body: '' });
      state.unexpected.push(request.url());
      await request.abort();
    } catch (error) { state.pageErrors.push(`fixture: ${error.message}`); }
  });
  await page.evaluateOnNewDocument(url => { window.__APP_CONFIG__ = { API_BASE_URL: `${url}/api/v1` }; }, origin);
  await page.setViewport({ width: 1280, height: 900, deviceScaleFactor: 1 });
  state.page = page;
  page.__ledgerFixture = state;
  if (!login) return;
  await page.goto(`${origin}/login`, { waitUntil: 'networkidle0' });
  if (new URL(page.url()).pathname === '/login') {
    await visible(page, '.login-form input[placeholder="用户名"]');
    assert.deepEqual(await page.$$eval('.login-form .el-form-item__label', els => els.map(el => el.textContent.trim())), ['用户名', '密码']);
    await visible(page, '.poster .ledger-brand img');
    await button(page, '立即注册', '.login-footer');
    await visible(page, '.register-form');
    await button(page, '取消', '.el-dialog');
    await gone(page, '.register-form');
    await fill(page, '.login-form input[placeholder="用户名"]', 'fixture_admin');
    await fill(page, '.login-form input[placeholder="密码"]', 'fixture-login-value');
    await button(page, '登录', '.login-form');
    await page.waitForFunction(() => location.pathname === '/dashboard');
  }
  await checkDashboard(page);
  return { loggedIn: true, isolation: origin };
}

async function checkDashboard(page) {
  await visible(page, '.dashboard .date');
  assert.deepEqual(await page.$$eval('.sidebar-menu .el-menu-item-group__title',
    els => els.map(el => el.textContent.trim())), ['业务管理', '收款与发票', '系统管理']);
  assert.equal(await page.$eval('.crumbs [aria-current]', el => el.textContent.trim()), '仪表板');
  const sections = await page.$$eval('.dashboard .pair h3', els => els.map(el => el.textContent.trim()));
  assert.deepEqual(sections.map(s => s.split(' ')[0]), ['开票与到账趋势', '发票应收账龄', '合同续签提醒', '待处理事项']);
  assert.equal(await page.$eval('.dashboard .date + .record + a', el => el.pathname), '/contracts/101');
  const dueInvoice = await page.$$eval('.dashboard .row .record',
    rows => rows.find(row => row.textContent.includes('到期发票'))?.innerText);
  assert(dueInvoice?.includes(customer.name) && dueInvoice.includes('INV-201') && dueInvoice.includes('900.00'));
  assert.equal(await page.$eval('.layout-main', el => el.scrollWidth <= el.clientWidth), true);
}

async function visible(page, selector) { await page.waitForSelector(selector, { visible: true, timeout: 5000 }); }
async function gone(page, selector) { await page.waitForFunction(s => ![...document.querySelectorAll(s)].some(el => el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden'), { timeout: 5000 }, selector); }
async function fill(page, selector, value) { await visible(page, selector); await page.click(selector, { clickCount: 3 }); await page.keyboard.down('Control'); await page.keyboard.press('KeyA'); await page.keyboard.up('Control'); await page.keyboard.press('Backspace'); await page.keyboard.type(String(value)); await page.keyboard.press('Tab'); }
async function button(page, text, scope = 'body') {
  await page.waitForFunction(() => !document.querySelector('[class*="-leave-active"], [class*="-enter-active"]'), { timeout: 5000 });
  const handles = await page.$$(`${scope} button`);
  for (const handle of handles) {
    if (await handle.evaluate((el, t) => el.textContent.trim() === t && el.getClientRects().length > 0, text)) { await handle.click(); return; }
  }
  throw new Error(`Button not found: ${scope} ${text}`);
}
async function choose(page, selector, text) {
  await page.click(selector);
  await page.waitForFunction(text => [...document.querySelectorAll('.el-select-dropdown__item')].some(el => el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden' && el.textContent.includes(text)), { timeout: 5000 }, text);
  await page.waitForFunction(() => ![...document.querySelectorAll('.el-select__popper')].some(el => /(?:enter|leave)-(?:active|from|to)/.test(el.className)), { timeout: 5000 });
  const options = await page.$$('.el-select-dropdown__item');
  for (const option of options) {
    if (await option.evaluate((el, t) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden' && el.textContent.includes(t), text)) {
      await option.click();
      await gone(page, '.el-select__popper');
      return;
    }
  }
  throw new Error(`Option not found: ${text}`);
}
async function go(page, route, selector) { await page.goto(origin + route, { waitUntil: 'networkidle0' }); if (selector) await visible(page, selector); }
async function textHas(page, text, selector = 'body') { await page.waitForFunction((s, t) => document.querySelector(s)?.textContent.includes(t), { timeout: 5000 }, selector, text); }
const countRequests = (state, method, route) => state.requests.filter(r => r.method === method && r.route === route).length;
async function screenshot(page, name) { await page.screenshot({ path: `/tmp/ledger-ui-check/${name}.png`, fullPage: false }); }
async function description(page, label) { return page.$$eval('.el-descriptions__label', (els, label) => els.find(el => el.textContent.trim() === label)?.nextElementSibling?.textContent.trim(), label); }

async function finance(page) {
  const s = activeState;
  await go(page, '/invoices/create?contractId=101&planId=11&amount=100&issueDate=2026-12-14', '.form-actions');
  const create = s.hold('POST', '/invoices');
  await page.click('.form-actions button.el-button--primary', { clickCount: 2 });
  await create.started;
  assert.equal(countRequests(s, 'POST', '/invoices'), 1);
  create.release();
  await textHas(page, '完成', '.form-actions');
  const input = await page.$('.file-upload input[type="file"]');
  await input.uploadFile('/tmp/ledger-ui-check/upload.png');
  await textHas(page, 'upload.png', '.attachment-list');
  assert.equal(s.uploaded, true);
  await fill(page, 'input[placeholder="请输入发票金额"]', '250');
  await fill(page, 'input[placeholder="请选择到期日期"]', '2027-01-31');
  await fill(page, 'textarea[placeholder="请输入发票描述（发票号等）"]', '创建后修改描述');
  await fill(page, 'textarea[placeholder="请输入备注信息"]', '第一行\n第二行');
  await fill(page, 'input[placeholder="请选择开票日期"]', '');
  await button(page, '完成', '.form-actions');
  await textHas(page, '请选择开票日期', '.el-form-item__error');
  assert.equal(countRequests(s, 'PUT', '/invoices/210'), 0);
  await fill(page, 'input[placeholder="请选择开票日期"]', '2026-12-15');
  await fill(page, '.plan-allocation-box input[role="spinbutton"]', '500');
  await button(page, '完成', '.form-actions');
  await textHas(page, '超过发票总额', '.el-message');
  assert.equal(countRequests(s, 'PUT', '/invoices/210'), 0);
  await fill(page, '.plan-allocation-box input[role="spinbutton"]', '200');
  for (const response of [{ body: { success: false, message: '隔离业务失败' } }, { status: 500, body: { message: '隔离 HTTP 失败' } }, { abort: true }]) {
    const reply = s.reply('PUT', '/invoices/210', response);
    await button(page, '完成', '.form-actions');
    await reply.finished;
    await page.waitForFunction(() => !document.querySelector('.form-actions button.el-button--primary').disabled);
    assert.equal(new URL(page.url()).pathname, '/invoices/create');
    assert.equal(await page.$eval('input[placeholder="请输入发票金额"]', el => el.value), '250.00');
    assert.equal(await page.$eval('textarea[placeholder="请输入备注信息"]', el => el.value), '第一行\n第二行');
  }
  await screenshot(page, 'invoice-complete-retains-values');
  const save = s.hold('PUT', '/invoices/210');
  await page.click('.form-actions button.el-button--primary', { clickCount: 2 });
  await save.started;
  assert.equal(countRequests(s, 'PUT', '/invoices/210'), 4);
  save.release();
  await page.waitForFunction(() => location.pathname === '/invoices');
  const request = s.requests.filter(r => r.method === 'PUT' && r.route === '/invoices/210').at(-1);
  assert.equal(request.body.amount, 250);
  assert.equal(request.body.issue_date, '2026-12-15');
  assert.equal(request.body.due_date, '2027-01-31');
  assert.equal(request.body.description, '创建后修改描述');
  assert.equal(request.body.notes, '第一行\n第二行');
  assert.deepEqual(request.body.plan_allocations, [{ plan_id: 11, allocated_amount: 200 }]);
  assert.equal(countRequests(s, 'POST', '/invoices'), 1);
  for (const id of [201, 202, 203, 204]) {
    await go(page, `/invoices/${id}`, '.el-descriptions');
    const labels = await page.$$eval('button', els => els.filter(el => el.getClientRects().length).map(el => el.textContent.trim()));
    assert.equal(labels.includes('登记收款'), id !== 202);
    if (id !== 202) {
      await button(page, '更多', '.page-header');
      await visible(page, '.el-dropdown-menu__item');
      const canVoid = await page.$$eval('.el-dropdown-menu__item', items => items.some(el => el.textContent.trim() === '作废' && !el.classList.contains('is-disabled')));
      assert.equal(canVoid, id === 204);
      await page.keyboard.press('Escape');
    }
    if (id === 201) {
      await button(page, '登记收款', '.page-header');
      await page.waitForFunction(() => location.pathname === '/payments/create');
      assert.equal(new URL(page.url()).searchParams.get('invoiceId'), '201');
    }
  }
  for (const [id, payer] of [[301, '实际付款方乙'], [302, '合同客户甲'], [303, '未登记'], [304, '付款方名称缺失']]) {
    await go(page, `/payments/${id}`, '.el-descriptions');
    await textHas(page, '合同客户甲', '.sheet .el-table__body');
    assert.equal(await description(page, '实际付款方'), payer);
    await textHas(page, '经办人甲', '.page-container');
  }
  await go(page, '/payments', '.el-table__body tr');
  await page.hover('.ledger .el-table');
  await page.mouse.wheel({ deltaX: 1200 });
  const fixed = await page.$$eval('td[class*="fixed-column--right"]', els => els.map(el => ({ right: el.getBoundingClientRect().right, text: el.textContent })));
  assert(fixed.length && fixed.every(el => el.right <= 1280 && el.text.includes('查看')));
  await screenshot(page, 'payment-fixed-actions');
  await page.click('.el-pagination .btn-next');
  await textHas(page, 'PAY-321', '.el-table__body');
  assert(s.requests.some(r => r.route === '/payments' && new URL(r.url).searchParams.get('page') === '2'));
  return { invoiceSaveAndFailures: 'pass', continuedPaymentsAndVoidRules: 'pass', payerVariants: 4, fixedActionsAndPagination: 'pass' };
}

async function reconciliations(page) {
  const s = activeState;
  const list = '/reconciliations/checks/list';
  const dialog = '[role="dialog"][aria-label="核对收款"] .el-dialog';
  const review = '[role="dialog"][aria-label="审批对账"] .el-dialog';
  await go(page, '/reconciliations', '.el-table__body tr');
  await textHas(page, '合同客户：合同客户甲', '.checks .el-table__body tr:first-child');
  const firstReceipt = await page.$eval('.checks .el-table__body tr:first-child', el => el.innerText);
  assert(firstReceipt.includes('运维协议 · 技术服务') && firstReceipt.includes('INV-201'));
  assert(!firstReceipt.includes('CT-101'));
  await textHas(page, '运维协议 · 未分类', '.checks .el-table__body tr:nth-child(3)');
  await button(page, '查看', '.checks .el-table__body tr:first-child');
  await textHas(page, '实际付款方未登记', '.detail dl');
  await textHas(page, '合同客户合同客户甲', '.detail dl');
  await textHas(page, '运维协议', '.detail .el-table__body');
  assert.equal(new URL(page.url()).pathname, '/reconciliations/119');
  await button(page, '返回', '.detail .page-header');
  await textHas(page, '代付单位乙', '.checks .el-table__body');
  const stale = s.hold('GET', list, { body: ok({ items: [], total: 0, approvers: [] }) });
  await button(page, '查询'); await stale.started;
  await button(page, '待核对收款', '.page-header');
  await textHas(page, '已收齐 · 尾款');
  stale.release(); await stale.finished;
  await gone(page, '.checks .el-loading-mask');
  assert.equal(await page.$eval('.page-header button.el-button--primary', el => el.disabled), true);
  await page.click('.el-table__body tr:first-child .el-checkbox');
  await textHas(page, '60,000.00', '.progress');
  await button(page, '核对所选');
  await textHas(page, 'PAY-102', dialog);
  await textHas(page, '合同客户：合同客户甲', dialog);
  await textHas(page, '26,000.00', dialog);
  await button(page, '取消', dialog); await gone(page, dialog);
  await button(page, '重提', '.el-table__body tr:nth-child(2)');
  await textHas(page, '补充回单', dialog);
  await button(page, '取消', dialog); await gone(page, dialog);
  await page.click('.el-table__body tr:nth-child(2) .el-checkbox');
  await button(page, '批量核对', '.page-header');
  await textHas(page, '26,100.00', dialog);
  await screenshot(page, 'reconciliation-valid-selection');
  await button(page, '提交核对', dialog); await gone(page, dialog);
  const submission = s.requests.find(r => r.method === 'POST' && r.route === '/reconciliations/checks');
  assert.deepEqual(submission.body.items, [{ paymentId: 119, revision: 1 }, { paymentId: 118, revision: 2 }]);
  await go(page, '/reconciliations/117?payment=1', '.check-history');
  await textHas(page, '核对历史意见');
  await button(page, '审批', '.page-header');
  await textHas(page, '本人审批', review);
  await textHas(page, '代付单位乙', review);
  await textHas(page, '合同客户甲', review);
  await page.click(`${review} .el-radio:last-child`);
  await fill(page, `${review} textarea`, '补充凭据');
  await button(page, '确认审批', review); await gone(page, review);
  assert.deepEqual(s.requests.find(r => r.route === '/reconciliations/checks/117/review').body,
    { revision: 3, approved: false, notes: '补充凭据' });
  await go(page, '/reconciliations/401', '.el-descriptions');
  await textHas(page, 'REC-401');
  await textHas(page, '只读');
  assert.deepEqual(await page.$$eval('.page-header button', els => els.map(el => el.textContent.trim())), ['返回']);
  assert.deepEqual(s.pageErrors, []);
  assert.deepEqual(s.unexpected, []);
  return { staleResponse: 'pass', perReceiptRevision: 'pass', paidTail: 'pass', returnReview: 'pass', readonlyLegacy: 'pass' };
}

async function contracts(page) {
  const s = activeState;
  await go(page, '/contracts', '.view-switcher');
  await page.click('.view-switcher .el-segmented__item:last-child');
  await visible(page, '.contract-card');
  assert.equal(await page.$('.contract-card .kit-tag'), null);
  await choose(page, '.kit-selector .el-select', '全部套账');
  await visible(page, '.contract-card');
  await textHas(page, '甲套账', '.contracts-grid');
  await textHas(page, '乙套账', '.contracts-grid');
  assert(s.requests.some(r => r.route === '/contracts' && new URL(r.url).searchParams.get('viewAll') === 'true'));
  await fill(page, 'input[placeholder="搜索合同编号或标题"]', '不存在');
  await textHas(page, '没有符合筛选条件的合同', '.card-empty-state');
  await choose(page, '.table-search .el-select', customer.name);
  await page.click('.filter-group:first-of-type .el-segmented__item:nth-child(3)').catch(async () => {
    await page.click('.filter-group .el-segmented__item:nth-child(3)');
  });
  const filters = await page.$$('.filter-group');
  await (await filters[1].$$('.el-segmented__item'))[2].click();
  await textHas(page, '没有符合筛选条件的合同', '.card-empty-state');
  await button(page, '清空筛选');
  await visible(page, '.contract-card');
  const reset = s.requests.filter(r => r.route === '/contracts').at(-1);
  const query = new URL(reset.url).searchParams;
  assert.equal(query.get('page'), '1'); assert.equal(query.get('viewAll'), 'true');
  for (const key of ['search', 'customerId', 'status', 'billingStatus']) assert(!query.get(key));
  s.emptyContracts = true;
  await go(page, '/contracts', '.card-empty-state');
  await textHas(page, '新建第一个合同', '.card-empty-state');
  s.emptyContracts = false;
  await go(page, '/contracts', '.contract-card');
  const link = await page.$('.contract-card a[href="/contracts/101"]');
  await link.focus(); await page.keyboard.press('Enter');
  await page.waitForFunction(() => location.pathname === '/contracts/101');
  await visible(page, '.contract-detail .invoice-grid');
  await page.click('#tab-relations');
  await visible(page, '.contract-timeline');
  assert.equal(await page.$eval('.sidebar-menu .is-active', el => el.textContent.trim()), '合同管理');
  const timelineLink = await page.$('.contract-timeline a[href="/contracts/100"]');
  assert(timelineLink);
  await timelineLink.focus(); await page.keyboard.press('Enter');
  await page.waitForFunction(() => location.pathname === '/contracts/100');
  await go(page, '/contracts', '.contract-card');
  const delayed = s.hold('GET', '/contracts/101');
  await button(page, '去收款', '.contract-card');
  await delayed.started;
  delayed.release(); await delayed.finished;
  await visible(page, '#payments');
  await page.waitForFunction(() => document.querySelector('#payments').getBoundingClientRect().top < 250);
  assert.equal(new URL(page.url()).hash, '#payments');
  assert.match(await page.$eval('#payments .el-tabs__item.is-active', el => el.textContent.trim()), /^发票与收款\s+1$/);
  assert.equal(await page.evaluate(() => window.scrollY), 0);
  await screenshot(page, 'contract-payment-deep-link');
  for (const id of [103, 101]) {
    await go(page, `/contracts/${id}/edit`, '.contract-form-container');
    await gone(page, '.contract-form-container .el-loading-mask');
    assert.equal(await page.$$eval('.el-form-item__label', els => els.filter(el => ['被续签的旧合同', '关联旧合同'].includes(el.textContent.trim())).length), 1);
    if (id === 103) {
      const input = '#' + await page.$$eval('.el-form-item', els => els.find(el => el.querySelector('label')?.textContent.trim() === '被续签的旧合同').querySelector('input').id);
      await page.hover(input);
      const wrapper = await page.$(input);
      const clear = await wrapper.evaluateHandle(el => el.closest('.el-select').querySelector('.el-select__clear, .el-select__suffix .el-icon:last-child'));
      await clear.asElement().click();
      const before = countRequests(s, 'PUT', '/contracts/103');
      await button(page, '保存', '.step-actions');
      await textHas(page, '请选择需要续签的旧合同', '.el-form-item__error');
      assert.equal(countRequests(s, 'PUT', '/contracts/103'), before);
      await choose(page, input, 'CT-100');
      await button(page, '保存', '.step-actions');
      await page.waitForFunction(() => location.pathname === '/contracts');
      assert.equal(s.requests.filter(r => r.route === '/contracts/103' && r.method === 'PUT').at(-1).body.previous_contract_id, 100);
    }
  }
  await go(page, '/contracts/create', '.purpose-group');
  await page.click('.purpose-group .el-radio-button:nth-child(4)');
  await button(page, '下一步', '.step-actions');
  const customerControl = '#' + await page.$$eval('.el-form-item', els => els.find(el => el.querySelector('label')?.textContent.trim() === '客户').querySelector('input').id);
  await choose(page, customerControl, customer.name);
  await fill(page, 'input[placeholder="请输入合同标题"]', '续签验证合同');
  await fill(page, 'input[placeholder="请输入合同金额"]', '1000');
  await fill(page, 'input[placeholder="请选择开始日期"]', '2026-12-14');
  await fill(page, 'input[placeholder="请选择结束日期"]', '2027-12-14');
  await fill(page, 'textarea[placeholder="请输入合同描述"]', '第一行\n第二行');
  await fill(page, 'textarea[placeholder="请输入合同条款"]', '第一行\n第二行');
  await fill(page, 'textarea[placeholder="请输入备注信息"]', '第一行\n第二行');
  await button(page, '下一步', '.step-actions');
  await textHas(page, '请选择需要续签的旧合同', '.el-form-item__error');
  const source = '#' + await page.$$eval('.el-form-item', els => els.find(el => el.querySelector('label')?.textContent.trim() === '被续签的旧合同').querySelector('input').id);
  await choose(page, source, 'CT-100');
  await button(page, '下一步', '.step-actions');
  await visible(page, '.confirmation-multiline');
  assert.deepEqual(await page.$$eval('.confirmation-multiline', els => els.map(el => ({ text: el.textContent, whitespace: getComputedStyle(el).whiteSpace }))), Array.from({ length: 3 }, () => ({ text: '第一行\n第二行', whitespace: 'pre-wrap' })));
  await screenshot(page, 'contract-renewal-confirmation');
  await button(page, '确认并保存', '.step-actions');
  await page.waitForFunction(() => location.pathname === '/contracts');
  const submitted = s.requests.find(r => r.route === '/contracts' && r.method === 'POST').body;
  assert.equal(submitted.previous_contract_id, 100);
  for (const key of ['description', 'terms', 'notes']) assert.equal(submitted[key], '第一行\n第二行');
  await choose(page, '.kit-selector .el-select', '甲套账');
  await visible(page, '.contract-card');
  assert(!(await page.$eval('.contracts-grid', el => el.textContent.includes('乙套账'))));
  return { allKitIdentityAndResetScope: 'pass', cardAndTimelineKeyboardLinks: 'pass', delayedPaymentAnchor: 'pass', renewalEditAndCreateRequiredSource: 'pass', multilineConfirmation: 'pass' };
}

async function renewals(page) {
  const s = activeState;
  const account = { ...customer, id: 22, name: '合同客户乙' };
  const first = { ...contract(20), customer_id: account.id, customer: account, title: '维护服务',
    business_category_id: 5,
    project_owner: '李四', total_amount: '6800.50', terms: '按月维护', renewal_reminder_days: '60' };
  const second = { ...first, id: 101, contract_number: 'CT-101', title: '技术支持', total_amount: 4200, terms: '按季服务' };
  const detail = { ...account, contracts: [first, second], standaloneContracts: [first, second] };
  const customerPath = `/customers/${account.id}`;
  const title = 'input[placeholder="请输入合同标题"]';
  const amount = 'input[placeholder="请输入合同金额"]';
  const source = '.contract-form-container .el-form-item:nth-child(2) .el-select';
  const field = selector => page.$eval(selector, el => el.value);
  const options = () => s.reply('GET', '/contracts/previous-options', { body: ok([first, second]) });
  const writes = () => s.requests.filter(r => r.method !== 'GET').length;
  const before = writes();

  s.reply('GET', customerPath, { body: ok(detail) });
  await go(page, customerPath, '.contracts-section .contract-card');
  s.reply('GET', customerPath, { body: ok(detail) });
  await button(page, '新建合同', '.contracts-section');
  await textHas(page, account.name, '.form-description');
  await gone(page, '.contract-form-container .el-loading-mask');
  await page.click('.purpose-group .el-radio-button:nth-child(4)');
  const candidates = options();
  await button(page, '下一步', '.step-actions');
  await candidates.finished;
  await textHas(page, account.name, '.form-grid .el-select');
  assert.equal(await field(title), '');
  await choose(page, source, first.contract_number);
  assert.equal(await field(title), first.title);
  assert.equal(Number(await field(amount)), 6800.5);
  await fill(page, title, '手填的新标题');
  await choose(page, source, second.contract_number);
  assert.equal(await field(title), '手填的新标题');
  assert.equal(Number(await field(amount)), second.total_amount);
  assert.equal(await field('textarea[placeholder="请输入合同条款"]'), second.terms);
  s.reply('GET', customerPath, { body: ok(detail) });
  await button(page, '取消', '.step-actions');
  await visible(page, '.contracts-section .contract-card');

  s.reply('GET', customerPath, { body: ok(detail) });
  options();
  const categoryTree = [{ id: 1, name: '服务', children: [{ id: 5, name: '年度维护' }] }, { id: 6, name: '咨询' }];
  s.reply('GET', '/business-categories', { body: ok(categoryTree) });
  await button(page, '续签此合同', '.contracts-section .contract-card');
  await page.waitForFunction((selector, expected) => document.querySelector(selector)?.value === expected,
    { timeout: 5000 }, title, first.title);
  await gone(page, '.contract-form-container .el-loading-mask');
  await textHas(page, first.contract_number, source);
  assert.equal(writes(), before);
  for (const name of ['开始日期', '结束日期']) assert.equal(await field(`input[placeholder="请选择${name}"]`), '');
  assert.equal(await field('textarea[placeholder="请输入备注信息"]'), '');
  await screenshot(page, 'contract-renewal-prefilled');
  await fill(page, 'input[placeholder="请选择开始日期"]', '2027-01-01');
  await fill(page, 'input[placeholder="请选择结束日期"]', '2027-12-31');
  await button(page, '下一步', '.step-actions');
  await textHas(page, first.contract_number, '.el-descriptions');
  assert.equal(await description(page, '客户'), account.name);
  assert.equal(await description(page, '项目负责人'), first.project_owner);
  assert.equal(await description(page, '业务分类'), '年度维护');
  s.reply('GET', '/business-categories', { body: ok(categoryTree) });
  await button(page, '上一步', '.step-actions');
  const categoryControl = '.contract-form-container .el-form-item:nth-child(3) .el-select';
  await textHas(page, '年度维护', categoryControl);
  await choose(page, categoryControl, '咨询');
  await button(page, '下一步', '.step-actions');
  await textHas(page, first.contract_number, '.el-descriptions');
  assert.equal(await description(page, '业务分类'), '咨询');
  await button(page, '确认并保存', '.step-actions');
  await page.waitForFunction(() => location.pathname === '/contracts');
  const saved = s.requests.filter(r => r.method === 'POST' && r.route === '/contracts').at(-1).body;
  assert.equal(writes(), before + 1);
  assert.equal(saved.customer_id, account.id);
  assert.equal(saved.previous_contract_id, first.id);
  assert.equal(saved.contract_type, 'renewal');
  assert.equal(saved.business_category_id, 6);
  assert.equal(saved.total_amount, 6800.5);
  assert.equal(saved.renewal_reminder_days, '60');
  assert.equal(saved.start_date, '2027-01-01');
  assert.equal(saved.end_date, '2027-12-31');
  for (const key of ['id', 'contract_number', 'invoices', 'invoice_plans', 'paidAmount', 'status']) {
    assert.equal(saved[key], undefined);
  }

  s.reply('GET', customerPath, { body: ok(detail) });
  s.reply('GET', '/contracts/previous-options', { body: ok([second]) });
  await go(page, `/contracts/create?customerId=${account.id}&previousContractId=${first.id}`, title);
  assert.equal(await field(title), '');
  await button(page, '下一步', '.step-actions');
  await textHas(page, '请选择需要续签的旧合同', '.el-form-item__error');
  assert.equal(writes(), before + 1);
  assert.equal(s.pageErrors.length, 0);
  assert.equal(s.unexpected.length, 0);
  return { customer: 'pass', switchSource: 'pass', cancel: 'pass', directRenewal: 'pass', unavailableSource: 'pass' };
}

async function common(page) {
  const s = activeState;
  for (const width of [1280, 1440]) {
    await page.setViewport({ width, height: 900, deviceScaleFactor: 1 });
    await go(page, '/kits', '.el-table__body tr');
    await button(page, '用户授权', '.el-table__body tr:first-child');
    const d = '[role="dialog"][aria-label="用户授权"] .el-dialog';
    await visible(page, `${d} .el-transfer-panel`);
    const geometry = await page.$eval(d, el => {
      const box = node => { const r = node.getBoundingClientRect(); return { x: r.x, y: r.y, right: r.right, width: r.width }; };
      return { dialog: box(el), panels: [...el.querySelectorAll('.el-transfer-panel')].map(box) };
    });
    assert.equal(geometry.dialog.width, 720);
    assert.equal(geometry.panels[0].y, geometry.panels[1].y);
    assert(geometry.panels.every(p => p.x >= geometry.dialog.x && p.right <= geometry.dialog.right));
    await screenshot(page, `kit-authorization-${width}`);
    await button(page, '取消', d); await gone(page, d);
    await go(page, '/business-categories', '.tree-node-name');
    const longNames = await page.$$eval('.tree-node-name', els => els.map(el => ({ title: el.title, clipped: el.scrollWidth > el.clientWidth, ellipsis: getComputedStyle(el).textOverflow })));
    assert(longNames.some(el => el.title.length === 50 && el.clipped && el.ellipsis === 'ellipsis'));
    await page.focus('.el-tree-node');
    await page.keyboard.press('Tab');
    const focused = await page.evaluate(() => ({ tag: document.activeElement.tagName, opacity: getComputedStyle(document.activeElement.closest('.tree-node-actions')).opacity }));
    assert.equal(focused.tag, 'BUTTON');
    await page.waitForFunction(() => getComputedStyle(document.activeElement.closest('.tree-node-actions')).opacity === '1');
    assert(await page.$eval('.tree-container', el => el.scrollWidth > el.clientWidth));
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    await screenshot(page, `category-long-names-${width}`);
    const rootRow = '.el-tree > .el-tree-node:first-child > .el-tree-node__content';
    await page.click(`${rootRow} .el-tree-node__expand-icon`);
    await gone(page, '.el-tree > .el-tree-node:first-child > .el-tree-node__children');
    const source = await page.$('.el-tree > .el-tree-node:nth-child(2) > .el-tree-node__content');
    const target = await page.$(rootRow);
    const from = await source.boundingBox(), to = await target.boundingBox();
    await page.mouse.move(from.x + 90, from.y + 20);
    await page.mouse.down();
    await page.mouse.move(to.x + 90, to.y + 20, { steps: 12 });
    await page.mouse.up();
    await page.waitForFunction(() => document.querySelector('.el-message--success')?.textContent.includes('移动成功'), { timeout: 5000 });
    assert(s.requests.some(r => r.route === '/business-categories/move' && r.body.nodeId === 80));
    await go(page, '/reports', '.report-filter');
    for (const label of ['合同报表', '发票报表', '收款报表', '对账报表', '财务汇总']) {
      const tabs = await page.$$('.el-tabs__item');
      for (const tab of tabs) if (await tab.evaluate((el, text) => el.textContent.trim() === text, label)) await tab.click();
      await page.waitForFunction(() => [...document.querySelectorAll('.report-filter')].some(el => el.getClientRects().length));
      const scope = '.el-tab-pane[aria-hidden="false"]';
      const root = await page.$(scope) ? scope : '.el-tab-pane:not([style*="display: none"])';
      for (const [name, value] of [['按日', 'day'], ['按月', 'month'], ['按季度', 'quarter'], ['按年', 'year']]) {
        await choose(page, `${root} .group-by-filter .el-select`, name);
        await button(page, '查询', `${root} .report-filter`);
        await page.waitForNetworkIdle({ idleTime: 60, timeout: 5000 });
        const last = s.requests.filter(r => r.route.startsWith('/reports/')).at(-1);
        assert.equal(new URL(last.url).searchParams.get('groupBy'), value);
        const field = await page.$eval(`${root} .group-by-filter`, el => ({ width: el.getBoundingClientRect().width, associated: el.querySelector('label').control === el.querySelector('input') }));
        assert.equal(field.width, 150); assert.equal(field.associated, true);
      }
    }
    await screenshot(page, `report-dimensions-${width}`);
  }
  await go(page, '/reports', '.financial-report .report-stats');
  await page.click('#tab-contract');
  await visible(page, '.contract-report .report-table');
  const held = s.hold('GET', '/reports/contracts');
  await button(page, '查询', '.contract-report .report-filter'); await held.started;
  await visible(page, '.contract-report .report-table .el-loading-mask');
  assert.equal(await page.$('.contract-report .report-table .el-empty'), null);
  held.release(); await held.finished; await gone(page, '.contract-report .report-table .el-loading-mask');
  s.emptyReports = true;
  await button(page, '查询', '.contract-report .report-filter');
  await visible(page, '.contract-report .report-table .el-empty');
  assert.equal((await page.$$('.contract-report .report-table .el-empty')).length, 1);
  s.emptyReports = false;
  await button(page, '查询', '.contract-report .report-filter');
  await gone(page, '.contract-report .report-table .el-empty');
  await button(page, '打印', '.contract-report .report-filter');
  await visible(page, 'button[aria-label="全屏显示"]');
  await page.click('button[aria-label="全屏显示"]');
  await visible(page, 'button[aria-label="退出全屏"]');
  await page.keyboard.press('Escape');
  await go(page, '/dashboard', '.dashboard .date');
  await checkDashboard(page);
  await screenshot(page, 'dashboard-priority-order');
  await go(page, '/pdf-preview', '.deprecated-notice');
  await textHas(page, 'PDF 预览链接无效');
  await button(page, '返回工作台');
  await page.waitForFunction(() => location.pathname === '/dashboard');
  await go(page, '/pdf-preview?url=' + encodeURIComponent('/attachments?attachmentId=7&type=invoice'));
  await page.waitForFunction(() => location.pathname === '/simple-pdf-preview');
  await visible(page, '.simple-pdf-viewer iframe');
  assert.equal(new URL(page.url()).searchParams.get('type'), 'invoice');
  assert(s.requests.some(r => r.route === '/attachments/7/base64' && new URL(r.url).searchParams.get('type') === 'invoice'));
  await button(page, '关闭预览');
  await page.waitForFunction(() => location.pathname !== '/simple-pdf-preview');
  for (const id of ['0', '-1', '7oops', '1.5']) {
    await go(page, `/simple-pdf-preview?attachmentId=${encodeURIComponent(id)}`, '.error-container');
    await textHas(page, '未提供有效的附件 ID');
  }
  await go(page, '/dashboard', '.dashboard .date');
  await go(page, '/simple-pdf-preview', '.error-container');
  await button(page, '返回', '.error-container');
  await page.waitForFunction(() => location.pathname === '/contracts');
  const independent = await page.browser().newPage();
  try {
    await setup(independent, false);
    await go(independent, '/simple-pdf-preview?type=invoice', '.error-container');
    await button(independent, '关闭预览');
    await independent.waitForFunction(() => location.pathname === '/invoices');
    assert.deepEqual(activeState.unexpected, []);
    assert.deepEqual(activeState.pageErrors, []);
  } finally {
    await independent.close();
    activeState = s;
  }
  assert.deepEqual(s.pageErrors, []);
  assert.deepEqual(s.unexpected, []);
  return { desktopWidths: [1280, 1440], transferDialog: 'pass', categoryKeyboardOverflow: 'pass', reportDimensions: 40, loadingEmptySuccessAndPrint: 'pass', dashboardAndPdf: 'pass', uncaughtErrors: 0 };
}

async function attachmentUpload(page) {
  const state = page.__ledgerFixture;
  for (const [path, kit] of [['/contracts/102', kits[1]], ['/invoices/201', kits[0]]]) {
    state.reply('GET', `/kits/user/${user.id}`, { body: ok([kit]) });
    await go(page, path, '.el-tabs__item:last-child');
    await page.click('.el-tabs__item:last-child');
    await visible(page, '.file-upload');
    const input = await page.$('.file-upload input[type="file"]');
    const route = `${path}/attachments`;
    const message = '套账未启用或没有访问权限';
    state.reply('POST', route, { status: 403, body: { success: false, message } });
    await input.uploadFile('/tmp/ledger-ui-check/upload.png');
    await textHas(page, message, '.el-message--error');
    assert.equal((await page.$$('.el-message--error')).length, 1);
    assert.equal(await page.$('.attachment-item'), null);

    await input.uploadFile('/tmp/ledger-ui-check/upload.png');
    await textHas(page, 'upload.png', '.attachment-list');
    const { headers } = state.requests.filter(r => r.method === 'POST' && r.route === route).at(-1);
    assert.equal(headers['x-kit-id'], String(kit.id));
    assert.ok(headers.authorization?.startsWith('Bearer '));
    assert.match(headers['content-type'], /^multipart\/form-data; boundary=/);
    assert.equal((await page.$$('.el-message--success')).length, 1);
  }
}

async function attachmentPreview(page) {
  const state = page.__ledgerFixture;
  const grants = `/kits/user/${user.id}`;
  const route = '/attachments/7/base64';
  const open = type => `/simple-pdf-preview?attachmentId=7&type=${type}`;
  const requests = () => state.requests.filter(r => r.route === route);
  const before = requests().length;
  const pending = state.hold('GET', grants, { body: ok([kits[1]]) });
  try {
    await page.goto(origin + open('invoice'), { waitUntil: 'domcontentloaded' });
    await pending.started;
    await textHas(page, '正在加载套账', '.simple-pdf-preview-page');
    assert.equal(await page.$('.el-message--error'), null);
    assert.equal(requests().length, before);
  } finally {
    pending.release();
  }
  await visible(page, '.simple-pdf-viewer iframe');
  assert.equal(requests().length, before + 1);
  assert.equal(requests().at(-1).headers['x-kit-id'], '2');
  assert.equal(new URL(requests().at(-1).url).searchParams.get('type'), 'invoice');

  state.reply('GET', grants, { status: 500, body: { success: false } });
  await go(page, open('contract'), '.error-container');
  await textHas(page, '套账加载失败', '.error-container');
  assert.equal(requests().length, before + 1);

  state.reply('GET', grants, { body: ok([]) });
  await go(page, open('contract'), '.error-container');
  await textHas(page, '暂无可访问的启用套账', '.error-container');
  assert.equal(requests().length, before + 1);
  await button(page, '重新加载', '.error-container');
  await visible(page, '.simple-pdf-viewer iframe');
  assert.equal(requests().length, before + 2);
  assert.equal(requests().at(-1).headers['x-kit-id'], '1');
  assert.equal(new URL(requests().at(-1).url).searchParams.get('type'), 'contract');
  assert.deepEqual(state.pageErrors, []);
  assert.deepEqual(state.unexpected, []);
}

async function annualReports(page) {
  const s = page.__ledgerFixture;
  const year = new Date(Date.now() + 8 * 3600000).getUTCFullYear();
  const request = () => {
    const last = s.requests.filter(r => r.route.startsWith('/reports/')).at(-1);
    const params = new URL(last.url).searchParams;
    return [last.route, params.get('startDate'), params.get('endDate'), params.get('groupBy')];
  };
  const overview = '/reports/financial-summary';
  const current = [overview, `${year}-01-01`, `${year}-12-31`, 'month'];
  const select = async label => {
    await button(page, label, '.report-dates');
    await page.waitForNetworkIdle({ idleTime: 100, timeout: 5000 });
  };
  await go(page, '/reports', '.financial-report .report-stats');
  assert.deepEqual(request(), current);
  assert.deepEqual(await page.$$eval('.financial-report .report-stats strong', els => els.slice(0, 3).map(el => el.textContent)),
    ['¥1,200.00', '¥900.00', '¥700.00']);
  await select('历年');
  assert.deepEqual(request(), [overview, null, null, 'year']);
  await select('去年');
  await page.click('#tab-payment');
  await visible(page, '.payment-report .report-table');
  assert.deepEqual(request(), ['/reports/payments', `${year - 1}-01-01`, `${year - 1}-12-31`, 'month']);
  await button(page, '打印', '.payment-report .report-filter');
  await textHas(page, `${year - 1}-01-01 至 ${year - 1}-12-31`, '.print-preview-content');
  await page.keyboard.press('Escape');
  await gone(page, '.print-preview-content');
  await button(page, '重置', '.payment-report .report-filter');
  await visible(page, '.payment-report .report-table');
  assert.deepEqual(request(), ['/reports/payments', ...current.slice(1)]);
  const receipt = { paidDate: `${year}-01-01`, method: '银行转账', received: 50000, customer: '合同客户甲' };
  s.reply('GET', '/reports/operations', { body: ok({ today: receipt.paidDate, rows: [
    { ...receipt, paymentId: 1, payer: null, reference: '' },
    { ...receipt, paymentId: 2, payer: '代付单位乙', reference: 'BANK-002' },
    { ...receipt, paymentId: 3, payer: '  ', customer: '甲公司、乙公司', reference: 'BANK-003' },
    { ...receipt, paymentId: 4, payer: null, customer: '', reference: '  ', method: '现金' },
  ] }) });
  await button(page, '回款流水 →');
  const payerCell = '.operations .grid tbody td.payer';
  await visible(page, payerCell);
  assert.deepEqual(await page.$$eval(payerCell, cells => cells.map(cell => cell.innerText.trim().replace(/\s+/g, ' '))), [
    '合同客户：合同客户甲 银行转账', '代付单位乙 BANK-002', '合同客户：甲公司、乙公司 BANK-003', '付款方未登记 现金',
  ]);
  assert.deepEqual(s.pageErrors, []);
  assert.deepEqual(s.unexpected, []);
}

module.exports = { setup, finance, reconciliations, contracts, renewals, common, attachmentUpload, attachmentPreview, annualReports, origin };
