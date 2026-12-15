import { addDays, daysBetween, isOneTime, nextBillIndex, nthBillDate, parseISODate, startOfDay, toISODate } from './dates';
import type { Subscription } from './types';

/** Overdue lists are capped so a years-old untouched bill cannot produce thousands of rows. */
export const MAX_OVERDUE = 24;

/** A bill the user pays by hand: it can be marked paid and can become overdue. */
export function isManualBill(item: Subscription): boolean {
  return item.kind === 'bill' && !item.autopay;
}

/**
 * The first date we hold a manual bill to: the day it was added to the app.
 * Due dates before that were (presumably) handled before the user started tracking.
 */
export function trackingStart(item: Subscription): Date {
  const created = new Date(item.createdAt);
  return Number.isNaN(created.getTime()) ? new Date(0) : startOfDay(created);
}

function paidThroughDate(item: Subscription): Date | null {
  return item.paidThrough ? parseISODate(item.paidThrough) : null;
}

/** Index of the oldest due date that is tracked and not yet marked paid. */
function firstUnpaidIndex(item: Subscription, first: Date): number {
  const start = trackingStart(item);
  const paid = paidThroughDate(item);
  const afterPaid = paid ? addDays(paid, 1) : null;
  const lowest = afterPaid && afterPaid.getTime() > start.getTime() ? afterPaid : start;
  return nextBillIndex(first, item.cycle, lowest);
}

/**
 * Due dates strictly before today that are on/after tracking started and not marked paid.
 * Oldest first, so the list starts with the one "mark paid" acts on; capped at MAX_OVERDUE
 * (use overdueCount for the true number).
 */
export function overdueDates(item: Subscription, today: Date): Date[] {
  if (item.status !== 'active' || !isManualBill(item)) return [];
  const first = parseISODate(item.firstBillDate);
  if (!first) return [];
  const t = startOfDay(today).getTime();
  const out: Date[] = [];
  for (let n = firstUnpaidIndex(item, first); out.length < MAX_OVERDUE; n++) {
    const d = nthBillDate(first, item.cycle, n);
    if (d.getTime() >= t) break;
    out.push(d);
  }
  return out;
}

/** How many due dates are overdue, without the display cap. */
export function overdueCount(item: Subscription, today: Date): number {
  if (item.status !== 'active' || !isManualBill(item)) return 0;
  const first = parseISODate(item.firstBillDate);
  if (!first) return 0;
  return Math.max(0, nextBillIndex(first, item.cycle, startOfDay(today)) - firstUnpaidIndex(item, first));
}

/**
 * The next due date that still needs paying: the oldest overdue date if any, otherwise the first
 * upcoming due date after anything already marked paid. For subscriptions and autopaid bills this
 * is simply the next charge on or after today. Null once a one time payment is done: marked paid,
 * or (when nobody marks it) its date has passed.
 */
export function nextUnpaidDue(item: Subscription, today: Date): Date | null {
  const first = parseISODate(item.firstBillDate);
  if (!first) return null;
  const t = startOfDay(today);
  const upcoming = nextBillIndex(first, item.cycle, t);
  let n = upcoming;
  if (isManualBill(item)) {
    const unpaid = firstUnpaidIndex(item, first);
    // A paused or cancelled bill owes nothing from the past; only active ones can be overdue.
    n = item.status === 'active' ? unpaid : Math.max(unpaid, upcoming);
  }
  if (isOneTime(item.cycle) && n > 0) return null;
  return nthBillDate(first, item.cycle, n);
}

/** The date of a one time payment that is done (marked paid, or already charged); null otherwise. */
export function oneTimePaidOn(item: Subscription, today: Date): Date | null {
  if (!isOneTime(item.cycle)) return null;
  const date = parseISODate(item.firstBillDate);
  if (!date || nextUnpaidDue(item, today) !== null) return null;
  return date;
}

/** Marks the next unpaid due date as paid and returns the new paidThrough value. */
export function paidThroughAfterMarking(item: Subscription, today: Date): string | null {
  const due = nextUnpaidDue(item, today);
  return due ? toISODate(due) : item.paidThrough;
}

/**
 * Undoes the last "mark paid": moves paidThrough back one due date, or clears it when
 * the previous due date is before tracking started.
 */
