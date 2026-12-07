import assert from 'node:assert/strict';
import { PayrollSettings } from '../src/types/overtime';
import {
  DEFAULT_TAX_DEDUCTION_CONFIG,
  calculateAnnualTaxPlan,
  normalizeTaxDeductionConfig,
  sanitizeOtherIncomeItems,
} from '../src/utils/taxCalculator';

function createBaseSettings(overrides: Partial<PayrollSettings> = {}): PayrollSettings {
  return {
    employeeName: 'Test User',
    baseSalary: 0,
    daysPerMonth: 30,
    hoursPerDay: 8,
    providentFundRate: 0,
    socialSecurityCap: 0,
    socialSecurityRate: 0,
    housingAllowance: 0,
    hardshipAllowance: 0,
    diligenceAmount: 0,
    shiftAmount: 0,
    otherDeductions: 0,
    taxRateEstimate: 0,
    cycleStartDay: 20,
    cycleEndDay: 19,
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
    ...overrides,
  };
}

function testSanitizeAndNormalizeOtherIncomes() {
  const cleaned = sanitizeOtherIncomeItems([
    { id: ' inc-1 ', name: 'โบนัสพิเศษ', amount: 50000.456, withholdingTax: 2500.123 },
    { id: '', name: 'ฟรีแลนซ์', amount: -500, withholdingTax: 0 },
    { id: 'inc-3', name: 'ค่าคอมมิชชัน', amount: 12000, withholdingTax: -99 },
  ]);

  assert.equal(cleaned.length, 3);
  assert.deepEqual(cleaned[0], {
    id: 'inc-1',
    name: 'โบนัสพิเศษ',
    amount: 50000.46,
    withholdingTax: 2500.12,
  });
  assert.deepEqual(cleaned[1], {
    id: 'inc-2',
    name: 'ฟรีแลนซ์',
    amount: 0,
  });
  assert.equal('withholdingTax' in cleaned[1], false);
  assert.deepEqual(cleaned[2], {
    id: 'inc-3',
    name: 'ค่าคอมมิชชัน',
    amount: 12000,
  });

  // Backward compatibility when otherIncomes is omitted
  const normalizedLegacy = normalizeTaxDeductionConfig({ otherIncomeBonus: 30000 });
  assert.deepEqual(normalizedLegacy.otherIncomes, []);
  assert.equal(normalizedLegacy.otherIncomeBonus, 30000);
}

function testOtherIncomeIncludedBefore50PercentExpenseDeduction() {
  // Total gross = 140,000 (from otherIncomes only) -> 50% expense deduction = 70,000 (< 100,000 cap)
  const result = calculateAnnualTaxPlan({
    year: 2026,
    allCycleRecords: {},
    cycleTaxes: {},
    settings: createBaseSettings(),
    configOverride: {
      ...DEFAULT_TAX_DEDUCTION_CONFIG,
      otherIncomes: [
        { id: 'a', name: 'ฟรีแลนซ์', amount: 100000, withholdingTax: 3000 },
        { id: 'b', name: 'ค่าคอมมิชชัน', amount: 40000 },
      ],
    },
  });

  assert.equal(result.otherIncomesTotal, 140000);
  assert.equal(result.totalAnnualGrossIncome, 140000);
  assert.equal(result.expenseDeduction, 70000);
  // Net taxable = 140,000 - 70,000 - 60,000 personal = 10,000 -> 0% bracket -> 0 tax
  assert.equal(result.netTaxableIncome, 10000);
  assert.equal(result.totalComputedTax, 0);
  assert.equal(result.otherIncomesWithholdingTaxTotal, 3000);
  assert.equal(result.totalWithholdingTaxPaid, 3000);
  assert.equal(result.settlementStatus, 'REFUND');
  assert.equal(result.settlementAmountAbs, 3000);
}

