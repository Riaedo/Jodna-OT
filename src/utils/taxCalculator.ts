import {
  CustomTaxStimulusItem,
  DailyRecord,
  OtherTaxIncomeItem,
  PaySlipAttachment,
  PayrollSettings,
  SalaryIncrementRecord,
  TaxDeductionConfig,
} from '../types/overtime';
import {
  calculatePayroll,
  createCycleRecords,
  getCycleForDate,
  getEffectiveSalaryForCycle,
  round2,
} from './calculator';

export const FULL_THAI_MONTHS = [
  'มกราคม',
  'กุมภาพันธ์',
  'มีนาคม',
  'เมษายน',
  'พฤษภาคม',
  'มิถุนายน',
  'กรกฎาคม',
  'สิงหาคม',
  'กันยายน',
  'ตุลาคม',
  'พฤศจิกายน',
  'ธันวาคม',
];

export const SHORT_THAI_MONTHS = [
  'ม.ค.',
  'ก.พ.',
  'มี.ค.',
  'เม.ย.',
  'พ.ค.',
  'มิ.ย.',
  'ก.ค.',
  'ส.ค.',
  'ก.ย.',
  'ต.ค.',
  'พ.ย.',
  'ธ.ค.',
];

export const DEFAULT_TAX_DEDUCTION_CONFIG: TaxDeductionConfig = {
  otherIncomeBonus: 0,
  otherIncomes: [],
  grossIncomeFromSlipsOverride: null,
  monthlyGrossIncomeOverrides: {},
  personalDeduction: 60000,
  hasSpouse: false,
  childCountBefore2018: 0,
  childCountFrom2018: 0,
  parentsCareCount: 0,
  disabledCareCount: 0,
  prenatalAndChildbirthExpense: 0,
  socialSecurityOverride: null,
  providentFundOverride: null,
  lifeInsurance: 0,
  healthInsuranceSelf: 0,
  healthInsuranceParents: 0,
  pensionInsurance: 0,
  rmfAmount: 0,
  ssfAmount: 0,
  thaiEsgAmount: 0,
  homeLoanInterest: 0,
  easyEReceipt: 0,
  customStimulusItems: [],
  donation2xEducation: 0,
  donationGeneral: 0,
};

export function sanitizeCustomStimulusItems(
  items?: CustomTaxStimulusItem[] | null
): CustomTaxStimulusItem[] {
  if (!Array.isArray(items)) return [];
  return items.map((item, idx) => {
    const rawAmount = Number(item?.amount);
    const rawLimit = Number(item?.maxLimit);
    const cleaned: CustomTaxStimulusItem = {
      id: typeof item?.id === 'string' && item.id.trim() !== '' ? item.id.trim() : `stim-${idx + 1}`,
      name: typeof item?.name === 'string' ? item.name : '',
      amount: Number.isFinite(rawAmount) && rawAmount > 0 ? round2(rawAmount) : 0,
      enabled: item?.enabled !== false,
    };
    if (Number.isFinite(rawLimit) && rawLimit > 0) {
      cleaned.maxLimit = round2(rawLimit);
    }
    return cleaned;
  });
}

export function sanitizeOtherIncomeItems(
  items?: OtherTaxIncomeItem[] | null
): OtherTaxIncomeItem[] {
  if (!Array.isArray(items)) return [];
  return items.slice(0, 50).map((item, idx) => {
    const rawAmount = Number(item?.amount);
    const rawWht = Number(item?.withholdingTax);
    const cleaned: OtherTaxIncomeItem = {
      id:
        typeof item?.id === 'string' && item.id.trim() !== ''
          ? item.id.trim().slice(0, 64)
          : `inc-${idx + 1}`,
      name: typeof item?.name === 'string' ? item.name.slice(0, 120) : '',
      amount: Number.isFinite(rawAmount) && rawAmount > 0 ? round2(rawAmount) : 0,
    };
    if (Number.isFinite(rawWht) && rawWht > 0) {
      cleaned.withholdingTax = round2(rawWht);
    }
    return cleaned;
  });
}

export function normalizeTaxDeductionConfig(
  raw?: Partial<TaxDeductionConfig> | null
): TaxDeductionConfig {
  const src = raw || {};
  const toNonNeg = (v: unknown) => {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? round2(n) : 0;
  };
  const toNonNegInt = (v: unknown, max = 20) => {
    const n = Math.floor(Number(v) || 0);
    return Math.min(max, Math.max(0, n));
  };

  const legacyEasyEReceipt = toNonNeg(src.easyEReceipt);
  const cleanedItems = sanitizeCustomStimulusItems(src.customStimulusItems);
  const cleanedOtherIncomes = sanitizeOtherIncomeItems(src.otherIncomes);
  const hasLegacyItemAlready = cleanedItems.some((item) => item.id === 'legacy-easy-ereceipt');

  if (legacyEasyEReceipt > 0 && !hasLegacyItemAlready) {
    cleanedItems.unshift({
      id: 'legacy-easy-ereceipt',
      name: 'Easy E-Receipt / ช้อปดีมีคืน',
      amount: legacyEasyEReceipt,
      maxLimit: 50000,
      enabled: true,
    });
  }

  const cleanedMonthlyGrossOverrides: Record<string, number> = {};
  if (src.monthlyGrossIncomeOverrides && typeof src.monthlyGrossIncomeOverrides === 'object') {
    Object.entries(src.monthlyGrossIncomeOverrides)
      .slice(0, 24)
      .forEach(([ck, val]) => {
        const cleanKey = String(ck || '').trim();
        const numVal = Number(val);
        if (/^\d{4}-\d{2}$/.test(cleanKey) && Number.isFinite(numVal) && numVal >= 0) {
          cleanedMonthlyGrossOverrides[cleanKey] = round2(numVal);
        }
      });
  }

  return {
    otherIncomeBonus: toNonNeg(src.otherIncomeBonus),
    otherIncomes: cleanedOtherIncomes,
    grossIncomeFromSlipsOverride:
      src.grossIncomeFromSlipsOverride !== undefined && src.grossIncomeFromSlipsOverride !== null
        ? toNonNeg(src.grossIncomeFromSlipsOverride)
        : null,
    monthlyGrossIncomeOverrides: cleanedMonthlyGrossOverrides,
    personalDeduction: 60000,
    hasSpouse: Boolean(src.hasSpouse),
    childCountBefore2018: toNonNegInt(src.childCountBefore2018, 20),
    childCountFrom2018: toNonNegInt(src.childCountFrom2018, 20),
    parentsCareCount: toNonNegInt(src.parentsCareCount, 4),
    disabledCareCount: toNonNegInt(src.disabledCareCount, 20),
    prenatalAndChildbirthExpense: toNonNeg(src.prenatalAndChildbirthExpense),
    socialSecurityOverride:
      src.socialSecurityOverride !== undefined && src.socialSecurityOverride !== null
        ? toNonNeg(src.socialSecurityOverride)
        : null,
    providentFundOverride:
      src.providentFundOverride !== undefined && src.providentFundOverride !== null
        ? toNonNeg(src.providentFundOverride)
        : null,
    lifeInsurance: toNonNeg(src.lifeInsurance),
    healthInsuranceSelf: toNonNeg(src.healthInsuranceSelf),
    healthInsuranceParents: toNonNeg(src.healthInsuranceParents),
    pensionInsurance: toNonNeg(src.pensionInsurance),
    rmfAmount: toNonNeg(src.rmfAmount),
    ssfAmount: toNonNeg(src.ssfAmount),
    thaiEsgAmount: toNonNeg(src.thaiEsgAmount),
    homeLoanInterest: toNonNeg(src.homeLoanInterest),
    easyEReceipt: 0,
    customStimulusItems: cleanedItems,
    donation2xEducation: toNonNeg(src.donation2xEducation),
    donationGeneral: toNonNeg(src.donationGeneral),
  };
}

