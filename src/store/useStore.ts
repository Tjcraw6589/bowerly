import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import { BUILT_IN_CATEGORIES, mergeBuiltInCategories, OTHER_CATEGORY_ID } from '@/lib/categories';
import { newId } from '@/lib/ids';
import { canAddActiveSubscription } from '@/lib/limits';
import { detectDeviceLocale } from '@/lib/locale';
import { isManualBill, owedOnPauseDay, paidThroughAfterMarking, paidThroughAfterReschedule, paidThroughAfterUndo, paidThroughOnResume, scheduleAnchor, settledOnResume } from '@/lib/payments';
import { chargesWhileStopped } from '@/lib/stats';
import type { Category, Meta, Settings, Subscription, SubscriptionDraft, SubscriptionStatus } from '@/lib/types';

/** Internal storage key; never shown to users and kept stable so saved data survives renames. */
export const STORAGE_KEY = 'subtally-store';
export const STORE_VERSION = 3;

interface PersistedState {
  subscriptions?: Partial<Subscription>[];
  categories?: Category[];
  settings?: Settings;
  meta?: Meta;
}

/**
 * Upgrades saved data from older app versions.
 * v1 -> v2: items gain kind/autopay/amountVaries/paidThrough (existing items were all
 * subscriptions), and the new bill categories are added.
 */
export function migrateState(persisted: unknown, fromVersion: number): PersistedState {
  const state = (persisted ?? {}) as PersistedState;
  if (fromVersion < 2) {
    state.subscriptions = (state.subscriptions ?? []).map((s) => ({
      kind: 'subscription',
      autopay: true,
      amountVaries: false,
      paidThrough: null,
      ...s,
    }));
    state.categories = mergeBuiltInCategories(state.categories ?? [...BUILT_IN_CATEGORIES]);
  }
  if (fromVersion < 3) {
    // v2 -> v3: 1.0 did not record when an item was paused or cancelled, so the best known stop day
    // was its last change. Freeze that now, before any edit in 1.1 can move updatedAt.
    // Hand-paid bills also get whether they still owed something on that day, so a schedule edit made
    // while paused in 1.1 cannot change what resuming settles.
    state.subscriptions = (state.subscriptions ?? []).map((s) => {
      if (!s.status || s.status === 'active' || s.pausedAt) return s;
      const pausedAt = s.cancelledAt ?? s.updatedAt ?? null;
      let owedAtPause: boolean | null = null;
      try {
        const day = pausedAt ? new Date(pausedAt) : null;
        if (day && !Number.isNaN(day.getTime()) && s.firstBillDate && s.cycle) owedAtPause = owedOnPauseDay(s as Subscription, day);
      } catch {
        owedAtPause = null;
      }
      return { ...s, pausedAt, owedAtPause };
    });
  }
  return state;
}

export function createDefaultSettings(currency: string): Settings {
  return {
    currency,
    theme: 'system',
    reminderHour: 9,
    notificationsEnabled: false,
    onboardingComplete: false,
    summaryPeriod: 'month',
    sortBy: 'nextBill',
  };
}

export function createDefaultMeta(now: Date): Meta {
  return {
    installedAt: now.toISOString(),
    sessionCount: 0,
    lastReviewPromptAt: null,
    reviewPromptCount: 0,
    isPro: false,
  };
}

export type AddResult = { ok: true; subscription: Subscription } | { ok: false; reason: 'limit' };

export interface ImportSummary {
  imported: number;
  skippedForLimit: number;
}

export interface StoreState {
  subscriptions: Subscription[];
  categories: Category[];
  settings: Settings;
  meta: Meta;
  hydrated: boolean;

  addSubscription: (draft: SubscriptionDraft) => AddResult;
  updateSubscription: (id: string, patch: Partial<SubscriptionDraft>) => void;
  removeSubscription: (id: string) => void;
  setSubscriptionStatus: (id: string, status: SubscriptionStatus) => AddResult | void;
  /** Manual bills: marks the next unpaid due date (oldest overdue first) as paid. */
  markPaid: (id: string, today: Date) => void;
  /** Manual bills: undoes the most recent "mark paid". */
  undoPaid: (id: string) => void;

  addCategory: (input: Omit<Category, 'id' | 'builtIn'>) => Category;
  updateCategory: (id: string, patch: Partial<Omit<Category, 'id' | 'builtIn'>>) => void;
  removeCategory: (id: string) => void;

  updateSettings: (patch: Partial<Settings>) => void;
  completeOnboarding: () => void;
  recordSession: () => void;
  recordReviewPrompt: (now: Date) => void;
  setPro: (isPro: boolean) => void;
  importSubscriptions: (drafts: readonly SubscriptionDraft[], newCategories: readonly Category[]) => ImportSummary;
  resetAll: () => void;
  setHydrated: (hydrated: boolean) => void;
}

function nowISO(): string {
  return new Date().toISOString();
}

