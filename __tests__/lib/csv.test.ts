import { BUILT_IN_CATEGORIES } from '@/lib/categories';
import { csvEscape, parseCSV, parseSubscriptionsCSV, subscriptionsToCSV } from '@/lib/csv';

import { makeSub, TODAY } from '../helpers';

let ids = 0;
const defaults = { currency: 'USD', today: TODAY, newCategoryId: () => `new-${++ids}` };

describe('parseCSV', () => {
  test('handles quotes, escaped quotes, embedded commas and newlines, CRLF and BOM', () => {
    const text = '﻿a,b,c\r\n"x, y","he said ""hi""","line1\nline2"\n1,2,3\n';
    expect(parseCSV(text)).toEqual([
      ['a', 'b', 'c'],
      ['x, y', 'he said "hi"', 'line1\nline2'],
      ['1', '2', '3'],
    ]);
  });

  test('ignores blank lines', () => {
    expect(parseCSV('a\n\n\nb\n')).toEqual([['a'], ['b']]);
  });

  test('csvEscape quotes only when needed', () => {
    expect(csvEscape('plain')).toBe('plain');
    expect(csvEscape('a,b')).toBe('"a,b"');
    expect(csvEscape('say "hi"')).toBe('"say ""hi"""');
  });

  test('csvEscape stops spreadsheets running a name as a formula, and import reads it back', () => {
    expect(csvEscape('=HYPERLINK("http://x")')).toBe(`"'=HYPERLINK(""http://x"")"`);
    expect(csvEscape('+1 gym')).toBe("'+1 gym");
    expect(csvEscape('@home')).toBe("'@home");
    expect(csvEscape('-5 off')).toBe("'-5 off");
    expect(csvEscape("It's fine")).toBe("It's fine");
    expect(csvEscape("'=already")).toBe("''=already");
    const csv = subscriptionsToCSV([makeSub({ name: '=SUM(A1)', notes: '@note' })], BUILT_IN_CATEGORIES);
    const back = parseSubscriptionsCSV(csv, BUILT_IN_CATEGORIES, defaults);
    expect(back.errors).toEqual([]);
    expect(back.drafts[0]).toMatchObject({ name: '=SUM(A1)', notes: '@note' });
  });
});

describe('import checks', () => {
  test('imported rows get the same checks as the editor', () => {
    const header = 'name,price,first_bill_date,trial_end_date,notes\r\n';
    const rows = [
      `${'x'.repeat(61)},5,2026-01-01,,`,
      'Big,2000000,2026-01-01,,',
      'Trial,5,2026-01-01,2026-02-01,',
      `Notes,5,2026-01-01,,${'n'.repeat(501)}`,
      'Good,5,2026-01-01,,',
    ];
    const result = parseSubscriptionsCSV(header + rows.join('\r\n') + '\r\n', BUILT_IN_CATEGORIES, defaults);
    expect(result.drafts.map((d) => d.name)).toEqual(['Good']);
    expect(result.errors.map((e) => e.row)).toEqual([2, 3, 4, 5]);
    expect(result.errors[2]!.message).toContain('after the trial ends');
    expect(result.newCategories).toEqual([]);
  });
});

describe('export and import round trip', () => {
  test('exported rows import back with the same fields', () => {
    const subs = [
      makeSub({ name: 'Netflix, Premium', price: 15.49, notes: 'Shared with "family"\nsecond line', reminderDaysBefore: 3 }),
      makeSub({ name: 'Gym', price: 40, cycle: { every: 2, unit: 'week' }, categoryId: 'cat_fitness', status: 'paused', reminderDaysBefore: null }),
      makeSub({ name: 'Trial thing', price: 9, trialEndDate: '2026-11-01', firstBillDate: '2026-11-02' }),
    ];
    const csv = subscriptionsToCSV(subs, BUILT_IN_CATEGORIES);
    expect(csv.split('\r\n')[0]).toBe(
      'name,type,price,amount_varies,dates_only,completed_through,currency,cycle_every,cycle_unit,first_bill_date,category,color,emoji,notes,reminder_days_before,status,trial_end_date',
    );
    const result = parseSubscriptionsCSV(csv, BUILT_IN_CATEGORIES, defaults);
    expect(result.errors).toEqual([]);
    expect(result.newCategories).toEqual([]);
    expect(result.drafts).toHaveLength(3);
    const [netflix, gym, trial] = result.drafts;
    expect(netflix).toMatchObject({
      name: 'Netflix, Premium',
      price: 15.49,
      currency: 'USD',
      cycle: { every: 1, unit: 'month' },
      firstBillDate: '2026-01-15',
      categoryId: 'cat_streaming',
      notes: 'Shared with "family"\nsecond line',
      reminderDaysBefore: 3,
      status: 'active',
      trialEndDate: null,
    });
    expect(gym).toMatchObject({ cycle: { every: 2, unit: 'week' }, categoryId: 'cat_fitness', status: 'paused', reminderDaysBefore: null });
    expect(trial).toMatchObject({ trialEndDate: '2026-11-01', firstBillDate: '2026-11-02' });
  });
});