export interface TaxMonthlyCycleRow {
  cycleKey: string;
  year: number;
  monthIndex: number; // 0-11
  monthName: string;
  shortMonthName: string;
  cyclePeriodLabel: string;
  baseSalary: number;
  otAmount: number;
  allowancesAmount: number; // adjusted diligence + adjusted shift + fixed allowances
  grossIncome: number; // base + OT + adjusted shift + adjusted diligence + fixed allowances (app cycle)
  slipGrossIncome: number | null; // recorded/synced or manually overridden gross income (> 0), else null
  effectiveGrossIncome: number; // slipGrossIncome when > 0, otherwise grossIncome (app cycle)
  grossIncomeSource: 'SLIP' | 'APP';
  socialSecurity: number;
  providentFund: number;
  taxPaid: number;
  isRecorded: boolean;
  isBeforeWorkStart: boolean;
}

export interface TaxBracketBreakdownRow {
  id: string;
  label: string;
  minIncome: number;
  maxIncome: number | null; // null = no upper bound
  ratePercent: number;
  taxableInBracket: number;
  taxInBracket: number;
  isActive: boolean;
}

export interface CustomStimulusBreakdownRow {
  id: string;
  name: string;
  inputAmount: number;
  effectiveAmount: number;
  maxLimit?: number;
  enabled: boolean;
  isCapped: boolean;
}

export interface AnnualTaxCalculationResult {
  year: number;
  monthlyRows: TaxMonthlyCycleRow[];
  cycleGrossIncomeTotal: number;
  slipGrossIncomeTotal: number;
  monthsWithSlipGrossCount: number;
  combinedMonthlyGrossIncomeTotal: number;
  grossIncomeSource: 'APP_CYCLES' | 'PAYSLIP_VAULT';
  grossIncomeFromSlipsOverride: number | null;
  primaryAnnualGrossIncome: number;
  otherIncomeBonus: number;
  otherIncomes: OtherTaxIncomeItem[];
  otherIncomesTotal: number;
  otherIncomesWithholdingTaxTotal: number;
  totalAnnualGrossIncome: number;

  // Standard 50% expense deduction (max 100,000)
  expenseDeduction: number;

  // Auto-pulled annual deductions from 12 cycles
  ssoAnnualCap: number;
  autoSocialSecurity: number;
  autoProvidentFund: number;

  // Effective capped deductions
  personalDeduction: number;
  spouseDeduction: number;
  childrenDeduction: number;
  parentsDeduction: number;
  disabledCareDeduction: number;
  effectivePrenatalExpense: number;
  effectiveSocialSecurity: number;
  effectiveProvidentFund: number;
  effectiveLifeInsurance: number;
  effectiveHealthSelf: number;
  effectiveLifeAndHealthCombined: number;
  lifeHealthCombinedCapped: boolean;
  effectiveHealthParents: number;
  effectivePensionInsurance: number;
  effectiveRmf: number;
  effectiveSsf: number;
  retirementBasketCapped: boolean;
  effectiveThaiEsg: number;
  effectiveHomeInterest: number;
  effectiveEasyEReceipt: number;
  customStimulusBreakdown: CustomStimulusBreakdownRow[];
  effectiveCustomStimulusTotal: number;
  donationCap: number;
  effectiveDonation2x: number;
  effectiveDonationGeneral: number;
  effectiveDonationsTotal: number;

  // Group subtotals & total deductions
  familyDeductionsTotal: number;
  insuranceAndFundsTotal: number;
  stimulusAndDonationsTotal: number;
  totalDeductions: number;

  // Taxable income & Progressive Tax
  netTaxableIncome: number;
  brackets: TaxBracketBreakdownRow[];
  totalComputedTax: number;
  marginalRatePercent: number;
  effectiveTaxRatePercent: number;

  // Withholding & Year-End Settlement
  cycleWithholdingTaxPaid: number;
  totalWithholdingTaxPaid: number;
  settlementDiff: number; // totalWithholdingTaxPaid - totalComputedTax (>0 refund, <0 payable)
  settlementStatus: 'REFUND' | 'PAYABLE' | 'EVEN';
  settlementAmountAbs: number;
}