/**
 * Charges that fell while an item was off and are now skipped. A hand-paid bill whose pause-time dates
 * are kept owed on resume (something was unpaid before the pause) skips nothing: those dates still count
 * once the user marks them paid.
 */
function skippedOnResume(s: Subscription, now: Date): number {
  return isManualBill(s) ? settledOnResume(s, now) : chargesWhileStopped(s, now);
}

function activeCount(subs: readonly Subscription[]): number {
  return subs.filter((s) => s.status === 'active').length;
}

export const useStore = create<StoreState>()(
  persist(
    (set, get) => ({
      subscriptions: [],
      categories: [...BUILT_IN_CATEGORIES],
      settings: createDefaultSettings(detectDeviceLocale().currency),
      meta: createDefaultMeta(new Date()),
      hydrated: false,

      addSubscription: (draft) => {
        const state = get();
        if (draft.status === 'active' && !canAddActiveSubscription(activeCount(state.subscriptions), state.meta.isPro)) {
          return { ok: false, reason: 'limit' };
        }
        const stamp = nowISO();
        const subscription: Subscription = {
          ...draft,
          name: draft.name.trim(),
          notes: draft.notes.trim(),
          id: newId(),
          createdAt: stamp,
          updatedAt: stamp,
        };
        set({ subscriptions: [...state.subscriptions, subscription] });
        return { ok: true, subscription };
      },

      updateSubscription: (id, patch) => {
        set((state) => ({
          subscriptions: state.subscriptions.map((s) => {
            if (s.id !== id) return s;
            const next: Subscription = {
              ...s,
              ...patch,
              name: (patch.name ?? s.name).trim(),
              notes: (patch.notes ?? s.notes).trim(),
              updatedAt: nowISO(),
            };
            // Switching to autopay (or to a subscription) keeps the paid date, so switching back later does
            // not lose bills paid ahead. Only hand-paid bills use it.
            if (!isManualBill(next) && patch.paidThrough === null) next.paidThrough = s.paidThrough;
            // A paid date typed in on purpose is taken as it is and becomes the new starting point.
            if (patch.paidThrough !== undefined && patch.paidThrough !== s.paidThrough && isManualBill(s) && isManualBill(next)) {
              return { ...next, scheduleBefore: null };
            }
            const scheduleChanged =
              s.firstBillDate !== next.firstBillDate || s.cycle.every !== next.cycle.every || s.cycle.unit !== next.cycle.unit;
            const becomesManual = !isManualBill(s) && isManualBill(next);
            if (!scheduleChanged && !becomesManual) return next;
            // Work from the last real payment, not from an earlier edit's estimate (see scheduleAnchor),
            // so a chain of edits cannot drift and changing the schedule back restores it exactly.
            const anchor = scheduleAnchor(s);
            const paidThrough = paidThroughAfterReschedule(anchor, { ...next, paidThrough: anchor.paidThrough }, new Date());
            const keepAnchor = isManualBill(anchor) && isManualBill(next) && !becomesManual;
            return {
              ...next,
              paidThrough,
              scheduleBefore: keepAnchor
                ? { firstBillDate: anchor.firstBillDate, cycle: anchor.cycle, paidThrough: anchor.paidThrough, mappedTo: paidThrough }
                : null,
            };
          }),
        }));
      },

      removeSubscription: (id) => {
        set((state) => ({ subscriptions: state.subscriptions.filter((s) => s.id !== id) }));
      },

      setSubscriptionStatus: (id, status) => {
        const state = get();
        const target = state.subscriptions.find((s) => s.id === id);
        if (!target || target.status === status) return;
        if (
          status === 'active' &&
          !canAddActiveSubscription(activeCount(state.subscriptions), state.meta.isPro)
        ) {
          return { ok: false, reason: 'limit' };
        }
        const now = new Date();
        const stamp = now.toISOString();
        set({
          subscriptions: state.subscriptions.map((s) =>
            s.id === id
              ? {
                  ...s,
                  status,
                  cancelledAt: status === 'cancelled' ? stamp : null,
                  // pausedAt holds when charging stopped (paused or cancelled). On resume, the charges skipped
                  // while it was off are remembered so "paid so far" does not count them.
                  pausedAt: status === 'active' ? null : s.status === 'active' ? stamp : (s.pausedAt ?? s.cancelledAt ?? s.updatedAt),
                  skippedCharges: status === 'active' ? (s.skippedCharges ?? 0) + skippedOnResume(s, now) : (s.skippedCharges ?? 0),
                  // Hand-paid bills: whether anything was still owed at the moment it stopped, so a later edit
                  // of the schedule cannot change what resuming settles.
                  owedAtPause: status === 'active' ? null : s.status === 'active' ? owedOnPauseDay(s, now) : (s.owedAtPause ?? null),
                  // Due dates that passed while a hand-paid bill was paused or cancelled are not owed.
                  paidThrough: status === 'active' ? paidThroughOnResume(s, now) : s.paidThrough,
                  updatedAt: stamp,
                }
              : s,
          ),
        });
        return;
      },

      markPaid: (id, today) => {
        set((state) => ({
          subscriptions: state.subscriptions.map((s) =>
            s.id === id && s.kind === 'bill' && !s.autopay
              ? { ...s, paidThrough: paidThroughAfterMarking(s, today), updatedAt: nowISO() }
              : s,
          ),
        }));
      },

      undoPaid: (id) => {
        set((state) => ({
          subscriptions: state.subscriptions.map((s) =>
            s.id === id && s.paidThrough ? { ...s, paidThrough: paidThroughAfterUndo(s), updatedAt: nowISO() } : s,
          ),
        }));
      },

      addCategory: (input) => {
        const category: Category = { ...input, name: input.name.trim(), id: newId(), builtIn: false };
        set((state) => ({ categories: [...state.categories, category] }));
        return category;
      },

      updateCategory: (id, patch) => {
        set((state) => ({
          categories: state.categories.map((c) =>
            c.id === id ? { ...c, ...patch, name: (patch.name ?? c.name).trim() } : c,
          ),
        }));
      },

      removeCategory: (id) => {
        set((state) => {
          const target = state.categories.find((c) => c.id === id);
          if (!target || target.builtIn) return {};
          return {
            categories: state.categories.filter((c) => c.id !== id),
            subscriptions: state.subscriptions.map((s) =>
              s.categoryId === id ? { ...s, categoryId: OTHER_CATEGORY_ID, updatedAt: nowISO() } : s,
            ),
          };
        });
      },

      updateSettings: (patch) => {
        set((state) => ({ settings: { ...state.settings, ...patch } }));
      },

      completeOnboarding: () => {
        set((state) => ({ settings: { ...state.settings, onboardingComplete: true } }));
      },

      recordSession: () => {
        set((state) => ({ meta: { ...state.meta, sessionCount: state.meta.sessionCount + 1 } }));
      },

      recordReviewPrompt: (now) => {
        set((state) => ({
          meta: {
            ...state.meta,
            lastReviewPromptAt: now.toISOString(),
            reviewPromptCount: state.meta.reviewPromptCount + 1,
          },
        }));
      },

      setPro: (isPro) => {
        if (get().meta.isPro === isPro) return;
        set((state) => ({ meta: { ...state.meta, isPro } }));
      },

      importSubscriptions: (drafts, newCategories) => {
        const state = get();
        const categories = [...state.categories, ...newCategories.filter((c) => !state.categories.some((e) => e.id === c.id))];
        const subs = [...state.subscriptions];
        let imported = 0;
        let skippedForLimit = 0;
        const stamp = nowISO();
        for (const draft of drafts) {
          if (draft.status === 'active' && !canAddActiveSubscription(activeCount(subs), state.meta.isPro)) {
            skippedForLimit += 1;
            continue;
          }
          // A paused or cancelled row gets a fixed stop day now, so later edits cannot move it.
          const pausedAt = draft.status === 'active' ? null : (draft.pausedAt ?? draft.cancelledAt ?? stamp);
          // It was never active in this app, so nothing was owed here when it stopped.
          const owedAtPause = draft.status === 'active' ? null : false;
          // A restored bill paid by hand is tracked from its paid date, so a backup that was already overdue
          // stays overdue instead of hiding everything before today.
          const paidDay = isManualBill({ ...draft, id: '', createdAt: stamp, updatedAt: stamp }) && draft.paidThrough ? new Date(`${draft.paidThrough}T00:00:00`) : null;
          const createdAt = paidDay && !Number.isNaN(paidDay.getTime()) && paidDay.toISOString() < stamp ? paidDay.toISOString() : stamp;
          subs.push({ ...draft, pausedAt, owedAtPause, id: newId(), createdAt, updatedAt: stamp });
          imported += 1;
        }
        set({ categories, subscriptions: subs });
        return { imported, skippedForLimit };
      },

      resetAll: () => {
        set({ subscriptions: [], categories: [...BUILT_IN_CATEGORIES] });
      },

      setHydrated: (hydrated) => set({ hydrated }),
    }),
    {
      name: STORAGE_KEY,
      version: STORE_VERSION,
      storage: createJSONStorage(() => AsyncStorage),
      partialize: (state) => ({
        subscriptions: state.subscriptions,
        categories: state.categories,
        settings: state.settings,
        meta: state.meta,
      }),
      onRehydrateStorage: () => () => {
        // Whether storage loaded or failed, the UI must render; a failure simply means defaults.
        useStore.setState({ hydrated: true });
      },
      migrate: (persisted, version) => migrateState(persisted, version) as unknown as StoreState,
    },
  ),
);

/** Convenience selectors. */
export const selectActiveCount = (s: StoreState): number => activeCount(s.subscriptions);
export const selectIsPro = (s: StoreState): boolean => s.meta.isPro;
