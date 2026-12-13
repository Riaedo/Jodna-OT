import assert from 'node:assert/strict';
import test from 'node:test';
import { PaySlipAttachment, PayrollSettings } from '../types/overtime';
import {
  aggregateYearPaySlipsForTaxSync,
  calculateAnnualTaxPlan,
  getSlipGrossIncomeForTax,
} from './taxCalculator';

function makeSlip(overrides: Partial<PaySlipAttachment>): PaySlipAttachment {
  return {
    id: overrides.id || 'slip-1',
    cycleKey: overrides.cycleKey || '2026-01',
    payPeriodLabel: overrides.payPeriodLabel || 'รอบเดือน มกราคม 2026',
    slipType: overrides.slipType ?? 'regular',
    imageDataUrl: overrides.imageDataUrl || '',
    fileName: overrides.fileName || 'slip.jpg',
    mimeType: overrides.mimeType || 'image/jpeg',
    fileSizeBytes: overrides.fileSizeBytes ?? 12345,
    createdAt: overrides.createdAt || '2026-01-25T10:00:00.000Z',
    updatedAt: overrides.updatedAt || '2026-01-25T10:00:00.000Z',
    ...overrides,
  };
}

const BASE_SETTINGS: PayrollSettings = {
  employeeName: 'Test Employee',
  baseSalary: 25000,
  daysPerMonth: 30,
  hoursPerDay: 8,
  providentFundRate: 0.05,
  socialSecurityCap: 875,
  socialSecurityRate: 0.05,
  housingAllowance: 2000,
  hardshipAllowance: 0,
  diligenceAmount: 1000,
  shiftAmount: 1500,
  otherDeductions: 0,
  taxRateEstimate: 0,
  taxPaid: 0,
  cycleStartDay: 20,
  cycleEndDay: 19,
  workStartDate: '2026-01-01',
  shiftWorkEnabled: false,
  shiftGroup: 'A',
  shiftReferenceDate: '2026-01-01',
  shiftReferencePeriod: 'DAY',
  leaveYearStartMonth: 1,
  leaveYearStartDay: 1,
  leaveSickQuota: 30,
  leavePersonalQuota: 6,
  leaveVacationQuota: 6,
  diligenceRules: [],
  shiftAllowanceRules: [],
};

test('getSlipGrossIncomeForTax prefers explicit grossIncome and safely falls back for older slips', () => {
  const explicitSlip = makeSlip({
    grossIncome: 38500,
    baseSalary: 25000,
    netIncome: 35000,
    incomeTax: 1200,
    socialSecurity: 750,
  });
  assert.deepEqual(getSlipGrossIncomeForTax(explicitSlip), {
    amount: 38500,
    source: 'explicit',
  });

  // Older regular slip without grossIncome -> net + tax + sso
  const fallbackRegular = makeSlip({
    baseSalary: 25000,
    netIncome: 32000,
    incomeTax: 1500,
    socialSecurity: 875,
  });
  assert.deepEqual(getSlipGrossIncomeForTax(fallbackRegular), {
    amount: 34375,
    source: 'fallback',
  });

  // Legacy bonus slip with only baseSalary recorded
  const legacyBonusOnlyBase = makeSlip({
    slipType: 'bonus',
    baseSalary: 60000,
  });
  assert.deepEqual(getSlipGrossIncomeForTax(legacyBonusOnlyBase), {
    amount: 60000,
    source: 'fallback',
  });

  // Slip with no income fields at all
  const emptySlip = makeSlip({});
  assert.deepEqual(getSlipGrossIncomeForTax(emptySlip), {
    amount: 0,
    source: 'none',
  });
});