const THAI_TAX_BRACKETS: Array<{
  id: string;
  label: string;
  minIncome: number;
  maxIncome: number | null;
  ratePercent: number;
}> = [
  { id: 'b0', label: '0 - 150,000 บาท', minIncome: 0, maxIncome: 150000, ratePercent: 0 },
  { id: 'b5', label: '150,001 - 300,000 บาท', minIncome: 150000, maxIncome: 300000, ratePercent: 5 },
  { id: 'b10', label: '300,001 - 500,000 บาท', minIncome: 300000, maxIncome: 500000, ratePercent: 10 },
  { id: 'b15', label: '500,001 - 750,000 บาท', minIncome: 500000, maxIncome: 750000, ratePercent: 15 },
  { id: 'b20', label: '750,001 - 1,000,000 บาท', minIncome: 750000, maxIncome: 1000000, ratePercent: 20 },
  { id: 'b25', label: '1,000,001 - 2,000,000 บาท', minIncome: 1000000, maxIncome: 2000000, ratePercent: 25 },
  { id: 'b30', label: '2,000,001 - 5,000,000 บาท', minIncome: 2000000, maxIncome: 5000000, ratePercent: 30 },
  { id: 'b35', label: '5,000,001 บาทขึ้นไป', minIncome: 5000000, maxIncome: null, ratePercent: 35 },
];

export function getAnnualSocialSecurityCap(year: number): number {
  return year >= 2026 ? 10500 : 9000;
}

export function calculateProgressiveThaiTax(netTaxableIncome: number): {
  totalTax: number;
  marginalRatePercent: number;
  brackets: TaxBracketBreakdownRow[];
} {
  const safeTaxable = Math.max(0, round2(netTaxableIncome));
  let totalTax = 0;
  let marginalRatePercent = 0;

  const brackets: TaxBracketBreakdownRow[] = THAI_TAX_BRACKETS.map((b) => {
    const upper = b.maxIncome ?? Infinity;
    const taxableInBracket =
      safeTaxable > b.minIncome
        ? round2(Math.min(safeTaxable, upper) - b.minIncome)
        : 0;
    const taxInBracket = round2(taxableInBracket * (b.ratePercent / 100));
    if (taxableInBracket > 0) {
      marginalRatePercent = b.ratePercent;
    }
    totalTax = round2(totalTax + taxInBracket);

    return {
      ...b,
      taxableInBracket,
      taxInBracket,
      isActive: taxableInBracket > 0 || (safeTaxable === 0 && b.ratePercent === 0),
    };
  });

  return {
    totalTax,
    marginalRatePercent,
    brackets,
  };
}

export function extractYearMonthlyTaxRows(
  year: number,
  allCycleRecords: Record<string, DailyRecord[]>,
  cycleTaxes: Record<string, number>,
  settings: PayrollSettings,
  salaryIncrements: SalaryIncrementRecord[] = [],
  monthlyGrossIncomeMap?: Record<string, number | null>
): TaxMonthlyCycleRow[] {
  const hasWorkStartDate = Boolean(settings.workStartDate && settings.workStartDate.trim() !== '');
  const startCycle = hasWorkStartDate
    ? getCycleForDate(settings.workStartDate!, settings.cycleStartDay, settings.cycleEndDay)
    : null;

  const rows: TaxMonthlyCycleRow[] = [];

  for (let m = 0; m < 12; m++) {
    const cycleKey = `${year}-${String(m + 1).padStart(2, '0')}`;
    const hasCustomRecords = Boolean(allCycleRecords[cycleKey] && allCycleRecords[cycleKey].length > 0);
    const isBeforeWorkStart =
      Boolean(startCycle) &&
      !hasCustomRecords &&
      (year < startCycle!.year || (year === startCycle!.year && m < startCycle!.month));

    const prevMonthIndex = m === 0 ? 11 : m - 1;
    const prevMonthYear = m === 0 ? year - 1 : year;
    const cyclePeriodLabel = `${settings.cycleStartDay} ${SHORT_THAI_MONTHS[prevMonthIndex]} ${prevMonthYear} - ${settings.cycleEndDay} ${SHORT_THAI_MONTHS[m]} ${year}`;
    const cycleTax = round2(Math.max(0, Number(cycleTaxes[cycleKey]) || 0));

    const rawSlipGross = monthlyGrossIncomeMap?.[cycleKey];
    const slipGrossIncome =
      typeof rawSlipGross === 'number' && Number.isFinite(rawSlipGross) && rawSlipGross > 0
        ? round2(rawSlipGross)
        : null;

    if (isBeforeWorkStart) {
      const effectiveGrossIncome = slipGrossIncome !== null ? slipGrossIncome : 0;
      rows.push({
        cycleKey,
        year,
        monthIndex: m,
        monthName: FULL_THAI_MONTHS[m],
        shortMonthName: SHORT_THAI_MONTHS[m],
        cyclePeriodLabel,
        baseSalary: 0,
        otAmount: 0,
        allowancesAmount: 0,
        grossIncome: 0,
        slipGrossIncome,
        effectiveGrossIncome,
        grossIncomeSource: slipGrossIncome !== null ? 'SLIP' : 'APP',
        socialSecurity: 0,
        providentFund: 0,
        taxPaid: cycleTax,
        isRecorded: false,
        isBeforeWorkStart: true,
      });
      continue;
    }

    const records = hasCustomRecords
      ? allCycleRecords[cycleKey]
      : createCycleRecords(year, m, settings);

    const effectiveSalary = getEffectiveSalaryForCycle(
      year,
      m,
      salaryIncrements,
      settings.baseSalary
    );

    const summary = calculatePayroll(records, {
      ...settings,
      baseSalary: effectiveSalary,
      taxPaid: cycleTax,
    });

    const allowancesAmount = round2(
      summary.adjustedDiligenceAmount + summary.adjustedShiftAmount + summary.totalFixedAllowances
    );
    const grossIncome = round2(effectiveSalary + summary.totalOtAmount + allowancesAmount);
    const effectiveGrossIncome = slipGrossIncome !== null ? slipGrossIncome : grossIncome;

    rows.push({
      cycleKey,
      year,
      monthIndex: m,
      monthName: FULL_THAI_MONTHS[m],
      shortMonthName: SHORT_THAI_MONTHS[m],
      cyclePeriodLabel,
      baseSalary: effectiveSalary,
      otAmount: summary.totalOtAmount,
      allowancesAmount,
      grossIncome,
      slipGrossIncome,
      effectiveGrossIncome,
      grossIncomeSource: slipGrossIncome !== null ? 'SLIP' : 'APP',
      socialSecurity: summary.socialSecurityAmount,
      providentFund: summary.providentFundAmount,
      taxPaid: cycleTax,
      isRecorded: hasCustomRecords,
      isBeforeWorkStart: false,
    });
  }

  return rows;
}

