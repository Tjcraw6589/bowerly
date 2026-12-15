import { isOneTime, relativeDayLabel } from './dates';
import { formatMoney } from './money';
import type { ItemKind, Subscription, UpcomingEvent } from './types';

/** "Bill" or "Subscription". */
export function kindLabel(kind: ItemKind): string {
  return kind === 'bill' ? 'Bill' : 'Subscription';
}

/** The amount, with a leading "~" when it changes from bill to bill. */
export function amountText(item: Subscription, locale: string, amount = item.price): string {
  const money = formatMoney(amount, item.currency, locale);
  return item.amountVaries ? `~${money}` : money;
}

/** The next date on the tracked schedule. */
export function chargeVerb(item: Subscription): string {
  return item.kind === 'subscription' && !isOneTime(item.cycle) ? 'Renews' : 'Due';
}

/** "Overdue 3 days", "Trial ends tomorrow", "Due in 4 days", "Renews today". */
export function eventLabel(event: UpcomingEvent): string {
  if (event.type === 'overdue') {
    const late = -event.daysUntil;
    return late === 1 ? 'Overdue 1 day' : `Overdue ${late} days`;
  }
  const verb = event.type === 'trialEnd' ? 'Trial ends' : chargeVerb(event.subscription);
  return `${verb} ${relativeDayLabel(event.daysUntil).toLowerCase()}`;
}

export function nextChargeHeading(item: Subscription): string {
  if (isOneTime(item.cycle)) return 'Due date';
  return item.kind === 'subscription' ? 'Next renewal' : 'Next due';
}

/** Existing records use the original schedule flag. It only controls checkoffs. */
export function trackingLabel(item: Subscription): string {
  if (item.kind === 'subscription') return isOneTime(item.cycle) ? 'Due date' : 'Renewal dates';
  return item.autopay ? 'Dates only' : 'Checklist';
}
