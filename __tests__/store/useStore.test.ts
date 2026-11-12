import { OTHER_CATEGORY_ID } from '@/lib/categories';
import { FREE_ACTIVE_LIMIT } from '@/lib/limits';
import type { SubscriptionDraft } from '@/lib/types';
import { toISODate } from '@/lib/dates';
import { nextUnpaidDue, overdueDates } from '@/lib/payments';
import { migrateState, useStore } from '@/store/useStore';

import { makeSub, resetStore, local } from '../helpers';

const iso = (d: Date | null) => (d ? toISODate(d) : null);

function draft(overrides: Partial<SubscriptionDraft> = {}): SubscriptionDraft {
  const { id: _id, createdAt: _c, updatedAt: _u, ...rest } = makeSub();
  return { ...rest, ...overrides };
}

beforeEach(() => resetStore({ onboardingComplete: true }));

describe('subscriptions', () => {
  test('add, update, remove', () => {
    const result = useStore.getState().addSubscription(draft({ name: '  Netflix  ', notes: ' hi ' }));
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error('unreachable');
    expect(result.subscription.name).toBe('Netflix');
    expect(result.subscription.notes).toBe('hi');
    expect(useStore.getState().subscriptions).toHaveLength(1);

    useStore.getState().updateSubscription(result.subscription.id, { price: 20 });
    const updated = useStore.getState().subscriptions[0];
    expect(updated?.price).toBe(20);
    expect(updated !== undefined && updated.updatedAt >= result.subscription.updatedAt).toBe(true);

    useStore.getState().removeSubscription(result.subscription.id);
    expect(useStore.getState().subscriptions).toHaveLength(0);
  });

  test('enforces the free limit on active subscriptions only', () => {
    const store = useStore.getState();
    for (let i = 0; i < FREE_ACTIVE_LIMIT; i++) expect(store.addSubscription(draft()).ok).toBe(true);
    expect(store.addSubscription(draft())).toEqual({ ok: false, reason: 'limit' });
    expect(store.addSubscription(draft({ status: 'paused' })).ok).toBe(true);
    expect(useStore.getState().subscriptions).toHaveLength(FREE_ACTIVE_LIMIT + 1);

    useStore.getState().setPro(true);
    expect(useStore.getState().addSubscription(draft()).ok).toBe(true);
  });

  test('status changes stamp cancellation and respect the limit on reactivation', () => {
    const store = useStore.getState();
    const added = store.addSubscription(draft());
    if (!added.ok) throw new Error('unreachable');
    store.setSubscriptionStatus(added.subscription.id, 'cancelled');
    const cancelled = useStore.getState().subscriptions[0]!;
    expect(cancelled.status).toBe('cancelled');
    expect(cancelled.cancelledAt).not.toBeNull();

    for (let i = 0; i < FREE_ACTIVE_LIMIT; i++) store.addSubscription(draft());
    expect(useStore.getState().setSubscriptionStatus(added.subscription.id, 'active')).toEqual({ ok: false, reason: 'limit' });
    useStore.getState().setSubscriptionStatus(added.subscription.id, 'paused');
    expect(useStore.getState().subscriptions[0]?.status).toBe('paused');
    expect(useStore.getState().subscriptions[0]?.cancelledAt).toBeNull();
  });
});

describe('categories', () => {
  test('custom categories can be added, edited and removed; built-ins cannot be removed', () => {
    const store = useStore.getState();
    const cat = store.addCategory({ name: ' Pets ', emoji: '🐾', color: '#000000' });
    expect(cat.name).toBe('Pets');
    expect(cat.builtIn).toBe(false);
    store.updateCategory(cat.id, { name: 'Animals' });
    expect(useStore.getState().categories.find((c) => c.id === cat.id)?.name).toBe('Animals');

    const sub = store.addSubscription(draft({ categoryId: cat.id }));
    if (!sub.ok) throw new Error('unreachable');
    store.removeCategory(cat.id);
    expect(useStore.getState().categories.some((c) => c.id === cat.id)).toBe(false);
    expect(useStore.getState().subscriptions[0]?.categoryId).toBe(OTHER_CATEGORY_ID);

    const before = useStore.getState().categories.length;
    store.removeCategory('cat_music');
    expect(useStore.getState().categories.length).toBe(before);
  });
});