describe('importing hand-made files', () => {
  test('fills defaults and creates unknown categories', () => {
    const text = 'Name,Price,Category,Cycle Unit\nSpotify,9.99,,monthly\nPet insurance,"25,50",Pets,month\n';
    const result = parseSubscriptionsCSV(text, BUILT_IN_CATEGORIES, defaults);
    expect(result.errors).toEqual([]);
    expect(result.drafts).toHaveLength(2);
    expect(result.drafts[0]).toMatchObject({
      name: 'Spotify',
      price: 9.99,
      currency: 'USD',
      cycle: { every: 1, unit: 'month' },
      firstBillDate: '2026-10-22',
      categoryId: 'cat_other',
      status: 'active',
    });
    expect(result.newCategories).toHaveLength(1);
    expect(result.newCategories[0]?.name).toBe('Pets');
    expect(result.drafts[1]?.categoryId).toBe(result.newCategories[0]?.id);
    expect(result.drafts[1]?.price).toBe(25.5);
  });

  test('reports bad rows without importing them', () => {
    const text = [
      'name,price,cycle_unit,first_bill_date,status,reminder_days_before,currency',
      ',5,month,2026-01-01,active,1,USD',
      'Bad price,abc,month,2026-01-01,active,1,USD',
      'Bad unit,5,fortnight,2026-01-01,active,1,USD',
      'Bad date,5,month,2026-02-30,active,1,USD',
      'Bad status,5,month,2026-01-01,sleeping,1,USD',
      'Bad reminder,5,month,2026-01-01,active,99,USD',
      'Bad currency,5,month,2026-01-01,active,1,DOLLARS',
      'Good,5,year,2026-01-01,cancelled,,eur',
    ].join('\n');
    const result = parseSubscriptionsCSV(text, BUILT_IN_CATEGORIES, defaults);
    expect(result.errors.map((e) => e.row)).toEqual([2, 3, 4, 5, 6, 7, 8]);
    expect(result.drafts).toHaveLength(1);
    expect(result.drafts[0]).toMatchObject({ name: 'Good', currency: 'EUR', status: 'cancelled', cycle: { every: 1, unit: 'year' } });
    expect(result.drafts[0]?.cancelledAt).not.toBeNull();
  });

  test('rejects files without the required columns', () => {
    expect(parseSubscriptionsCSV('foo,bar\n1,2', BUILT_IN_CATEGORIES, defaults).errors[0]?.message).toContain('"name" and "price"');
    expect(parseSubscriptionsCSV('', BUILT_IN_CATEGORIES, defaults).errors[0]?.message).toContain('empty');
  });
});

describe('bills in CSV', () => {
  test('type, autopay, varying amounts and paid-through survive a round trip', () => {
    const subs = [
      makeSub({ name: 'Rent', kind: 'bill', autopay: false, paidThrough: '2026-10-01', categoryId: 'cat_housing' }),
      makeSub({ name: 'Electricity', kind: 'bill', autopay: true, amountVaries: true, categoryId: 'cat_utilities' }),
    ];
    const result = parseSubscriptionsCSV(subscriptionsToCSV(subs, BUILT_IN_CATEGORIES), BUILT_IN_CATEGORIES, defaults);
    expect(result.errors).toEqual([]);
    expect(result.drafts[0]).toMatchObject({ kind: 'bill', autopay: false, amountVaries: false, paidThrough: '2026-10-01', categoryId: 'cat_housing' });
    expect(result.drafts[1]).toMatchObject({ kind: 'bill', autopay: true, amountVaries: true, paidThrough: null, categoryId: 'cat_utilities' });
  });

  test('old files without a type column import as subscriptions; bad values are reported', () => {
    const old = parseSubscriptionsCSV('name,price\nNetflix,15.49', BUILT_IN_CATEGORIES, defaults);
    expect(old.drafts[0]).toMatchObject({ kind: 'subscription', autopay: true, amountVaries: false, paidThrough: null });
    const bad = parseSubscriptionsCSV('name,price,type,autopay\nA,1,loan,yes\nB,1,bill,maybe', BUILT_IN_CATEGORIES, defaults);
    expect(bad.drafts).toEqual([]);
    expect(bad.errors.map((e) => e.row)).toEqual([2, 3]);
  });
});

test('new tracking headers and legacy spreadsheets preserve both tracking modes', () => {
  const bills = [
    makeSub({ name: 'Rent', kind: 'bill', autopay: false, paidThrough: '2026-10-01' }),
    makeSub({ name: 'Phone', kind: 'bill', autopay: true }),
  ];
  const text = subscriptionsToCSV(bills, BUILT_IN_CATEGORIES);
  expect(text).toContain('dates_only,completed_through');
  expect(text).not.toMatch(/autopay|paid_through/i);
  const legacy = text.replace('dates_only,completed_through', 'autopay,paid_through');
  const read = (input: string) => parseSubscriptionsCSV(input, BUILT_IN_CATEGORIES, defaults);
  expect(read(legacy).drafts).toEqual(read(text).drafts);
  expect(read(legacy).drafts[0]).toMatchObject({ autopay: false, paidThrough: '2026-10-01' });
  expect(read(legacy).drafts[1]).toMatchObject({ autopay: true });
});
