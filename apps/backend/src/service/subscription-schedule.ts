import type { SubscriptionRecord } from '../entity/subscription-record.entity';
import type { CreateSubscriptionDto, UpdateSubscriptionDto, CreateSubscriptionRenewalRecordDto } from '../interface';

type Mode = SubscriptionRecord['reminder_mode'];
type Unit = SubscriptionRecord['renewal_period_unit'];
type WithReminder<T> = Omit<T, 'reminder_mode'> & {
  reminder_mode?: Mode;
  remind_days_after?: number;
};
export type SubscriptionInput = WithReminder<CreateSubscriptionDto>;
export type SubscriptionUpdate = WithReminder<UpdateSubscriptionDto> & { previous_expiry_date?: string | null };
export type RenewalInput = WithReminder<CreateSubscriptionRenewalRecordDto> & {
  previous_expiry_date?: string;
  new_expiry_date?: string;
  renewal_period_value?: number;
  renewal_period_unit?: Unit;
};

const calendar = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' });
export const businessDay = (date = new Date()) => calendar.format(date);

export function dateOnly(value: string | Date): string {
  if (value instanceof Date) return businessDay(value);
  if (typeof value !== 'string' || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value) ||
      !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0, 10) !== value) {
    throw new Error('请输入有效日期（YYYY-MM-DD）');
  }
  return value;
}

function dayText(date: Date) {
  if (!(date.getUTCFullYear() >= 1000 && date.getUTCFullYear() <= 9999)) {
    throw new Error('日期超出有效范围');
  }
  return date.toISOString().slice(0, 10);
}

export function period(input: SubscriptionUpdate, current?: SubscriptionRecord) {
  const value = input.renewal_period_value ?? current?.renewal_period_value ?? 1;
  const unit = input.renewal_period_unit ?? current?.renewal_period_unit ?? 'month';
  if (!Number.isSafeInteger(value) || value < 1 || value > 2147483647 || !['day', 'month', 'year'].includes(unit)) {
    throw new Error('请输入有效的续费周期');
  }
  return { renewal_period_value: value, renewal_period_unit: unit };
}

export function extendExpiry(previous: string, value: number, unit: Unit, anchorDay = 0) {
  const date = new Date(dateOnly(previous));
  const day = date.getUTCDate();
  if (unit === 'day') {
    date.setUTCDate(day + value);
  } else {
    const month = date.getUTCMonth();
    const clipped = anchorDay > day && day === new Date(Date.UTC(date.getUTCFullYear(), month + 1, 0)).getUTCDate();
    date.setUTCMonth(month + value * (unit === 'year' ? 12 : 1) + 1, 0);
    date.setUTCDate(Math.min(clipped ? anchorDay : day, date.getUTCDate()));
  }
  return dayText(date);
}

export function subscriptionExpiry(start: string | null | undefined, value: number, unit: Unit, previous?: string) {
  if (!start) {
    if (!previous) throw new Error('请填写订阅起始日期或当前到期日');
    return extendExpiry(previous, value, unit);
  }
  const anchor = dateOnly(start);
  const from = previous ? extendExpiry(previous, 1, 'day') : anchor;
  const nextStart = extendExpiry(from, value, unit, Number(anchor.slice(-2)));
  return extendExpiry(nextStart, -1, 'day');
}

const DEFAULT_REMIND_DAYS_BEFORE = 45;

function reminderStart(expiry: string, before: number, requested?: string | null) {
  const earliest = extendExpiry(expiry, -before, 'day');
  const start = requested ? dateOnly(requested) : earliest;
  return start < earliest ? earliest : start;
}

export function withReminderWindow(sub: SubscriptionRecord): SubscriptionRecord {
  const before = sub.remind_days_before ?? DEFAULT_REMIND_DAYS_BEFORE;
  const start = sub.current_expiry_date && sub.reminder_mode !== 'none'
    ? reminderStart(sub.current_expiry_date, before, sub.next_reminder_start_date) : null;
  if (start === sub.next_reminder_start_date && before === sub.remind_days_before) return sub;
  return { ...sub, remind_days_before: before, next_reminder_start_date: start };
}

export function reminder(expiry: string, input: SubscriptionUpdate, current?: SubscriptionRecord) {
  const mode = input.reminder_mode ?? current?.reminder_mode ?? 'daily';
  const before = input.remind_days_before ?? current?.remind_days_before ?? DEFAULT_REMIND_DAYS_BEFORE;
  const after = input.remind_days_after ?? current?.remind_days_after ?? 0;
  if (!['none', 'once', 'daily'].includes(mode)) throw new Error('提醒方式无效');
  if (![before, after].every(n => Number.isSafeInteger(n) && n >= 0 && n <= 2147483647)) {
    throw new Error('提醒天数必须为非负整数');
  }
  let start: string | null = null;
  if (mode !== 'none' && expiry) {
    start = reminderStart(expiry, before, input.next_reminder_start_date);
    if (start > expiry) throw new Error('提醒开始日不能晚于到期日');
  }
  return { reminder_mode: mode, remind_days_before: before, remind_days_after: after, next_reminder_start_date: start };
}