describe('settings and meta', () => {
  test('settings merge, onboarding completes, sessions and review prompts are counted', () => {
    const store = useStore.getState();
    store.updateSettings({ currency: 'EUR', reminderHour: 20 });
    expect(useStore.getState().settings).toMatchObject({ currency: 'EUR', reminderHour: 20, theme: 'system' });
    resetStore();
    expect(useStore.getState().settings.onboardingComplete).toBe(false);
    useStore.getState().completeOnboarding();
    expect(useStore.getState().settings.onboardingComplete).toBe(true);
    useStore.getState().recordSession();
    useStore.getState().recordSession();
    expect(useStore.getState().meta.sessionCount).toBe(2);
    const when = new Date(2026, 9, 22);
    useStore.getState().recordReviewPrompt(when);
    expect(useStore.getState().meta.lastReviewPromptAt).toBe(when.toISOString());
    expect(useStore.getState().meta.reviewPromptCount).toBe(1);
  });
});

describe('import and reset', () => {
  test('import adds categories and skips active rows beyond the free limit', () => {
    const store = useStore.getState();
    const cat = { id: 'imported-cat', name: 'Imported', emoji: '🏷️', color: '#111111', builtIn: false };
    const drafts = Array.from({ length: FREE_ACTIVE_LIMIT + 2 }, (_, i) => draft({ categoryId: cat.id, status: i === 0 ? 'paused' : 'active' }));
    const summary = store.importSubscriptions(drafts, [cat]);
    expect(summary).toEqual({ imported: FREE_ACTIVE_LIMIT + 1, skippedForLimit: 1 });
    expect(useStore.getState().categories.some((c) => c.id === cat.id)).toBe(true);
    store.importSubscriptions([], [cat]);
    expect(useStore.getState().categories.filter((c) => c.id === cat.id)).toHaveLength(1);
  });

  test('paused and cancelled rows get a fixed stop day when imported, so later edits cannot move it', () => {
    jest.useFakeTimers({ now: new Date(2026, 10, 12, 10, 0) });
    try {
      const store = useStore.getState();
      store.importSubscriptions(
        [
          draft({ name: 'Gym', status: 'paused' }),
          draft({ name: 'Old', status: 'cancelled', cancelledAt: local('2026-05-01T09:00') }),
          draft({ name: 'Live', status: 'active' }),
        ],
        [],
      );
      const [gym, old, live] = useStore.getState().subscriptions;
      expect(gym?.pausedAt).toBe(new Date(2026, 10, 12, 10, 0).toISOString());
      expect(old?.pausedAt).toBe(local('2026-05-01T09:00'));
      expect(live?.pausedAt).toBeNull();
      jest.setSystemTime(new Date(2027, 1, 14, 10, 0));
      useStore.getState().updateSubscription(gym!.id, { notes: 'edited later' });
      expect(useStore.getState().subscriptions[0]?.pausedAt).toBe(gym?.pausedAt);
    } finally {
      jest.useRealTimers();
    }
  });

  test('resetAll clears data but keeps settings and Pro', () => {
    const store = useStore.getState();
    store.setPro(true);
    store.updateSettings({ currency: 'GBP' });
    store.addSubscription(draft());
    store.addCategory({ name: 'X', emoji: 'x', color: '#000' });
    store.resetAll();
    const state = useStore.getState();
    expect(state.subscriptions).toEqual([]);
    expect(state.categories.every((c) => c.builtIn)).toBe(true);
    expect(state.settings.currency).toBe('GBP');
    expect(state.meta.isPro).toBe(true);
  });
});