export function calculateAnnualTaxPlan(params: {
  year: number;
  allCycleRecords: Record<string, DailyRecord[]>;
  cycleTaxes: Record<string, number>;
  settings: PayrollSettings;
  salaryIncrements?: SalaryIncrementRecord[];
  paySlips?: PaySlipAttachment[];
  configOverride?: Partial<TaxDeductionConfig> | null;
}): AnnualTaxCalculationResult {
  const {
    year,
    allCycleRecords,
    cycleTaxes,
    settings,
    salaryIncrements = [],
    paySlips = [],
    configOverride,
  } = params;

  const savedConfig = settings.yearlyTaxDeductions?.[year];
  const cfg = normalizeTaxDeductionConfig(configOverride ?? savedConfig);

  // Resolve per-month slip/overridden gross income:
  // 1. Explicit key in monthlyGrossIncomeOverrides (> 0 uses override, 0 explicitly disables slip fallback to app cycle)
  // 2. Otherwise use PaySlip Vault total gross income for that month if available (> 0)
  const vaultCycleGrossMap =
    paySlips.length > 0 ? aggregateYearPaySlipsForTaxSync(paySlips, year).cycleGrossIncomeUpdates : {};
  const resolvedMonthlyGrossMap: Record<string, number | null> = {};
  const overrideMap = cfg.monthlyGrossIncomeOverrides || {};

  for (let m = 0; m < 12; m++) {
    const ck = `${year}-${String(m + 1).padStart(2, '0')}`;
    if (Object.prototype.hasOwnProperty.call(overrideMap, ck)) {
      const overrideVal = round2(Math.max(0, Number(overrideMap[ck]) || 0));
      resolvedMonthlyGrossMap[ck] = overrideVal > 0 ? overrideVal : null;
    } else if (vaultCycleGrossMap[ck] && vaultCycleGrossMap[ck] > 0) {
      resolvedMonthlyGrossMap[ck] = round2(vaultCycleGrossMap[ck]);
    } else {
      resolvedMonthlyGrossMap[ck] = null;
    }
  }

  const monthlyRows = extractYearMonthlyTaxRows(
    year,
    allCycleRecords,
    cycleTaxes,
    settings,
    salaryIncrements,
    resolvedMonthlyGrossMap
  );

  const cycleGrossIncomeTotal = round2(
    monthlyRows.reduce((sum, r) => sum + r.grossIncome, 0)
  );
  const slipGrossIncomeTotal = round2(
    monthlyRows.reduce((sum, r) => sum + (r.slipGrossIncome ?? 0), 0)
  );
  const monthsWithSlipGrossCount = monthlyRows.filter((r) => r.grossIncomeSource === 'SLIP').length;
  const combinedMonthlyGrossIncomeTotal = round2(
    monthlyRows.reduce((sum, r) => sum + r.effectiveGrossIncome, 0)
  );

  const hasLegacySlipGrossOverride =
    cfg.grossIncomeFromSlipsOverride !== null &&
    cfg.grossIncomeFromSlipsOverride !== undefined;
  const grossIncomeFromSlipsOverride = hasLegacySlipGrossOverride
    ? round2(Math.max(0, cfg.grossIncomeFromSlipsOverride!))
    : null;

  let grossIncomeSource: 'APP_CYCLES' | 'PAYSLIP_VAULT' = 'APP_CYCLES';
  let primaryAnnualGrossIncome = cycleGrossIncomeTotal;

  if (monthsWithSlipGrossCount > 0) {
    // Hybrid per-month mode: uses each month's synced/recorded slip grossIncome when > 0,
    // and falls back to the app's calculated cycle grossIncome for remaining months.
    grossIncomeSource = 'PAYSLIP_VAULT';
    primaryAnnualGrossIncome = combinedMonthlyGrossIncomeTotal;
  } else if (hasLegacySlipGrossOverride) {
    grossIncomeSource = 'PAYSLIP_VAULT';
    primaryAnnualGrossIncome = grossIncomeFromSlipsOverride!;
  }

  const otherIncomeBonus = cfg.otherIncomeBonus;
  const otherIncomes = cfg.otherIncomes || [];
  const otherIncomesTotal = round2(
    otherIncomes.reduce((sum, item) => sum + Math.max(0, round2(Number(item.amount) || 0)), 0)
  );
  const otherIncomesWithholdingTaxTotal = round2(
    otherIncomes.reduce(
      (sum, item) => sum + Math.max(0, round2(Number(item.withholdingTax) || 0)),
      0
    )
  );
  const totalAnnualGrossIncome = round2(
    primaryAnnualGrossIncome + otherIncomeBonus + otherIncomesTotal
  );

  // Standard 50% expense deduction capped at 100,000 THB
  const expenseDeduction = round2(Math.min(totalAnnualGrossIncome * 0.5, 100000));

  // Auto-sum SSO & PVD from 12 cycles
  const ssoAnnualCap = getAnnualSocialSecurityCap(year);
  const rawAutoSso = round2(monthlyRows.reduce((sum, r) => sum + r.socialSecurity, 0));
  const autoSocialSecurity = round2(Math.min(rawAutoSso, ssoAnnualCap));
  const autoProvidentFund = round2(monthlyRows.reduce((sum, r) => sum + r.providentFund, 0));

  // Group 1: Personal & Family
  const personalDeduction = 60000;
  const spouseDeduction = cfg.hasSpouse ? 60000 : 0;
  const childrenDeduction = round2(
    cfg.childCountBefore2018 * 30000 + cfg.childCountFrom2018 * 60000
  );
  const parentsDeduction = round2(Math.min(4, cfg.parentsCareCount) * 30000);
  const disabledCareDeduction = round2(Math.max(0, cfg.disabledCareCount) * 60000);
  const effectivePrenatalExpense = round2(Math.min(cfg.prenatalAndChildbirthExpense, 60000));
  const familyDeductionsTotal = round2(
    personalDeduction +
      spouseDeduction +
      childrenDeduction +
      parentsDeduction +
      disabledCareDeduction +
      effectivePrenatalExpense
  );

  // Group 2: Insurance & Funds
  const rawSsoInput =
    cfg.socialSecurityOverride !== null && cfg.socialSecurityOverride !== undefined
      ? cfg.socialSecurityOverride
      : autoSocialSecurity;
  const effectiveSocialSecurity = round2(Math.min(Math.max(0, rawSsoInput), ssoAnnualCap));

  const rawPvdInput =
    cfg.providentFundOverride !== null && cfg.providentFundOverride !== undefined
      ? cfg.providentFundOverride
      : autoProvidentFund;

  const effectiveLifeInsurance = round2(Math.min(cfg.lifeInsurance, 100000));
  const effectiveHealthSelf = round2(Math.min(cfg.healthInsuranceSelf, 25000));
  const lifeHealthCombinedRaw = round2(effectiveLifeInsurance + effectiveHealthSelf);
  const effectiveLifeAndHealthCombined = round2(Math.min(lifeHealthCombinedRaw, 100000));
  const lifeHealthCombinedCapped = lifeHealthCombinedRaw > 100000;

  const effectiveHealthParents = round2(Math.min(cfg.healthInsuranceParents, 15000));

  const fifteenPercentIncome = round2(totalAnnualGrossIncome * 0.15);
  const thirtyPercentIncome = round2(totalAnnualGrossIncome * 0.3);
  const pensionCappedIndividual = round2(
    Math.min(cfg.pensionInsurance, fifteenPercentIncome, 200000)
  );
  const rmfCappedIndividual = round2(Math.min(cfg.rmfAmount, thirtyPercentIncome, 500000));
  const ssfCappedIndividual = round2(Math.min(cfg.ssfAmount, thirtyPercentIncome, 200000));
  const pvdCappedIndividual = round2(Math.min(Math.max(0, rawPvdInput), 500000));

  // Retirement basket cap: PVD + Pension Insurance + RMF + SSF <= 500,000 THB
  const retirementRawSum = round2(
    pvdCappedIndividual + pensionCappedIndividual + rmfCappedIndividual + ssfCappedIndividual
  );
  const retirementBasketCapped = retirementRawSum > 500000;
  let effectiveProvidentFund = pvdCappedIndividual;
  let effectivePensionInsurance = pensionCappedIndividual;
  let effectiveRmf = rmfCappedIndividual;
  let effectiveSsf = ssfCappedIndividual;
  if (retirementBasketCapped) {
    let remainingBasket = 500000;
    effectiveProvidentFund = Math.min(pvdCappedIndividual, remainingBasket);
    remainingBasket = round2(remainingBasket - effectiveProvidentFund);
    effectivePensionInsurance = Math.min(pensionCappedIndividual, remainingBasket);
    remainingBasket = round2(remainingBasket - effectivePensionInsurance);
    effectiveRmf = Math.min(rmfCappedIndividual, remainingBasket);
    remainingBasket = round2(remainingBasket - effectiveRmf);
    effectiveSsf = Math.min(ssfCappedIndividual, remainingBasket);
  }

  // Thai ESG has independent cap (max 30% of assessable income and <= 300,000 THB)
  const effectiveThaiEsg = round2(Math.min(cfg.thaiEsgAmount, thirtyPercentIncome, 300000));

  const insuranceAndFundsTotal = round2(
    effectiveSocialSecurity +
      effectiveProvidentFund +
      effectiveLifeAndHealthCombined +
      effectiveHealthParents +
      effectivePensionInsurance +
      effectiveRmf +
      effectiveSsf +
      effectiveThaiEsg
  );

  // Group 3: Stimulus (Home Interest + Dynamic Custom Stimulus Projects)
  const effectiveHomeInterest = round2(Math.min(cfg.homeLoanInterest, 100000));

  const customStimulusBreakdown: CustomStimulusBreakdownRow[] = (
    cfg.customStimulusItems || []
  ).map((item) => {
    const inputAmount = Math.max(0, round2(Number(item.amount) || 0));
    const hasLimit = item.maxLimit !== undefined && item.maxLimit !== null && Number(item.maxLimit) > 0;
    const limitVal = hasLimit ? round2(Number(item.maxLimit)) : undefined;
    const enabled = item.enabled !== false;
    const effectiveAmount = !enabled
      ? 0
      : limitVal !== undefined
      ? round2(Math.min(inputAmount, limitVal))
      : inputAmount;
    const isCapped = Boolean(enabled && limitVal !== undefined && inputAmount > limitVal);
    return {
      id: item.id,
      name: item.name,
      inputAmount,
      effectiveAmount,
      ...(limitVal !== undefined ? { maxLimit: limitVal } : {}),
      enabled,
      isCapped,
    };
  });

  const effectiveCustomStimulusTotal = round2(
    customStimulusBreakdown.reduce((sum, item) => sum + item.effectiveAmount, 0)
  );
  const effectiveEasyEReceipt = effectiveCustomStimulusTotal;

  // Donations: max 10% of income after expenses & all other deductions
  const deductionsBeforeDonation = round2(
    familyDeductionsTotal +
      insuranceAndFundsTotal +
      effectiveHomeInterest +
      effectiveCustomStimulusTotal
  );
  const incomeAfterOtherDeductions = Math.max(
    0,
    round2(totalAnnualGrossIncome - expenseDeduction - deductionsBeforeDonation)
  );
  const donationCap = round2(incomeAfterOtherDeductions * 0.1);
  const effectiveDonation2x = round2(Math.min(cfg.donation2xEducation * 2, donationCap));
  const remainingDonationCap = Math.max(0, round2(donationCap - effectiveDonation2x));
  const effectiveDonationGeneral = round2(Math.min(cfg.donationGeneral, remainingDonationCap));
  const effectiveDonationsTotal = round2(effectiveDonation2x + effectiveDonationGeneral);

  const stimulusAndDonationsTotal = round2(
    effectiveHomeInterest + effectiveCustomStimulusTotal + effectiveDonationsTotal
  );

  const totalDeductions = round2(
    familyDeductionsTotal + insuranceAndFundsTotal + stimulusAndDonationsTotal
  );

  const netTaxableIncome = Math.max(
    0,
    round2(totalAnnualGrossIncome - expenseDeduction - totalDeductions)
  );

  const {
    totalTax: totalComputedTax,
    marginalRatePercent,
    brackets,
  } = calculateProgressiveThaiTax(netTaxableIncome);

  const effectiveTaxRatePercent =
    totalAnnualGrossIncome > 0
      ? round2((totalComputedTax / totalAnnualGrossIncome) * 100)
      : 0;

  const cycleWithholdingTaxPaid = round2(
    monthlyRows.reduce((sum, r) => sum + r.taxPaid, 0)
  );
  const totalWithholdingTaxPaid = round2(
    cycleWithholdingTaxPaid + otherIncomesWithholdingTaxTotal
  );
  const settlementDiff = round2(totalWithholdingTaxPaid - totalComputedTax);

  let settlementStatus: 'REFUND' | 'PAYABLE' | 'EVEN' = 'EVEN';
  if (settlementDiff > 0.005) {
    settlementStatus = 'REFUND';
  } else if (settlementDiff < -0.005) {
    settlementStatus = 'PAYABLE';
  }

  return {
    year,
    monthlyRows,
    cycleGrossIncomeTotal,
    slipGrossIncomeTotal,
    monthsWithSlipGrossCount,
    combinedMonthlyGrossIncomeTotal,
    grossIncomeSource,
    grossIncomeFromSlipsOverride,
    primaryAnnualGrossIncome,
    otherIncomeBonus,
    otherIncomes,
    otherIncomesTotal,
    otherIncomesWithholdingTaxTotal,
    totalAnnualGrossIncome,
    expenseDeduction,
    ssoAnnualCap,
    autoSocialSecurity,
    autoProvidentFund,
    personalDeduction,
    spouseDeduction,
    childrenDeduction,
    parentsDeduction,
    disabledCareDeduction,
    effectivePrenatalExpense,
    effectiveSocialSecurity,
    effectiveProvidentFund,
    effectiveLifeInsurance,
    effectiveHealthSelf,
    effectiveLifeAndHealthCombined,
    lifeHealthCombinedCapped,
    effectiveHealthParents,
    effectivePensionInsurance,
    effectiveRmf,
    effectiveSsf,
    retirementBasketCapped,
    effectiveThaiEsg,
    effectiveHomeInterest,
    effectiveEasyEReceipt,
    customStimulusBreakdown,
    effectiveCustomStimulusTotal,
    donationCap,
    effectiveDonation2x,
    effectiveDonationGeneral,
    effectiveDonationsTotal,
    familyDeductionsTotal,
    insuranceAndFundsTotal,
    stimulusAndDonationsTotal,
    totalDeductions,
    netTaxableIncome,
    brackets,
    totalComputedTax,
    marginalRatePercent,
    effectiveTaxRatePercent,
    cycleWithholdingTaxPaid,
    totalWithholdingTaxPaid,
    settlementDiff,
    settlementStatus,
    settlementAmountAbs: round2(Math.abs(settlementDiff)),
  };
}