test('aggregateYearPaySlipsForTaxSync sums grossIncome across deduplicated regular + bonus slips and flags fallback count', () => {
  const slips: PaySlipAttachment[] = [
    // Older version of Jan 2026 regular slip (should be deduplicated out)
    makeSlip({
      id: 'jan-reg-old',
      cycleKey: '2026-01',
      slipType: 'regular',
      grossIncome: 30000,
      incomeTax: 500,
      socialSecurity: 875,
      updatedAt: '2026-01-25T08:00:00.000Z',
    }),
    // Latest version of Jan 2026 regular slip (explicit grossIncome)
    makeSlip({
      id: 'jan-reg-new',
      cycleKey: '2026-01',
      slipType: 'regular',
      grossIncome: 42000,
      netIncome: 38000,
      incomeTax: 1800,
      socialSecurity: 875,
      updatedAt: '2026-01-26T09:00:00.000Z',
    }),
    // Jan 2026 bonus slip in the SAME month (explicit grossIncome, SSO = 0)
    makeSlip({
      id: 'jan-bonus',
      cycleKey: '2026-01',
      slipType: 'bonus',
      grossIncome: 75000,
      netIncome: 67500,
      incomeTax: 7500,
      socialSecurity: 0,
      updatedAt: '2026-01-27T10:00:00.000Z',
    }),
    // Feb 2026 older regular slip without grossIncome -> fallback = 35000 + 1200 + 875 = 37075
    makeSlip({
      id: 'feb-reg-fallback',
      cycleKey: '2026-02',
      slipType: 'regular',
      baseSalary: 25000,
      netIncome: 35000,
      incomeTax: 1200,
      socialSecurity: 875,
      updatedAt: '2026-02-25T10:00:00.000Z',
    }),
    // Mar 2026 regular slip with no amounts filled yet -> missing
    makeSlip({
      id: 'mar-reg-empty',
      cycleKey: '2026-03',
      slipType: 'regular',
      updatedAt: '2026-03-25T10:00:00.000Z',
    }),
    // Different year slip (2025) -> ignored
    makeSlip({
      id: '2025-dec',
      cycleKey: '2025-12',
      slipType: 'regular',
      grossIncome: 50000,
      incomeTax: 2000,
      socialSecurity: 750,
    }),
  ];

  const summary = aggregateYearPaySlipsForTaxSync(slips, 2026);

  assert.equal(summary.regularSlipCount, 3);
  assert.equal(summary.bonusSlipCount, 1);
  assert.equal(summary.totalDedupedSlipCount, 4);
  assert.equal(summary.uniqueCycleCount, 3);

  // Gross income sums (regular vs bonus cleanly separated)
  assert.equal(summary.regularGrossIncomeFromSlips, 42000 + 37075);
  assert.equal(summary.bonusGrossIncomeFromSlips, 75000);
  assert.equal(summary.totalGrossIncomeFromSlips, 42000 + 37075 + 75000);
  assert.equal(summary.totalBonusIncomeFromSlips, 75000);

  // Per-month grossIncome map includes REGULAR salary slips ONLY (bonus is excluded to avoid double-counting)
  assert.equal(summary.cycleGrossIncomeUpdates['2026-01'], 42000);
  assert.equal(summary.cycleGrossIncomeUpdates['2026-02'], 37075);
  assert.equal(summary.cycleGrossIncomeUpdates['2026-03'], undefined);
  assert.equal(summary.cycleSlipGrossBreakdown['2026-01'].regular, 42000);
  assert.equal(summary.cycleSlipGrossBreakdown['2026-01'].bonus, 75000);
  assert.equal(summary.cycleSlipGrossBreakdown['2026-01'].bonusCount, 1);

  // Explicit vs fallback vs missing counts (all slips & regular-only counts)
  assert.equal(summary.slipsWithGrossIncomeCount, 2); // jan-reg-new + jan-bonus
  assert.equal(summary.slipsUsingGrossFallbackCount, 1); // feb-reg-fallback
  assert.equal(summary.slipsMissingGrossIncomeCount, 1); // mar-reg-empty
  assert.equal(summary.regularSlipsWithGrossIncomeCount, 1); // jan-reg-new
  assert.equal(summary.regularSlipsUsingGrossFallbackCount, 1); // feb-reg-fallback
  assert.equal(summary.regularSlipsMissingGrossIncomeCount, 1); // mar-reg-empty

  // Tax STILL sums regular + bonus in Jan 2026 without losing either
  assert.equal(summary.cycleTaxUpdates['2026-01'], 1800 + 7500);
  assert.equal(summary.cycleTaxUpdates['2026-02'], 1200);
  assert.equal(summary.totalTaxFromSlips, 1800 + 7500 + 1200);

  // SSO counts only unique months with SSO > 0 (Jan + Feb = 2 months)
  assert.equal(summary.slipsWithSsoCount, 2);
  assert.equal(summary.totalSocialSecurityFromSlips, 875 + 875);
  assert.equal(summary.ssoAnnualCap, 10500);
});