function testOtherIncomeFlowsIntoProgressiveBracketsAndSettlement() {
  // Base salary 30,000/month x 12 = 360,000 (no OT/allowances/SSO/PVD)
  // Bonus = 40,000
  // Other incomes = 150,000 (100,000 freelance + 50,000 special bonus)
  // Total Assessable Income = 360,000 + 40,000 + 150,000 = 550,000
  // Expense deduction = min(550,000 * 50%, 100,000) = 100,000
  // Personal deduction = 60,000
  // Net taxable = 550,000 - 100,000 - 60,000 = 390,000
  // Progressive brackets:
  //   0 - 150,000 -> 0% = 0
  //   150,001 - 300,000 (150,000) -> 5% = 7,500
  //   300,001 - 390,000 (90,000) -> 10% = 9,000
  // Total computed tax = 16,500
  // Withholding tax: 12 months (1,000 * 12 = 12,000) + otherIncomes (3,000 + 2,500 = 5,500) = 17,500
  // Settlement: 16,500 - 17,500 = -1,000 => REFUND 1,000
  const cycleTaxes: Record<string, number> = {};
  for (let m = 1; m <= 12; m++) {
    cycleTaxes[`2026-${String(m).padStart(2, '0')}`] = 1000;
  }

  const refundResult = calculateAnnualTaxPlan({
    year: 2026,
    allCycleRecords: {},
    cycleTaxes,
    settings: createBaseSettings({ baseSalary: 30000 }),
    configOverride: {
      ...DEFAULT_TAX_DEDUCTION_CONFIG,
      otherIncomeBonus: 40000,
      otherIncomes: [
        { id: '1', name: 'ฟรีแลนซ์', amount: 100000, withholdingTax: 3000 },
        { id: '2', name: 'โบนัสพิเศษ', amount: 50000, withholdingTax: 2500 },
      ],
    },
  });

  assert.equal(refundResult.cycleGrossIncomeTotal, 360000);
  assert.equal(refundResult.otherIncomeBonus, 40000);
  assert.equal(refundResult.otherIncomesTotal, 150000);
  assert.equal(refundResult.totalAnnualGrossIncome, 550000);
  assert.equal(refundResult.expenseDeduction, 100000);
  assert.equal(refundResult.netTaxableIncome, 390000);
  assert.equal(refundResult.totalComputedTax, 16500);
  assert.equal(refundResult.cycleWithholdingTaxPaid, 12000);
  assert.equal(refundResult.otherIncomesWithholdingTaxTotal, 5500);
  assert.equal(refundResult.totalWithholdingTaxPaid, 17500);
  assert.equal(refundResult.settlementStatus, 'REFUND');
  assert.equal(refundResult.settlementAmountAbs, 1000);

  // If no WHT on otherIncomes -> WHT = 12,000 -> PAYABLE 4,500
  const payableResult = calculateAnnualTaxPlan({
    year: 2026,
    allCycleRecords: {},
    cycleTaxes,
    settings: createBaseSettings({ baseSalary: 30000 }),
    configOverride: {
      ...DEFAULT_TAX_DEDUCTION_CONFIG,
      otherIncomeBonus: 40000,
      otherIncomes: [
        { id: '1', name: 'ฟรีแลนซ์', amount: 100000 },
        { id: '2', name: 'โบนัสพิเศษ', amount: 50000 },
      ],
    },
  });

  assert.equal(payableResult.totalComputedTax, 16500);
  assert.equal(payableResult.otherIncomesWithholdingTaxTotal, 0);
  assert.equal(payableResult.totalWithholdingTaxPaid, 12000);
  assert.equal(payableResult.settlementStatus, 'PAYABLE');
  assert.equal(payableResult.settlementAmountAbs, 4500);
}

function main() {
  testSanitizeAndNormalizeOtherIncomes();
  testOtherIncomeIncludedBefore50PercentExpenseDeduction();
  testOtherIncomeFlowsIntoProgressiveBracketsAndSettlement();
  console.log('✅ All Annual Tax Calculator (Other Income) tests passed!');
}

main();