export interface CycleSlipGrossBreakdown {
  total: number;
  regular: number;
  bonus: number;
  bonusCount: number;
  hasExplicitGross: boolean;
  usedFallback: boolean;
}

export interface PaySlipAnnualSyncSummary {
  year: number;
  rawSlipCount: number;
  regularSlipCount: number;
  bonusSlipCount: number;
  totalDedupedSlipCount: number;
  uniqueCycleCount: number;
  cycleTaxUpdates: Record<string, number>;
  /** Per-month gross income from REGULAR salary slips ONLY (excludes bonus slips to prevent double-counting). */
  cycleGrossIncomeUpdates: Record<string, number>;
  cycleSlipGrossBreakdown: Record<string, CycleSlipGrossBreakdown>;
  slipsWithTaxCount: number;
  totalTaxFromSlips: number;
  slipsWithSsoCount: number;
  totalSocialSecurityFromSlips: number;
  ssoAnnualCap: number;
  cappedSocialSecurityFromSlips: number;
  totalBonusIncomeFromSlips: number;
  regularGrossIncomeFromSlips: number;
  bonusGrossIncomeFromSlips: number;
  totalGrossIncomeFromSlips: number;
  regularSlipsWithGrossIncomeCount: number;
  regularSlipsUsingGrossFallbackCount: number;
  regularSlipsMissingGrossIncomeCount: number;
  slipsWithGrossIncomeCount: number;
  slipsUsingGrossFallbackCount: number;
  slipsMissingGrossIncomeCount: number;
}