test('calculateAnnualTaxPlan uses grossIncomeFromSlipsOverride as primary assessable income and adds Other Income on top', () => {
  const planFromSlips = calculateAnnualTaxPlan({
    year: 2026,
    allCycleRecords: {},
    cycleTaxes: { '2026-01': 9300, '2026-02': 1200 },
    settings: BASE_SETTINGS,
    configOverride: {
      grossIncomeFromSlipsOverride: 550000,
      otherIncomeBonus: 0,
      otherIncomes: [
        { id: 'inc-1', name: 'ฟรีแลนซ์', amount: 50000, withholdingTax: 1500 },
      ],
      socialSecurityOverride: 10500,
    },
  });

  assert.equal(planFromSlips.grossIncomeSource, 'PAYSLIP_VAULT');
  assert.equal(planFromSlips.primaryAnnualGrossIncome, 550000);
  assert.equal(planFromSlips.otherIncomesTotal, 50000);
  assert.equal(planFromSlips.totalAnnualGrossIncome, 600000);
  assert.equal(planFromSlips.expenseDeduction, 100000);
  assert.equal(planFromSlips.totalWithholdingTaxPaid, 9300 + 1200 + 1500);

  // Switching back to 12-cycle app calculation (grossIncomeFromSlipsOverride: null)
  const planFromCycles = calculateAnnualTaxPlan({
    year: 2026,
    allCycleRecords: {},
    cycleTaxes: {},
    settings: BASE_SETTINGS,
    configOverride: {
      grossIncomeFromSlipsOverride: null,
      otherIncomeBonus: 0,
      otherIncomes: [{ id: 'inc-1', name: 'ฟรีแลนซ์', amount: 50000 }],
    },
  });

  assert.equal(planFromCycles.grossIncomeSource, 'APP_CYCLES');
  assert.equal(planFromCycles.primaryAnnualGrossIncome, planFromCycles.cycleGrossIncomeTotal);
  assert.equal(
    planFromCycles.totalAnnualGrossIncome,
    planFromCycles.cycleGrossIncomeTotal + 50000
  );
});

test('calculateAnnualTaxPlan blends per-month PaySlip grossIncome with app cycle fallback, inline overrides, and Other Income', () => {
  const paySlips: PaySlipAttachment[] = [
    makeSlip({
      id: 'jan-reg',
      cycleKey: '2026-01',
      slipType: 'regular',
      grossIncome: 42000,
      incomeTax: 1800,
      socialSecurity: 875,
    }),
    makeSlip({
      id: 'jan-bonus',
      cycleKey: '2026-01',
      slipType: 'bonus',
      grossIncome: 58000,
      incomeTax: 5800,
      socialSecurity: 0,
    }),
    makeSlip({
      id: 'feb-reg',
      cycleKey: '2026-02',
      slipType: 'regular',
      grossIncome: 38000,
      incomeTax: 1200,
      socialSecurity: 875,
    }),
  ];

  const slipSummary = aggregateYearPaySlipsForTaxSync(paySlips, 2026);
  assert.equal(slipSummary.totalBonusIncomeFromSlips, 58000);

  // 1. Blended calculation: Jan (42k regular ONLY) and Feb (38k regular) use slip gross,
  //    Mar-Dec fall back to app gross, and bonus slip (58k) sits cleanly in otherIncomeBonus with zero double-counting
  const blended = calculateAnnualTaxPlan({
    year: 2026,
    allCycleRecords: {},
    cycleTaxes: slipSummary.cycleTaxUpdates,
    settings: BASE_SETTINGS,
    paySlips,
    configOverride: {
      otherIncomeBonus: slipSummary.totalBonusIncomeFromSlips,
      otherIncomes: [{ id: 'inc-1', name: 'ค่าคอมมิชชัน', amount: 25000, withholdingTax: 750 }],
    },
  });

  const janRow = blended.monthlyRows[0];
  const febRow = blended.monthlyRows[1];
  const marRow = blended.monthlyRows[2];

  assert.equal(janRow.slipGrossIncome, 42000);
  assert.equal(janRow.effectiveGrossIncome, 42000);
  assert.equal(janRow.grossIncomeSource, 'SLIP');
  assert.equal(janRow.taxPaid, 1800 + 5800); // Regular + bonus withholding tax preserved

  assert.equal(febRow.slipGrossIncome, 38000);
  assert.equal(febRow.effectiveGrossIncome, 38000);
  assert.equal(febRow.grossIncomeSource, 'SLIP');

  assert.equal(marRow.slipGrossIncome, null);
  assert.equal(marRow.effectiveGrossIncome, marRow.grossIncome);
  assert.equal(marRow.grossIncomeSource, 'APP');

  assert.equal(blended.monthsWithSlipGrossCount, 2);
  assert.equal(blended.slipGrossIncomeTotal, 80000);

  const expectedRemainingAppGross = blended.monthlyRows
    .slice(2)
    .reduce((sum, r) => sum + r.grossIncome, 0);
  assert.equal(blended.combinedMonthlyGrossIncomeTotal, 80000 + expectedRemainingAppGross);
  assert.equal(blended.primaryAnnualGrossIncome, blended.combinedMonthlyGrossIncomeTotal);
  assert.equal(blended.otherIncomeBonus, 58000);
  assert.equal(
    blended.totalAnnualGrossIncome,
    blended.combinedMonthlyGrossIncomeTotal + 58000 + 25000
  );

  // 2. Inline manual overrides: edit Mar to 45,000 and explicitly clear Feb (0 -> falls back to app gross)
  const overridden = calculateAnnualTaxPlan({
    year: 2026,
    allCycleRecords: {},
    cycleTaxes: {},
    settings: BASE_SETTINGS,
    paySlips,
    configOverride: {
      monthlyGrossIncomeOverrides: {
        '2026-02': 0,
        '2026-03': 45000,
      },
    },
  });

  assert.equal(overridden.monthlyRows[0].slipGrossIncome, 42000); // Jan regular slip only
  assert.equal(overridden.monthlyRows[1].slipGrossIncome, null); // Feb explicitly cleared to app fallback
  assert.equal(overridden.monthlyRows[1].grossIncomeSource, 'APP');
  assert.equal(overridden.monthlyRows[2].slipGrossIncome, 45000); // Mar manually overridden
  assert.equal(overridden.monthlyRows[2].grossIncomeSource, 'SLIP');
  assert.equal(overridden.monthsWithSlipGrossCount, 2);
  assert.equal(overridden.slipGrossIncomeTotal, 87000);
});