export function paidThroughAfterUndo(item: Subscription): string | null {
  const paid = paidThroughDate(item);
  const first = parseISODate(item.firstBillDate);
  if (!paid || !first) return null;
  // The last due date on or before paidThrough. Usually paidThrough is that date itself, but after
  // the due date is edited it can fall between due dates; undo must still un-mark one due date.
  const idx = nextBillIndex(first, item.cycle, addDays(paid, 1)) - 1;
  // No due date on the current schedule is marked paid (the schedule starts after paidThrough): there is
  // nothing to undo, and the old date is kept so changing the schedule back can still restore it.
  if (idx < 0) return item.paidThrough;
  if (idx === 0) return null;
  const previous = nthBillDate(first, item.cycle, idx - 1);
  return previous.getTime() < trackingStart(item).getTime() ? null : toISODate(previous);
}

/**
 * The fixed period a date falls in, for a schedule repeating every `every` units: calendar months in
 * blocks of `every` (so monthly = each calendar month, quarterly = Jan to Mar, Apr to Jun...), calendar
 * years in blocks of `every`, Monday-based weeks in blocks of `every`, or days in blocks of `every`.
 * Blocks are counted from a fixed starting point, so a schedule has exactly one due date per block.
 */
function periodOf(d: Date, cycle: Subscription['cycle']): number {
  let index: number;
  if (cycle.unit === 'month') index = d.getFullYear() * 12 + d.getMonth();
  else if (cycle.unit === 'year') index = d.getFullYear();
  else if (cycle.unit === 'week') {
    const monday = addDays(d, -((d.getDay() + 6) % 7));
    index = Math.floor(daysBetween(new Date(2000, 0, 3), monday) / 7); // 3 Jan 2000 was a Monday
  } else index = daysBetween(new Date(2000, 0, 1), d);
  return Math.floor(index / cycle.every);
}

/** The last due date strictly before `date`, or null. */
function lastDueBefore(first: Date, cycle: Subscription['cycle'], date: Date): Date | null {
  const n = nextBillIndex(first, cycle, startOfDay(date)) - 1;
  return n >= 0 ? nthBillDate(first, cycle, n) : null;
}

/**
 * What paidThrough becomes when a hand-paid bill is edited:
 *
 * - It becomes paid by hand (autopay turned off, or a subscription turned into a bill): the past was
 *   paid automatically, so everything due before today counts as paid. No sudden overdue list.
 * - Only the due day moved (same "how often"): each due date belongs to a fixed period (a calendar
 *   month for monthly bills, a year for yearly, a week for weekly, fixed blocks for every 2 weeks or
 *   quarterly), and the paid period stays paid. Rent paid on 1 October, due day moved to the 16th:
 *   16 October is paid. From the 20th to the 1st: 1 November is paid, 1 December is not. A schedule has
 *   one due date per period, so moving the day back always restores exactly what was paid, and nothing
 *   after the paid period is ever marked paid.
 * - "How often" changed: the time the last payment covered (until the day before the old schedule's
 *   next due date) stays paid. A yearly fee paid in January covers the monthly dates until next January.
 *
 * A paidThrough before tracking started is kept as it is: it counts as nothing paid, but changing the
 * day back can still restore it.
 */
export function paidThroughAfterReschedule(before: Subscription, after: Subscription, today: Date): string | null {
  if (!isManualBill(after)) return after.paidThrough;
  const newFirst = parseISODate(after.firstBillDate);
  if (!newFirst) return after.paidThrough;
  if (!isManualBill(before)) {
    const settled = lastDueBefore(newFirst, after.cycle, today);
    const kept = paidThroughDate(after);
    if (!settled) return after.paidThrough;
    return kept && kept.getTime() >= settled.getTime() ? after.paidThrough : toISODate(settled);
  }
  if (after.paidThrough !== before.paidThrough) return after.paidThrough;
  const sameCycle = before.cycle.every === after.cycle.every && before.cycle.unit === after.cycle.unit;
  if (sameCycle && before.firstBillDate === after.firstBillDate) return after.paidThrough;
  if (!before.paidThrough) return after.paidThrough;
  const oldFirst = parseISODate(before.firstBillDate);
  const paid = paidThroughDate(before);
  if (!oldFirst || !paid) return after.paidThrough;
  // A single payment only settles its own date. Never map the end sentinel
  // from a one time bill into a repeating schedule.
  if (isOneTime(after.cycle)) return isOneTime(before.cycle) ? after.firstBillDate : null;
  if (isOneTime(before.cycle)) return before.paidThrough;
  if (sameCycle) {
    // The one new due date in the paid date's period, if the new schedule has started by then.
    const period = periodOf(paid, after.cycle);
    const n = nextBillIndex(newFirst, after.cycle, paid);
    for (const candidate of [n - 1, n, n + 1]) {
      if (candidate >= 0 && periodOf(nthBillDate(newFirst, after.cycle, candidate), after.cycle) === period) return toISODate(nthBillDate(newFirst, after.cycle, candidate));
    }
    // The new schedule starts after that period, so none of its dates are paid. Keep the old date:
    // it marks nothing on the new schedule, and moving the day back still finds it.
    void n;
    return before.paidThrough;
  }
  // How often changed: keep the time the last payment covered.
  const paidPeriodEnd = nthBillDate(oldFirst, before.cycle, nextBillIndex(oldFirst, before.cycle, addDays(paid, 1)));
  const covered = lastDueBefore(newFirst, after.cycle, paidPeriodEnd);
  return covered ? toISODate(covered) : null;
}