export type SlipGrossIncomeSource = 'explicit' | 'fallback' | 'none';

/**
 * Normalizes a slip's type, defaulting legacy slips without `slipType` to `'regular'`.
 */
export function getNormalizedSlipType(slip: Pick<PaySlipAttachment, 'slipType'>): 'regular' | 'bonus' {
  return slip.slipType === 'bonus' ? 'bonus' : 'regular';
}

/**
 * Resolves total gross assessable income (`TOTAL_INCOME`) for a single pay slip:
 * 1. Explicit `grossIncome > 0` when recorded on the slip.
 * 2. Safe fallback `netIncome + incomeTax + socialSecurity` for older slips without `grossIncome`.
 * 3. For legacy bonus slips that only recorded `baseSalary` (with net/tax/sso empty), falls back to `baseSalary`.
 */
export function getSlipGrossIncomeForTax(slip: PaySlipAttachment): {
  amount: number;
  source: SlipGrossIncomeSource;
} {
  if (
    typeof slip.grossIncome === 'number' &&
    Number.isFinite(slip.grossIncome) &&
    slip.grossIncome > 0
  ) {
    return { amount: round2(slip.grossIncome), source: 'explicit' };
  }

  const net =
    typeof slip.netIncome === 'number' && Number.isFinite(slip.netIncome) && slip.netIncome > 0
      ? slip.netIncome
      : 0;
  const tax =
    typeof slip.incomeTax === 'number' && Number.isFinite(slip.incomeTax) && slip.incomeTax > 0
      ? slip.incomeTax
      : 0;
  const sso =
    typeof slip.socialSecurity === 'number' &&
    Number.isFinite(slip.socialSecurity) &&
    slip.socialSecurity > 0
      ? slip.socialSecurity
      : 0;

  const reconstructed = round2(net + tax + sso);
  if (reconstructed > 0) {
    return { amount: reconstructed, source: 'fallback' };
  }

  if (
    getNormalizedSlipType(slip) === 'bonus' &&
    typeof slip.baseSalary === 'number' &&
    Number.isFinite(slip.baseSalary) &&
    slip.baseSalary > 0
  ) {
    return { amount: round2(slip.baseSalary), source: 'fallback' };
  }

  return { amount: 0, source: 'none' };
}