test('12 regular salary slips + 1 bonus slip combine cleanly into total annual assessable income with zero double-counting', () => {
  const regularSlips: PaySlipAttachment[] = Array.from({ length: 12 }, (_, idx) => {
    const month = String(idx + 1).padStart(2, '0');
    // 11 months of 50,000 + 1 month of 47,239 = 597,239.00
    const gross = idx === 11 ? 47239 : 50000;
    return makeSlip({
      id: `reg-2026-${month}`,
      cycleKey: `2026-${month}`,
      slipType: 'regular',
      grossIncome: gross,
      incomeTax: 1500,
      socialSecurity: 875,
    });
  });

  const bonusSlip = makeSlip({
    id: 'bonus-2026-12',
    cycleKey: '2026-12',
    slipType: 'bonus',
    grossIncome: 10848,
    netIncome: 10305.6,
    incomeTax: 542.4,
    socialSecurity: 0,
  });

  const allSlips = [...regularSlips, bonusSlip];
  const sync = aggregateYearPaySlipsForTaxSync(allSlips, 2026);

  assert.equal(sync.regularSlipCount, 12);
  assert.equal(sync.bonusSlipCount, 1);
  assert.equal(sync.regularGrossIncomeFromSlips, 597239);
  assert.equal(sync.bonusGrossIncomeFromSlips, 10848);
  assert.equal(sync.totalBonusIncomeFromSlips, 10848);
  assert.equal(sync.cycleGrossIncomeUpdates['2026-12'], 47239); // Dec regular ONLY
  assert.equal(sync.cycleTaxUpdates['2026-12'], 2042.4); // Dec regular (1500) + bonus (542.4) tax

  const plan = calculateAnnualTaxPlan({
    year: 2026,
    allCycleRecords: {},
    cycleTaxes: sync.cycleTaxUpdates,
    settings: BASE_SETTINGS,
    paySlips: allSlips,
    configOverride: {
      otherIncomeBonus: sync.totalBonusIncomeFromSlips,
      otherIncomes: [],
      socialSecurityOverride: sync.cappedSocialSecurityFromSlips,
    },
  });

  assert.equal(plan.grossIncomeSource, 'PAYSLIP_VAULT');
  assert.equal(plan.primaryAnnualGrossIncome, 597239);
  assert.equal(plan.otherIncomeBonus, 10848);
  assert.equal(plan.totalAnnualGrossIncome, 608087);
  assert.equal(plan.totalWithholdingTaxPaid, 12 * 1500 + 542.4);
});