/**
 * The state a schedule edit should start from: the schedule and paid date at the last real payment
 * action (mark paid, undo, a resume, or the bill becoming paid by hand), not the estimate left by an
 * earlier edit. So a chain of edits is always one step from a real payment and rounding cannot add up,
 * and changing the schedule back to that one restores its paid date exactly.
 */
export function scheduleAnchor(item: Subscription): Subscription {
  const snap = item.scheduleBefore;
  if (!snap || snap.mappedTo !== item.paidThrough) return item;
  return { ...item, firstBillDate: snap.firstBillDate, cycle: snap.cycle, paidThrough: snap.paidThrough, scheduleBefore: null };
}

/**
 * When a paused or cancelled hand-paid bill is turned back on, due dates that passed while it was
 * off are not owed, so they should not all show up as overdue. paidThrough is a single "paid up to"
 * date, so this only moves it forward when nothing was owed from before the pause; otherwise the
 * old unpaid dates stay visible rather than being silently marked paid. The pause day is taken from
 * updatedAt, which is the last change (an edit while paused only makes this more conservative).
 */
export function paidThroughOnResume(item: Subscription, now: Date): string | null {
  if (!isManualBill(item) || item.status === 'active') return item.paidThrough;
  const first = parseISODate(item.firstBillDate);
  // When charging stopped: the recorded pause or cancel time, else (older data) the last change.
  const changed = new Date(item.pausedAt ?? item.cancelledAt ?? item.updatedAt);
  if (!first || Number.isNaN(changed.getTime())) return item.paidThrough;
  const since = startOfDay(changed);
  const today = startOfDay(now);
  // Anything unpaid that was due on or before the pause day was owed before the pause, so nothing is
  // settled. (A bill paused on its due day, before it was paid, still owes that day's amount.) The answer
  // recorded when it was paused wins, so editing the schedule while paused cannot change it.
  const owed = item.owedAtPause ?? owedOnPauseDay(item, since);
  if (owed) return item.paidThrough;
  const idx = nextBillIndex(first, item.cycle, today) - 1;
  if (idx < 0) return item.paidThrough;
  const last = nthBillDate(first, item.cycle, idx);
  if (last.getTime() <= since.getTime()) return item.paidThrough;
  const paid = paidThroughDate(item);
  if (paid && last.getTime() <= paid.getTime()) return item.paidThrough;
  return toISODate(last);
}

/** True when a hand-paid bill still owed something due on or before `pauseDay` (that day included). */
export function owedOnPauseDay(item: Subscription, pauseDay: Date): boolean {
  if (!isManualBill(item)) return false;
  return overdueDates({ ...item, status: 'active' }, addDays(startOfDay(pauseDay), 1)).length > 0;
}

/**
 * How many due dates resuming settles (marks as not owed): the dates after both paidThrough and the
 * pause day, up to the new paidThrough. Zero when resuming settles nothing.
 */
export function settledOnResume(item: Subscription, now: Date): number {
  const first = parseISODate(item.firstBillDate);
  const next = paidThroughOnResume(item, now);
  if (!first || !next || next === item.paidThrough) return 0;
  const changed = new Date(item.pausedAt ?? item.cancelledAt ?? item.updatedAt);
  const since = Number.isNaN(changed.getTime()) ? null : startOfDay(changed);
  const paid = paidThroughDate(item);
  const from = [since, paid].filter((d): d is Date => d !== null).reduce((a, b) => (a.getTime() > b.getTime() ? a : b), new Date(0));
  const end = parseISODate(next);
  if (!end) return 0;
  return Math.max(0, nextBillIndex(first, item.cycle, addDays(end, 1)) - nextBillIndex(first, item.cycle, addDays(from, 1)));
}

/** True when the given due date has been marked paid. */
export function isDatePaid(item: Subscription, date: Date): boolean {
  const paid = paidThroughDate(item);
  return paid !== null && startOfDay(date).getTime() <= paid.getTime();
}

/** Whole calendar days a due date is late (1 = due yesterday). */
export function daysLate(due: Date, today: Date): number {
  return daysBetween(due, today);
}