/**
 * Extracts gross assessable income from a bonus pay slip:
 * prefers explicit `grossIncome > 0`, otherwise falls back to `netIncome + incomeTax + socialSecurity`
 * (or `baseSalary` if net/tax/sso are empty).
 */
export function getBonusSlipIncome(slip: PaySlipAttachment): number {
  return getSlipGrossIncomeForTax(slip).amount;
}

/**
 * Computes combined monthly withholding tax (`INCOME_TAX`) for a single cycleKey by summing
 * the latest regular slip (if any) plus all bonus slips in that same month.
 */
export function computeCycleCombinedTaxFromSlips(
  paySlips: PaySlipAttachment[],
  cycleKey: string
): {
  totalTax: number;
  hasTax: boolean;
  regularTax: number;
  bonusTax: number;
  bonusCount: number;
} {
  const cleanKey = (cycleKey || '').trim();
  const matching = paySlips.filter((s) => (s.cycleKey || '').trim() === cleanKey);

  const regularSlips = matching
    .filter((s) => getNormalizedSlipType(s) === 'regular')
    .sort((a, b) => (b.updatedAt || b.createdAt || '').localeCompare(a.updatedAt || a.createdAt || ''));

  const bonusSlips = matching.filter((s) => getNormalizedSlipType(s) === 'bonus');

  let hasTax = false;
  let regularTax = 0;
  let bonusTax = 0;

  const latestRegular = regularSlips[0];
  if (
    latestRegular &&
    typeof latestRegular.incomeTax === 'number' &&
    Number.isFinite(latestRegular.incomeTax) &&
    latestRegular.incomeTax >= 0
  ) {
    regularTax = round2(latestRegular.incomeTax);
    hasTax = true;
  }

  for (const bonusSlip of bonusSlips) {
    if (
      typeof bonusSlip.incomeTax === 'number' &&
      Number.isFinite(bonusSlip.incomeTax) &&
      bonusSlip.incomeTax >= 0
    ) {
      bonusTax = round2(bonusTax + round2(bonusSlip.incomeTax));
      hasTax = true;
    }
  }

  return {
    totalTax: round2(regularTax + bonusTax),
    hasTax,
    regularTax,
    bonusTax,
    bonusCount: bonusSlips.length,
  };
}

/**
 * Aggregates pay slips for a given tax year, keeping `regular` and `bonus` slips separate:
 * - Deduplicates `regular` slips by `cycleKey` (latest wins per month) so a bonus slip with SSO = 0
 *   never overwrites a regular monthly slip.
 * - Counts `slipsWithSsoCount` strictly as unique months with SSO > 0, and caps total SSO at the
 *   year's legal limit (`getAnnualSocialSecurityCap(year)`).
 * - Sums monthly withholding tax (`incomeTax`) from BOTH the latest regular slip and any bonus
 *   slip(s) in the same `cycleKey`.
 * - Aggregates bonus slip gross income (`baseSalary > 0 ? baseSalary : netIncome + incomeTax`).
 */