describe('bills', () => {
  test('mark paid and undo move the paid-through date for hand-paid bills only', () => {
    const today = new Date(2026, 9, 22);
    const store = useStore.getState();
    const result = store.addSubscription(draft({ name: 'Rent', kind: 'bill', autopay: false, firstBillDate: '2026-10-01' }));
    if (!result.ok) throw new Error('unreachable');
    // Pretend it was added on 1 Sep so 1 Oct counts as overdue.
    useStore.setState((s) => ({ subscriptions: s.subscriptions.map((x) => ({ ...x, createdAt: local('2026-09-01T00:00') })) }));
    store.markPaid(result.subscription.id, today);
    expect(useStore.getState().subscriptions[0]?.paidThrough).toBe('2026-10-01');
    store.markPaid(result.subscription.id, today);
    expect(useStore.getState().subscriptions[0]?.paidThrough).toBe('2026-11-01');
    store.undoPaid(result.subscription.id);
    expect(useStore.getState().subscriptions[0]?.paidThrough).toBe('2026-10-01');

    const sub = store.addSubscription(draft({ name: 'Netflix' }));
    if (!sub.ok) throw new Error('unreachable');
    store.markPaid(sub.subscription.id, today);
    expect(useStore.getState().subscriptions[1]?.paidThrough).toBeNull();
  });
  test('resuming a bill that still owes from before the pause skips no charges', () => {
    jest.useFakeTimers({ now: new Date(2026, 8, 1, 18, 0) });
    try {
      const rent = draft({ name: 'Rent', kind: 'bill', autopay: false, price: 1000, firstBillDate: '2026-01-01', paidThrough: '2026-08-01' });
      const added = useStore.getState().addSubscription(rent);
      if (!added.ok) throw new Error('unreachable');
      useStore.setState({ subscriptions: [{ ...added.subscription, createdAt: local('2026-01-01T08:00') }] });
      // Paused on its due day (1 Sep) before paying, resumed 22 Oct: 1 Sep and 1 Oct stay owed.
      useStore.getState().setSubscriptionStatus(added.subscription.id, 'paused');
      jest.setSystemTime(new Date(2026, 9, 22, 9, 0));
      useStore.getState().setSubscriptionStatus(added.subscription.id, 'active');
      const resumed = useStore.getState().subscriptions[0]!;
      expect(resumed.paidThrough).toBe('2026-08-01');
      expect(resumed.skippedCharges ?? 0).toBe(0);
      // A bill paid up before its pause settles the pause months and skips them.
      const paidUp = { ...resumed, status: 'paused' as const, paidThrough: '2026-09-01', pausedAt: local('2026-09-02T10:00'), skippedCharges: 0 };
      useStore.setState({ subscriptions: [paidUp] });
      useStore.getState().setSubscriptionStatus(paidUp.id, 'active');
      const settled = useStore.getState().subscriptions[0]!;
      expect(settled.paidThrough).toBe('2026-10-01');
      expect(settled.skippedCharges).toBe(1);
    } finally {
      jest.useRealTimers();
    }
  });
  test('third review round: switching to paid by hand, editing while paused, imports and paying ahead', () => {
    jest.useFakeTimers({ now: new Date(2026, 2, 10, 9, 0) });
    try {
      const st = () => useStore.getState();
      // Autopay on then off again keeps the payments (no 8 month overdue list).
      const added = st().addSubscription(draft({ name: 'Rent', kind: 'bill', autopay: false, price: 1000, firstBillDate: '2026-03-01' }));
      if (!added.ok) throw new Error('unreachable');
      const id = added.subscription.id;
      for (let m = 3; m <= 10; m++) {
        jest.setSystemTime(new Date(2026, m, 1, 9, 0));
        st().markPaid(id, new Date(2026, m, 1));
      }
      jest.setSystemTime(new Date(2026, 10, 12, 9, 0));
      expect(st().subscriptions[0]?.paidThrough).toBe('2026-11-01');
      st().updateSubscription(id, { autopay: true, paidThrough: null });
      st().updateSubscription(id, { autopay: false, paidThrough: null });
      expect(st().subscriptions[0]?.paidThrough).toBe('2026-11-01');
      expect(overdueDates(st().subscriptions[0]!, new Date(2026, 10, 12))).toEqual([]);

      // A subscription turned into a bill paid by hand does not owe its automatic past.
      const sub = st().addSubscription(draft({ name: 'Phone', kind: 'subscription', autopay: true, firstBillDate: '2026-03-15' }));
      if (!sub.ok) throw new Error('unreachable');
      st().updateSubscription(sub.subscription.id, { kind: 'bill', autopay: false, paidThrough: null });
      const phone = st().subscriptions.find((x) => x.id === sub.subscription.id)!;
      expect(phone.paidThrough).toBe('2026-10-15');
      expect(overdueDates(phone, new Date(2026, 10, 12))).toEqual([]);
    } finally {
      jest.useRealTimers();
    }
  });

  test('editing the due day while paused does not erase what was owed before the pause', () => {
    jest.useFakeTimers({ now: new Date(2026, 8, 10, 9, 0) });
    try {
      const st = () => useStore.getState();
      const added = st().addSubscription(draft({ name: 'Rent', kind: 'bill', autopay: false, price: 1000, firstBillDate: '2026-03-01', paidThrough: '2026-08-01' }));
      if (!added.ok) throw new Error('unreachable');
      useStore.setState({ subscriptions: [{ ...added.subscription, createdAt: local('2026-03-01T08:00') }] });
      const id = added.subscription.id;
      st().setSubscriptionStatus(id, 'paused'); // 1 Sep still unpaid
      expect(st().subscriptions[0]?.owedAtPause).toBe(true);
      jest.setSystemTime(new Date(2026, 9, 1, 9, 0));
      st().updateSubscription(id, { firstBillDate: '2026-03-20' });
      jest.setSystemTime(new Date(2026, 10, 12, 9, 0));
      st().setSubscriptionStatus(id, 'active');
      const resumed = st().subscriptions[0]!;
      expect(resumed.skippedCharges ?? 0).toBe(0);
      expect(overdueDates(resumed, new Date(2026, 10, 12)).length).toBeGreaterThan(0);
    } finally {
      jest.useRealTimers();
    }
  });

  test('a bill imported paused, due on the import day, settles its paused months on resume', () => {
    jest.useFakeTimers({ now: new Date(2026, 10, 12, 10, 0) });
    try {
      const st = () => useStore.getState();
      st().importSubscriptions([draft({ name: 'Gym', kind: 'bill', autopay: false, price: 40, firstBillDate: '2026-11-12', status: 'paused' })], []);
      const id = st().subscriptions[0]!.id;
      jest.setSystemTime(new Date(2027, 4, 20, 10, 0));
      st().setSubscriptionStatus(id, 'active');
      const gym = st().subscriptions[0]!;
      expect(overdueDates(gym, new Date(2027, 4, 20))).toEqual([]);
      expect(gym.paidThrough).toBe('2027-05-12');
    } finally {
      jest.useRealTimers();
    }
  });

  test('resuming a bill that was paid ahead does not count the prepaid date as skipped', () => {
    jest.useFakeTimers({ now: new Date(2026, 9, 22, 10, 0) });
    try {
      const st = () => useStore.getState();
      const added = st().addSubscription(draft({ name: 'Rent', kind: 'bill', autopay: false, price: 1000, firstBillDate: '2026-01-01', paidThrough: '2026-11-01' }));
      if (!added.ok) throw new Error('unreachable');
      useStore.setState({ subscriptions: [{ ...added.subscription, createdAt: local('2026-01-01T08:00') }] });
      const id = added.subscription.id;
      st().setSubscriptionStatus(id, 'paused');
      jest.setSystemTime(new Date(2027, 0, 15, 10, 0));
      st().setSubscriptionStatus(id, 'active');
      const rent = st().subscriptions[0]!;
      expect(rent.paidThrough).toBe('2027-01-01');
      expect(rent.skippedCharges).toBe(2); // 1 Dec and 1 Jan, not the 1 Nov the user paid
    } finally {
      jest.useRealTimers();
    }
  });
  test('fourth review round: schedule edits made by mistake and changed back restore the payments', () => {
    jest.useFakeTimers({ now: new Date(2026, 2, 1, 9, 0) });
    try {
      const st = () => useStore.getState();
      const added = st().addSubscription(draft({ name: 'Rent', kind: 'bill', autopay: false, price: 1000, firstBillDate: '2026-03-01', reminderDaysBefore: 1 }));
      if (!added.ok) throw new Error('unreachable');
      const id = added.subscription.id;
      for (let m = 2; m <= 10; m++) {
        jest.setSystemTime(new Date(2026, m, 1, 9, 0));
        st().markPaid(id, new Date(2026, m, 1));
      }
      jest.setSystemTime(new Date(2026, 10, 12, 10, 0));
      const now = () => st().subscriptions[0]!;
      expect(now().paidThrough).toBe('2026-11-01');
      // A later start date by mistake, then back.
      st().updateSubscription(id, { firstBillDate: '2026-12-01' });
      st().updateSubscription(id, { firstBillDate: '2026-03-01' });
      expect(now().paidThrough).toBe('2026-11-01');
      expect(overdueDates(now(), new Date(2026, 10, 12))).toEqual([]);
      // Yearly by mistake, then back to monthly: December stays unpaid with its reminder.
      st().updateSubscription(id, { cycle: { every: 1, unit: 'year' } });
      st().updateSubscription(id, { cycle: { every: 1, unit: 'month' } });
      expect(now().paidThrough).toBe('2026-11-01');
      // Weekly and back.
      st().updateSubscription(id, { cycle: { every: 1, unit: 'week' } });
      st().updateSubscription(id, { cycle: { every: 1, unit: 'month' } });
      expect(now().paidThrough).toBe('2026-11-01');
      // Once something is marked paid in between, the snapshot no longer applies.
      st().updateSubscription(id, { firstBillDate: '2026-03-15' });
      st().markPaid(id, new Date(2026, 10, 12));
      expect(now().scheduleBefore?.mappedTo).not.toBe(now().paidThrough);
    } finally {
      jest.useRealTimers();
    }
  });

  test('a bill paused in 1.0 while it still owed keeps owing after a 1.1 edit while paused', () => {
    // 1.0 data: paid through 1 Aug, paused 10 Sep (1 Sep unpaid), no pausedAt/owedAtPause.
    const v2 = {
      subscriptions: [
        { ...makeSub({ id: 'r', kind: 'bill', autopay: false, price: 1000, firstBillDate: '2026-03-01', paidThrough: '2026-08-01', createdAt: local('2026-03-01T08:00') }), status: 'paused', updatedAt: local('2026-09-10T09:00'), pausedAt: undefined },
      ],
    };
    const migrated = migrateState(v2, 2).subscriptions ?? [];
    expect(migrated[0]?.owedAtPause).toBe(true);
    jest.useFakeTimers({ now: new Date(2026, 9, 1, 9, 0) });
    try {
      useStore.setState({ subscriptions: migrated as never });
      useStore.getState().updateSubscription('r', { firstBillDate: '2026-03-20' });
      jest.setSystemTime(new Date(2026, 10, 12, 9, 0));
      useStore.getState().setSubscriptionStatus('r', 'active');
      expect(overdueDates(useStore.getState().subscriptions[0]!, new Date(2026, 10, 12)).length).toBeGreaterThan(0);
    } finally {
      jest.useRealTimers();
    }
  });
  test('fifth review round: chains of edits never mark unpaid bills paid', () => {
    const setup = (paidMonths: number) => {
      jest.setSystemTime(new Date(2026, 2, 1, 9, 0));
      const added = useStore.getState().addSubscription(draft({ name: 'Rent', kind: 'bill', autopay: false, price: 1000, firstBillDate: '2026-03-01' }));
      if (!added.ok) throw new Error('unreachable');
      for (let m = 2; m < 2 + paidMonths; m++) {
        jest.setSystemTime(new Date(2026, m, 1, 9, 0));
        useStore.getState().markPaid(added.subscription.id, new Date(2026, m, 1));
      }
      return added.subscription.id;
    };
    const get = (id: string) => useStore.getState().subscriptions.find((x) => x.id === id)!;
    const edit = (id: string, patch: Partial<SubscriptionDraft>) => useStore.getState().updateSubscription(id, patch);
    jest.useFakeTimers({ now: new Date(2026, 2, 1, 9, 0) });
    try {
      // Yearly by mistake, then monthly on the 15th in one save: only through November is paid.
      resetStore({ onboardingComplete: true, isPro: true });
      let id = setup(9);
      jest.setSystemTime(new Date(2026, 10, 12, 10, 0));
      edit(id, { cycle: { every: 1, unit: 'year' } });
      edit(id, { cycle: { every: 1, unit: 'month' }, firstBillDate: '2026-03-15' });
      expect(get(id).paidThrough).toBe('2026-11-15');
      expect(iso(nextUnpaidDue(get(id), new Date(2026, 10, 12)))).toBe('2026-12-15');

      // Weekly, then every 2 weeks, then monthly: December stays unpaid.
      resetStore({ onboardingComplete: true, isPro: true });
      id = setup(9);
      jest.setSystemTime(new Date(2026, 10, 12, 12, 0));
      edit(id, { cycle: { every: 1, unit: 'week' } });
      edit(id, { cycle: { every: 2, unit: 'week' } });
      edit(id, { cycle: { every: 1, unit: 'month' } });
      expect(get(id).paidThrough).toBe('2026-11-01');

      // A start date in December, then weekly from 2 March: only what October's payment covered is paid.
      resetStore({ onboardingComplete: true, isPro: true });
      id = setup(8);
      jest.setSystemTime(new Date(2026, 9, 22, 10, 0));
      edit(id, { firstBillDate: '2026-12-05' });
      edit(id, { firstBillDate: '2026-03-02', cycle: { every: 1, unit: 'week' } });
      expect(get(id).paidThrough! < '2026-11-01').toBe(true);

      // Undo after typing the next due date as the first date does not wipe the history.
      resetStore({ onboardingComplete: true, isPro: true });
      id = setup(8);
      jest.setSystemTime(new Date(2026, 9, 22, 10, 0));
      edit(id, { firstBillDate: '2026-11-01' });
      useStore.getState().undoPaid(id);
      edit(id, { firstBillDate: '2026-03-01' });
      expect(get(id).paidThrough).toBe('2026-10-01');
      expect(overdueDates(get(id), new Date(2026, 9, 22))).toEqual([]);

      // Paid ahead, autopay on and off again: still paid ahead.
      resetStore({ onboardingComplete: true, isPro: true });
      id = setup(10);
      jest.setSystemTime(new Date(2026, 9, 22, 10, 0));
      expect(get(id).paidThrough).toBe('2026-12-01');
      edit(id, { autopay: true, paidThrough: null });
      jest.setSystemTime(new Date(2026, 9, 25, 10, 0));
      edit(id, { autopay: false, paidThrough: null });
      expect(get(id).paidThrough).toBe('2026-12-01');
    } finally {
      jest.useRealTimers();
    }
  });

  test('restoring a CSV backup keeps an overdue bill overdue', () => {
    jest.useFakeTimers({ now: new Date(2026, 9, 22, 10, 0) });
    try {
      useStore.getState().importSubscriptions([draft({ name: 'Rent', kind: 'bill', autopay: false, firstBillDate: '2026-03-01', paidThrough: '2026-09-01' })], []);
      const rent = useStore.getState().subscriptions[0]!;
      expect(overdueDates(rent, new Date(2026, 9, 22)).map((d) => iso(d))).toEqual(['2026-10-01']);
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('migration', () => {
  test('v1 data becomes subscriptions with defaults and gains the bill categories', () => {
    const { kind: _k, autopay: _a, amountVaries: _v, paidThrough: _p, ...old } = makeSub({ name: 'Old Netflix' });
    const v1 = {
      subscriptions: [old],
      categories: [
        { id: 'cat_streaming', name: 'Streaming', emoji: '🎬', color: '#E53958', builtIn: true },
        { id: 'cat_utilities', name: 'Utilities & Bills', emoji: '🏠', color: '#14B8A6', builtIn: true },
        { id: OTHER_CATEGORY_ID, name: 'Other', emoji: '📦', color: '#9CA3AF', builtIn: true },
        { id: 'custom-1', name: 'Pets', emoji: '🐾', color: '#000000', builtIn: false },
      ],
    };
    const migrated = migrateState(v1, 1);
    expect(migrated.subscriptions?.[0]).toMatchObject({ name: 'Old Netflix', kind: 'subscription', autopay: true, amountVaries: false, paidThrough: null });
    const ids = migrated.categories?.map((c) => c.id) ?? [];
    expect(ids).toEqual(expect.arrayContaining(['cat_housing', 'cat_insurance', 'cat_finance', 'custom-1']));
    expect(migrated.categories?.find((c) => c.id === 'cat_utilities')?.name).toBe('Utilities');
    expect(migrated.categories?.find((c) => c.id === 'custom-1')?.name).toBe('Pets');
    // Already-current data passes through untouched.
    const current = { subscriptions: [makeSub({ kind: 'bill', autopay: false, paidThrough: '2026-10-01' })] };
    expect(migrateState(current, 2).subscriptions?.[0]).toMatchObject({ kind: 'bill', paidThrough: '2026-10-01' });
    // v2 -> v3 (1.0 -> 1.1): items paused or cancelled in 1.0 get their stop day frozen from the last change.
    const v2 = {
      subscriptions: [
        { id: 'p', status: 'paused', pausedAt: undefined, cancelledAt: null, updatedAt: '2026-03-15T12:00:00.000Z' },
        { id: 'c', status: 'cancelled', cancelledAt: '2026-05-01T00:00:00.000Z', updatedAt: '2026-06-01T00:00:00.000Z' },
        { id: 'a', status: 'active', updatedAt: '2026-03-15T12:00:00.000Z' },
      ],
    };
    const v3 = migrateState(v2, 2).subscriptions ?? [];
    expect(v3[0]?.pausedAt).toBe('2026-03-15T12:00:00.000Z');
    expect(v3[1]?.pausedAt).toBe('2026-05-01T00:00:00.000Z');
    expect(v3[2]?.pausedAt).toBeUndefined();
  });
});