export function aggregateYearPaySlipsForTaxSync(
  paySlips: PaySlipAttachment[],
  year: number
): PaySlipAnnualSyncSummary {
  const yearPrefix = `${year}-`;
  const matching = paySlips.filter((s) => {
    const ck = (s.cycleKey || '').trim();
    if (!ck.startsWith(yearPrefix)) return false;
    const m = Number(ck.slice(5, 7));
    return /^\d{4}-\d{2}$/.test(ck) && m >= 1 && m <= 12;
  });

  // Sort newest first by updatedAt/createdAt so latest uploaded/edited regular slip wins per month
  const sortedNewestFirst = [...matching].sort((a, b) => {
    const bTime = b.updatedAt || b.createdAt || '';
    const aTime = a.updatedAt || a.createdAt || '';
    return bTime.localeCompare(aTime);
  });

  const latestRegularByCycle = new Map<string, PaySlipAttachment>();
  const bonusSlipsByCycle = new Map<string, PaySlipAttachment[]>();
  const allBonusSlips: PaySlipAttachment[] = [];
  const allCycleKeys = new Set<string>();

  for (const slip of sortedNewestFirst) {
    const ck = slip.cycleKey.trim();
    allCycleKeys.add(ck);

    if (getNormalizedSlipType(slip) === 'bonus') {
      allBonusSlips.push(slip);
      const list = bonusSlipsByCycle.get(ck) || [];
      list.push(slip);
      bonusSlipsByCycle.set(ck, list);
    } else if (!latestRegularByCycle.has(ck)) {
      latestRegularByCycle.set(ck, slip);
    }
  }

  const cycleTaxUpdates: Record<string, number> = {};
  let slipsWithTaxCount = 0;
  let totalTaxFromSlips = 0;
  let slipsWithSsoCount = 0;
  let totalSocialSecurityFromSlips = 0;

  const sortedCycles = Array.from(allCycleKeys).sort((a, b) => a.localeCompare(b));

  for (const ck of sortedCycles) {
    const regularSlip = latestRegularByCycle.get(ck);
    const cycleBonusSlips = bonusSlipsByCycle.get(ck) || [];

    let monthHasTax = false;
    let monthTax = 0;
    let monthSso = 0;

    if (regularSlip) {
      if (
        typeof regularSlip.incomeTax === 'number' &&
        Number.isFinite(regularSlip.incomeTax) &&
        regularSlip.incomeTax >= 0
      ) {
        monthTax = round2(monthTax + round2(regularSlip.incomeTax));
        monthHasTax = true;
      }

      if (
        typeof regularSlip.socialSecurity === 'number' &&
        Number.isFinite(regularSlip.socialSecurity) &&
        regularSlip.socialSecurity > 0
      ) {
        monthSso = round2(monthSso + round2(regularSlip.socialSecurity));
      }
    }

    for (const bonusSlip of cycleBonusSlips) {
      if (
        typeof bonusSlip.incomeTax === 'number' &&
        Number.isFinite(bonusSlip.incomeTax) &&
        bonusSlip.incomeTax >= 0
      ) {
        monthTax = round2(monthTax + round2(bonusSlip.incomeTax));
        monthHasTax = true;
      }

      if (
        typeof bonusSlip.socialSecurity === 'number' &&
        Number.isFinite(bonusSlip.socialSecurity) &&
        bonusSlip.socialSecurity > 0
      ) {
        monthSso = round2(monthSso + round2(bonusSlip.socialSecurity));
      }
    }

    if (monthHasTax) {
      cycleTaxUpdates[ck] = round2(monthTax);
      slipsWithTaxCount += 1;
      totalTaxFromSlips = round2(totalTaxFromSlips + round2(monthTax));
    }

    if (monthSso > 0) {
      slipsWithSsoCount += 1;
      totalSocialSecurityFromSlips = round2(totalSocialSecurityFromSlips + monthSso);
    }
  }

  const cycleGrossIncomeUpdates: Record<string, number> = {};
  const cycleSlipGrossBreakdown: Record<string, CycleSlipGrossBreakdown> = {};
  let regularGrossIncomeFromSlips = 0;
  let bonusGrossIncomeFromSlips = 0;
  let regularSlipsWithGrossIncomeCount = 0;
  let regularSlipsUsingGrossFallbackCount = 0;
  let regularSlipsMissingGrossIncomeCount = 0;
  let slipsWithGrossIncomeCount = 0;
  let slipsUsingGrossFallbackCount = 0;
  let slipsMissingGrossIncomeCount = 0;

  for (const ck of sortedCycles) {
    const regularSlip = latestRegularByCycle.get(ck);
    const cycleBonusSlips = bonusSlipsByCycle.get(ck) || [];

    let monthRegularGross = 0;
    let monthBonusGross = 0;
    let hasExplicitGross = false;
    let usedFallback = false;

    if (regularSlip) {
      const resolved = getSlipGrossIncomeForTax(regularSlip);
      monthRegularGross = resolved.amount;
      regularGrossIncomeFromSlips = round2(regularGrossIncomeFromSlips + resolved.amount);
      if (resolved.source === 'explicit') {
        regularSlipsWithGrossIncomeCount += 1;
        slipsWithGrossIncomeCount += 1;
        hasExplicitGross = true;
      } else if (resolved.source === 'fallback') {
        regularSlipsUsingGrossFallbackCount += 1;
        slipsUsingGrossFallbackCount += 1;
        usedFallback = true;
      } else {
        regularSlipsMissingGrossIncomeCount += 1;
        slipsMissingGrossIncomeCount += 1;
      }
    }

    for (const bonusSlip of cycleBonusSlips) {
      const resolved = getSlipGrossIncomeForTax(bonusSlip);
      monthBonusGross = round2(monthBonusGross + resolved.amount);
      bonusGrossIncomeFromSlips = round2(bonusGrossIncomeFromSlips + resolved.amount);
      if (resolved.source === 'explicit') {
        slipsWithGrossIncomeCount += 1;
      } else if (resolved.source === 'fallback') {
        slipsUsingGrossFallbackCount += 1;
      } else {
        slipsMissingGrossIncomeCount += 1;
      }
    }

    // Strictly map REGULAR salary slip gross income per month (bonus slips are pulled into the Bonus section)
    if (monthRegularGross > 0) {
      cycleGrossIncomeUpdates[ck] = monthRegularGross;
    }
    const monthTotalGross = round2(monthRegularGross + monthBonusGross);
    cycleSlipGrossBreakdown[ck] = {
      total: monthTotalGross,
      regular: monthRegularGross,
      bonus: monthBonusGross,
      bonusCount: cycleBonusSlips.length,
      hasExplicitGross,
      usedFallback,
    };
  }

  const totalGrossIncomeFromSlips = round2(regularGrossIncomeFromSlips + bonusGrossIncomeFromSlips);
  const totalBonusIncomeFromSlips = bonusGrossIncomeFromSlips;
  const ssoAnnualCap = getAnnualSocialSecurityCap(year);

  return {
    year,
    rawSlipCount: matching.length,
    regularSlipCount: latestRegularByCycle.size,
    bonusSlipCount: allBonusSlips.length,
    totalDedupedSlipCount: latestRegularByCycle.size + allBonusSlips.length,
    uniqueCycleCount: allCycleKeys.size,
    cycleTaxUpdates,
    cycleGrossIncomeUpdates,
    cycleSlipGrossBreakdown,
    slipsWithTaxCount,
    totalTaxFromSlips,
    slipsWithSsoCount,
    totalSocialSecurityFromSlips,
    ssoAnnualCap,
    cappedSocialSecurityFromSlips: round2(Math.min(totalSocialSecurityFromSlips, ssoAnnualCap)),
    totalBonusIncomeFromSlips,
    regularGrossIncomeFromSlips,
    bonusGrossIncomeFromSlips,
    totalGrossIncomeFromSlips,
    regularSlipsWithGrossIncomeCount,
    regularSlipsUsingGrossFallbackCount,
    regularSlipsMissingGrossIncomeCount,
    slipsWithGrossIncomeCount,
    slipsUsingGrossFallbackCount,
    slipsMissingGrossIncomeCount,
  };
}


