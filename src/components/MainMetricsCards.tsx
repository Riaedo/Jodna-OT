import React, { useEffect, useState } from 'react';
import { PayrollSettings, PayrollSummary } from '../types/overtime';
import {
  Wallet,
  Clock,
  Gift,
  ArrowUpRight,
  ShieldCheck,
  Receipt,
  TrendingDown,
  X,
} from 'lucide-react';
import { useMoneyVisibility, MONEY_MASK } from '../context/MoneyVisibilityContext';
import { round2 } from '../utils/calculator';

interface MainMetricsCardsProps {
  summary: PayrollSummary;
  settings: PayrollSettings;
  cycleTaxPaid?: number;
  onOpenPaySlip?: () => void;
  onUpdateTaxPaid?: (tax: number) => void;
}

type BreakdownModalType = 'ot' | 'deductions' | 'allowances' | null;

export const MainMetricsCards: React.FC<MainMetricsCardsProps> = ({
  summary,
  settings,
  cycleTaxPaid,
  onOpenPaySlip,
  onUpdateTaxPaid,
}) => {
  const { isMoneyHidden, formatMoney } = useMoneyVisibility();
  const [activeModal, setActiveModal] = useState<BreakdownModalType>(null);

  const currentTax = cycleTaxPaid !== undefined ? cycleTaxPaid : settings.taxPaid || 0;
  const leaveDeductions = round2(
    (Number(summary.diligenceDeduction) || 0) + (Number(summary.shiftAllowanceDeduction) || 0)
  );
  const fixedHousing = round2(Number(settings.housingAllowance) || 0);
  const fixedHardship = round2(Number(settings.hardshipAllowance) || 0);
  const dailyCustomAllowances = round2(
    Math.max(0, (Number(summary.totalFixedAllowances) || 0) - fixedHousing - fixedHardship)
  );
  const pfRatePercent = round2((Number(settings.providentFundRate) || 0) * 100);

  useEffect(() => {
    if (!activeModal) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setActiveModal(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeModal]);

  const handleCardKeyDown = (e: React.KeyboardEvent, modal: BreakdownModalType) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      setActiveModal(modal);
    }
  };

  const otItems: Array<{
    key: string;
    label: string;
    badgeCls: string;
    hours: number;
    rate: number;
    amount: number;
  }> = [
    {
      key: '1.5x',
      label: 'OT 1.5x (ล่วงเวลาปกติ)',
      badgeCls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35',
      hours: summary.totalOt1_5_hours,
      rate: summary.ot1_5_rate,
      amount: summary.ot1_5_amount,
    },
    {
      key: '1.0x',
      label: 'OT 1.0x (วันหยุดในเวลา)',
      badgeCls: 'bg-sky-500/15 text-sky-300 border-sky-500/35',
      hours: summary.totalOt1_0_hours,
      rate: summary.ot1_0_rate,
      amount: summary.ot1_0_amount,
    },
    ...(summary.totalOt2_0_hours > 0 || summary.ot2_0_amount > 0
      ? [
          {
            key: '2.0x',
            label: 'OT 2.0x (วันหยุดพิเศษ)',
            badgeCls: 'bg-amber-500/15 text-amber-300 border-amber-500/35',
            hours: summary.totalOt2_0_hours,
            rate: summary.ot2_0_rate,
            amount: summary.ot2_0_amount,
          },
        ]
      : []),
    {
      key: '3.0x',
      label: 'OT 3.0x (ล่วงเวลาวันหยุด)',
      badgeCls: 'bg-purple-500/15 text-purple-300 border-purple-500/35',
      hours: summary.totalOt3_0_hours,
      rate: summary.ot3_0_rate,
      amount: summary.ot3_0_amount,
    },
  ];

  return (
    <>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-4">
        {/* 1. Top-Left: เงินได้สุทธิ (Net Income) */}
        <div
          onClick={onOpenPaySlip}
          className="relative min-w-0 overflow-hidden rounded-xl sm:rounded-2xl p-2.5 sm:p-4 bg-gradient-to-br from-indigo-900 via-indigo-950 to-slate-900 text-white shadow-md border border-indigo-700/40 cursor-pointer hover:border-indigo-500/60 transition-all group flex flex-col justify-between"
        >
          <div className="absolute top-0 right-0 -mt-2 -mr-2 w-20 h-20 bg-indigo-500/10 rounded-full blur-xl pointer-events-none group-hover:bg-indigo-500/20 transition-all"></div>
          <div>
            <div className="flex items-center justify-between">
              <span className="text-[10px] sm:text-[11px] font-bold tracking-wider uppercase text-indigo-300 flex items-center gap-1 sm:gap-1.5">
                <Wallet className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-emerald-400 shrink-0" />
                <span className="truncate">เงินได้สุทธิ</span>
              </span>
              <span className="text-[9px] font-bold px-1.5 py-0.2 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 flex items-center gap-0.5 shrink-0">
                <ShieldCheck className="w-2.5 h-2.5" />
                <span className="hidden sm:inline">Net</span>
              </span>
            </div>

            <div className="mt-1 sm:mt-1.5">
              <div className="text-base xs:text-lg sm:text-2xl font-black tracking-tight text-white flex items-baseline gap-0.5 truncate">
                <span className="text-xs sm:text-base font-bold text-emerald-400">฿</span>
                <span className="truncate text-emerald-300 tabular-nums font-mono">
                  {formatMoney(summary.netIncome, { prefix: '' })}
                </span>
              </div>
              <p className="text-[9px] sm:text-[10px] text-slate-300 mt-0.5 flex items-center justify-between">
                <span className="truncate">(ก่อนหัก - ภาษี)</span>
                <ArrowUpRight className="w-3 h-3 text-indigo-400 shrink-0 hidden sm:block group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform" />
              </p>
            </div>
          </div>

          {/* ช่องใส่ค่าภาษีที่จ่ายไป เข้ามาคำนวณด้วย */}
          <div
            onClick={(e) => e.stopPropagation()}
            className="mt-2 pt-1.5 border-t border-indigo-800/60 flex flex-wrap xs:flex-nowrap items-center justify-between gap-1 text-[10px] sm:text-[11px]"
          >
            <span className="text-indigo-200 text-[10px] font-medium flex items-center gap-1 shrink-0">
              <Receipt className="w-3 h-3 text-amber-400 shrink-0" />
              <span className="truncate">ภาษี:</span>
            </span>
            <div className="flex items-center gap-0.5 bg-black/40 px-1.5 py-0.5 rounded-lg border border-indigo-400/40 focus-within:border-emerald-400 focus-within:bg-black/60 transition-colors flex-1 min-w-0 sm:flex-none justify-end">
              <span className="text-[10px] text-indigo-300 font-bold shrink-0">฿</span>
              {isMoneyHidden ? (
                <span
                  className="w-full min-w-0 sm:w-20 text-white font-bold text-[11px] text-right font-mono select-none py-0.5 truncate"
                  title="ปิดโหมดซ่อนเงินเพื่อดูหรือแก้ไขจำนวนภาษี"
                >
                  {MONEY_MASK}
                </span>
              ) : (
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={currentTax > 0 ? currentTax : ''}
                  placeholder="0.00"
                  onChange={(e) => {
                    const val = e.target.value === '' ? 0 : Math.max(0, Number(e.target.value) || 0);
                    if (onUpdateTaxPaid) {
                      onUpdateTaxPaid(val);
                    }
                  }}
                  className="w-full min-w-0 sm:w-20 bg-transparent text-white font-bold text-[11px] text-right focus:outline-none placeholder-slate-500"
                  title="ระบุภาษีที่จ่ายไป เพื่อนำมาหักคำนวณเงินได้สุทธิของรอบเดือนนี้"
                />
              )}
            </div>
          </div>
        </div>

        {/* 2. Top-Right: ค่า OT รวม (Total OT Pay) - Clickable */}
        <div
          role="button"
          tabIndex={0}
          onClick={() => setActiveModal('ot')}
          onKeyDown={(e) => handleCardKeyDown(e, 'ot')}
          aria-label="ดูรายละเอียดค่า OT รวม"
          className="relative min-w-0 overflow-hidden rounded-xl sm:rounded-2xl p-2.5 sm:p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-emerald-400/80 dark:hover:border-emerald-500/70 hover:shadow-md hover:shadow-emerald-500/10 shadow-sm transition-all cursor-pointer group flex flex-col justify-between focus:outline-none focus:ring-2 focus:ring-emerald-500/60"
        >
          <div>
            <div className="flex items-center justify-between gap-1">
              <span className="text-[10px] sm:text-[11px] font-bold tracking-wider uppercase text-slate-500 dark:text-slate-400 flex items-center gap-1 sm:gap-1.5 min-w-0">
                <Clock className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span className="truncate">ค่า OT รวม</span>
              </span>
              <div className="flex items-center gap-1 shrink-0">
                <span className="text-[9px] font-bold px-1.5 py-0.2 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 tabular-nums">
                  {summary.totalOtHours}h
                </span>
                <ArrowUpRight className="w-3.5 h-3.5 text-emerald-500/70 group-hover:text-emerald-400 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all" />
              </div>
            </div>
            <div className="mt-1 sm:mt-1.5">
              <div className="text-base xs:text-lg sm:text-2xl font-black tracking-tight text-emerald-600 dark:text-emerald-400 flex items-baseline gap-0.5 truncate">
                <span className="text-xs sm:text-base font-bold">฿</span>
                <span className="truncate tabular-nums font-mono">
                  {formatMoney(summary.totalOtAmount, { prefix: '' })}
                </span>
              </div>
              <p className="text-[9px] sm:text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                จาก <strong>{summary.totalOtHours} ชม.</strong>
              </p>
            </div>
          </div>

          <div className="mt-2 pt-1.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-1 text-[10px] text-slate-500 dark:text-slate-400 tabular-nums font-mono">
            <span className="truncate">1.5x: {formatMoney(summary.ot1_5_amount)}</span>
            <span className="text-[9px] font-sans text-emerald-600 dark:text-emerald-400 opacity-80 group-hover:opacity-100 shrink-0">
              ดูเพิ่ม
            </span>
          </div>
        </div>

        {/* 3. Bottom-Left: รายการหัก (Deductions) - Clickable */}
        <div
          role="button"
          tabIndex={0}
          onClick={() => setActiveModal('deductions')}
          onKeyDown={(e) => handleCardKeyDown(e, 'deductions')}
          aria-label="ดูรายละเอียดรายการหัก"
          title={`ปกส. ${formatMoney(summary.socialSecurityAmount)} · กองทุน ${formatMoney(summary.providentFundAmount)} · ภาษี ${formatMoney(summary.taxPaid)} · หักวันลา ${formatMoney(leaveDeductions)}`}
          className="relative min-w-0 overflow-hidden rounded-xl sm:rounded-2xl p-2.5 sm:p-4 bg-white dark:bg-slate-900 border border-rose-200/70 dark:border-rose-900/50 hover:border-rose-400 dark:hover:border-rose-500/70 hover:shadow-md hover:shadow-rose-500/10 shadow-sm transition-all cursor-pointer group flex flex-col justify-between focus:outline-none focus:ring-2 focus:ring-rose-500/60"
        >
          <div>
            <div className="flex items-center justify-between gap-1">
              <span className="text-[10px] sm:text-[11px] font-bold tracking-wider uppercase text-rose-600 dark:text-rose-400 flex items-center gap-1 sm:gap-1.5 min-w-0">
                <TrendingDown className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-rose-500 dark:text-rose-400 shrink-0" />
                <span className="truncate">รายการหัก</span>
              </span>
              <div className="flex items-center gap-1 shrink-0">
                <span className="hidden sm:inline text-[9px] font-semibold px-1.5 py-0.2 rounded-full bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800">
                  Deductions
                </span>
                <ArrowUpRight className="w-3.5 h-3.5 text-rose-500/70 group-hover:text-rose-400 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all" />
              </div>
            </div>
            <div className="mt-1 sm:mt-1.5">
              <div className="text-base xs:text-lg sm:text-2xl font-black tracking-tight text-rose-600 dark:text-rose-400 flex items-baseline gap-0.5 truncate">
                <span className="text-xs sm:text-base font-bold">-฿</span>
                <span className="truncate tabular-nums font-mono">
                  {formatMoney(summary.totalDeductions, { prefix: '' })}
                </span>
              </div>
              <p className="text-[9px] sm:text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 truncate tabular-nums font-mono">
                ปกส. {formatMoney(summary.socialSecurityAmount)} · กองทุน {formatMoney(summary.providentFundAmount)}
              </p>
            </div>
          </div>

          <div className="mt-2 pt-1.5 border-t border-rose-100/80 dark:border-slate-800 flex items-center justify-between gap-1 text-[10px] text-slate-500 dark:text-slate-400 tabular-nums font-mono">
            <span className="truncate">
              ภาษี {formatMoney(summary.taxPaid)}
              {leaveDeductions > 0 ? ` · หักลา ${formatMoney(leaveDeductions)}` : ''}
            </span>
            <span className="text-[9px] font-sans text-rose-600 dark:text-rose-400 opacity-80 group-hover:opacity-100 shrink-0">
              ดูเพิ่ม
            </span>
          </div>
        </div>

        {/* 4. Bottom-Right: สวัสดิการรวม (Total Allowances & Benefits) - Clickable */}
        <div
          role="button"
          tabIndex={0}
          onClick={() => setActiveModal('allowances')}
          onKeyDown={(e) => handleCardKeyDown(e, 'allowances')}
          aria-label="ดูรายละเอียดสวัสดิการรวม"
          className="relative min-w-0 overflow-hidden rounded-xl sm:rounded-2xl p-2.5 sm:p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-purple-400/80 dark:hover:border-purple-500/70 hover:shadow-md hover:shadow-purple-500/10 shadow-sm transition-all cursor-pointer group flex flex-col justify-between focus:outline-none focus:ring-2 focus:ring-purple-500/60"
        >
          <div>
            <div className="flex items-center justify-between gap-1">
              <span className="text-[10px] sm:text-[11px] font-bold tracking-wider uppercase text-slate-500 dark:text-slate-400 flex items-center gap-1 sm:gap-1.5 min-w-0">
                <Gift className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-purple-600 dark:text-purple-400 shrink-0" />
                <span className="truncate">สวัสดิการรวม</span>
              </span>
              <div className="flex items-center gap-1 shrink-0">
                <span className="hidden sm:inline text-[9px] font-semibold px-1.5 py-0.2 rounded-full bg-purple-50 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800">
                  Allowances
                </span>
                <ArrowUpRight className="w-3.5 h-3.5 text-purple-500/70 group-hover:text-purple-400 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all" />
              </div>
            </div>
            <div className="mt-1 sm:mt-1.5">
              <div className="text-base xs:text-lg sm:text-2xl font-black tracking-tight text-slate-900 dark:text-white flex items-baseline gap-0.5 truncate">
                <span className="text-xs sm:text-base font-bold text-purple-500">฿</span>
                <span className="truncate tabular-nums font-mono">
                  {formatMoney(summary.totalWelfareAmount, { prefix: '' })}
                </span>
              </div>
              <p className="text-[9px] sm:text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                บ้าน, กันดาร, ค่ากะ, เบี้ยขยัน
              </p>
            </div>
          </div>

          <div className="mt-2 pt-1.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-1 text-[10px] text-slate-500 dark:text-slate-400 tabular-nums font-mono">
            <span className="truncate">ค่าบ้าน {formatMoney(settings.housingAllowance)}</span>
            <span className="text-[9px] font-sans text-purple-600 dark:text-purple-400 opacity-80 group-hover:opacity-100 shrink-0">
              ดูเพิ่ม
            </span>
          </div>
        </div>
      </div>

      {/* Breakdown Pop-up Modal (Dark Neon, Mobile-Safe, Privacy-Mode Aware) */}
      {activeModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="kpi-breakdown-modal-title"
          onClick={() => setActiveModal(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-sm p-3"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-[calc(100vw-1.5rem)] max-w-md max-h-[88vh] overflow-y-auto rounded-2xl bg-slate-950 text-slate-100 shadow-2xl border ${
              activeModal === 'ot'
                ? 'border-emerald-500/45 shadow-emerald-950/60'
                : activeModal === 'deductions'
                ? 'border-rose-500/45 shadow-rose-950/60'
                : 'border-purple-500/45 shadow-purple-950/60'
            }`}
          >
            {/* Modal Header */}
            <div className="flex items-center justify-between gap-3 px-4 py-3.5 border-b border-slate-800/90 bg-slate-900/70 sticky top-0 z-10">
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className={`w-8 h-8 rounded-xl flex items-center justify-center border shrink-0 ${
                    activeModal === 'ot'
                      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-400'
                      : activeModal === 'deductions'
                      ? 'bg-rose-500/15 border-rose-500/40 text-rose-400'
                      : 'bg-purple-500/15 border-purple-500/40 text-purple-400'
                  }`}
                >
                  {activeModal === 'ot' ? (
                    <Clock className="w-4 h-4" />
                  ) : activeModal === 'deductions' ? (
                    <TrendingDown className="w-4 h-4" />
                  ) : (
                    <Gift className="w-4 h-4" />
                  )}
                </div>
                <div className="min-w-0">
                  <h3
                    id="kpi-breakdown-modal-title"
                    className="text-sm sm:text-base font-bold text-white truncate"
                  >
                    {activeModal === 'ot'
                      ? 'รายละเอียดค่า OT รวม (OT Breakdown)'
                      : activeModal === 'deductions'
                      ? 'รายละเอียดรายการหัก (Deductions)'
                      : 'รายละเอียดสวัสดิการรวม (Allowances)'}
                  </h3>
                  <p className="text-[11px] text-slate-400 truncate">
                    {activeModal === 'ot'
                      ? `ค่าแรงปกติ ${formatMoney(summary.hourlyRate)}/ชม. (ฐานเงินเดือน/${settings.daysPerMonth || 30}/${settings.hoursPerDay || 8})`
                      : activeModal === 'deductions'
                      ? 'สรุปรายการหักประจำรอบเดือนปัจจุบัน'
                      : 'สรุปเบี้ยเลี้ยงและสวัสดิการที่ได้รับสุทธิในรอบนี้'}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setActiveModal(null)}
                aria-label="ปิดหน้าต่าง"
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors shrink-0 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-4 space-y-3">
              {/* 1. OT BREAKDOWN */}
              {activeModal === 'ot' && (
                <>
                  <div className="space-y-2">
                    {otItems.map((item) => (
                      <div
                        key={item.key}
                        className="rounded-xl bg-slate-900/90 border border-slate-800 p-3 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span
                              className={`text-[10px] font-bold px-1.5 py-0.5 rounded border font-mono tabular-nums shrink-0 ${item.badgeCls}`}
                            >
                              {item.key}
                            </span>
                            <span className="text-xs sm:text-sm font-semibold text-slate-100 truncate">
                              {item.label}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-400 font-mono tabular-nums">
                            {item.hours} ชม. × {formatMoney(item.rate)}/ชม.
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div
                            className={`text-sm sm:text-base font-bold font-mono tabular-nums ${
                              item.amount > 0 ? 'text-emerald-400' : 'text-slate-500'
                            }`}
                          >
                            {formatMoney(item.amount)}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="rounded-xl bg-emerald-950/40 border border-emerald-500/40 p-3.5 space-y-1.5">
                    <div className="flex items-center justify-between text-xs text-emerald-200/90">
                      <span>ชั่วโมง OT รวมทั้งหมด</span>
                      <span className="font-bold font-mono tabular-nums text-emerald-300">
                        {summary.totalOtHours} ชม.
                      </span>
                    </div>
                    <div className="flex items-center justify-between pt-1.5 border-t border-emerald-500/25">
                      <span className="text-sm font-bold text-white">รวมค่า OT ทั้งหมด</span>
                      <span className="text-base sm:text-lg font-extrabold font-mono tabular-nums text-emerald-400">
                        {formatMoney(summary.totalOtAmount)}
                      </span>
                    </div>
                  </div>
                </>
              )}

              {/* 2. DEDUCTIONS BREAKDOWN */}
              {activeModal === 'deductions' && (
                <>
                  <div className="rounded-xl bg-slate-900/90 border border-slate-800 divide-y divide-slate-800/80">
                    <div className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-xs sm:text-sm font-semibold text-slate-100">
                          ประกันสังคม (ปกส.)
                        </div>
                        <div className="text-[11px] text-slate-400">
                          เพดานสูงสุด {formatMoney(settings.socialSecurityCap || 875)}/เดือน
                        </div>
                      </div>
                      <span className="text-sm font-bold font-mono tabular-nums text-rose-400 shrink-0">
                        {formatMoney(summary.socialSecurityAmount, { prefix: '-฿' })}
                      </span>
                    </div>

                    <div className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-xs sm:text-sm font-semibold text-slate-100">
                          กองทุนสำรองเลี้ยงชีพ (PVD)
                        </div>
                        <div className="text-[11px] text-slate-400 font-mono tabular-nums">
                          อัตราหักสะสม {pfRatePercent}% ของฐานเงินเดือน
                        </div>
                      </div>
                      <span className="text-sm font-bold font-mono tabular-nums text-rose-400 shrink-0">
                        {formatMoney(summary.providentFundAmount, { prefix: '-฿' })}
                      </span>
                    </div>

                    <div className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-xs sm:text-sm font-semibold text-slate-100">
                          ภาษีหัก ณ ที่จ่าย
                        </div>
                        <div className="text-[11px] text-slate-400">
                          ภาษีประจำรอบเดือนนี้
                        </div>
                      </div>
                      <span className="text-sm font-bold font-mono tabular-nums text-rose-400 shrink-0">
                        {formatMoney(summary.taxPaid, { prefix: '-฿' })}
                      </span>
                    </div>

                    <div className="px-3.5 py-2.5 flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-xs sm:text-sm font-semibold text-slate-100">
                          หักวันลา (ป่วย/กิจ)
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {summary.qualifyingLeaveDaysCount > 0 ? (
                            <>
                              ป่วย {summary.sickLeaveCount} วัน · กิจ {summary.personalLeaveCount} วัน
                              {summary.diligenceDeduction > 0 &&
                                ` (เบี้ยขยัน -${formatMoney(summary.diligenceDeduction)})`}
                              {summary.shiftAllowanceDeduction > 0 &&
                                ` (ค่ากะ -${formatMoney(summary.shiftAllowanceDeduction)})`}
                            </>
                          ) : (
                            'ไม่มีวันลาป่วย/ลากิจในรอบนี้'
                          )}
                        </div>
                      </div>
                      <span
                        className={`text-sm font-bold font-mono tabular-nums shrink-0 ${
                          leaveDeductions > 0 ? 'text-rose-400' : 'text-slate-500'
                        }`}
                      >
                        {formatMoney(leaveDeductions, { prefix: '-฿' })}
                      </span>
                    </div>

                    {summary.foodDeductionAmount > 0 && (
                      <div className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                        <span className="text-xs sm:text-sm font-semibold text-slate-100">
                          หักค่าอาหาร
                        </span>
                        <span className="text-sm font-bold font-mono tabular-nums text-rose-400 shrink-0">
                          {formatMoney(summary.foodDeductionAmount, { prefix: '-฿' })}
                        </span>
                      </div>
                    )}

                    {summary.otherDeductionsAmount > 0 && (
                      <div className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                        <span className="text-xs sm:text-sm font-semibold text-slate-100">
                          รายการหักอื่นๆ
                        </span>
                        <span className="text-sm font-bold font-mono tabular-nums text-rose-400 shrink-0">
                          {formatMoney(summary.otherDeductionsAmount, { prefix: '-฿' })}
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="rounded-xl bg-rose-950/45 border border-rose-500/45 p-3.5 flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-rose-200">
                      รวมรายการหักทั้งหมด
                    </span>
                    <span className="text-base sm:text-lg font-extrabold font-mono tabular-nums text-rose-400">
                      {formatMoney(summary.totalDeductions, { prefix: '-฿' })}
                    </span>
                  </div>
                </>
              )}

              {/* 3. ALLOWANCES BREAKDOWN */}
              {activeModal === 'allowances' && (
                <>
                  <div className="rounded-xl bg-slate-900/90 border border-slate-800 divide-y divide-slate-800/80">
                    <div className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-xs sm:text-sm font-semibold text-slate-100">
                          ค่าบ้าน (Housing Allowance)
                        </div>
                        <div className="text-[11px] text-slate-400">สวัสดิการประจำเดือน</div>
                      </div>
                      <span
                        className={`text-sm font-bold font-mono tabular-nums shrink-0 ${
                          fixedHousing > 0 ? 'text-purple-300' : 'text-slate-500'
                        }`}
                      >
                        {formatMoney(fixedHousing)}
                      </span>
                    </div>

                    <div className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-xs sm:text-sm font-semibold text-slate-100">
                          ค่ากันดาร (Hardship Allowance)
                        </div>
                        <div className="text-[11px] text-slate-400">สวัสดิการประจำเดือน</div>
                      </div>
                      <span
                        className={`text-sm font-bold font-mono tabular-nums shrink-0 ${
                          fixedHardship > 0 ? 'text-purple-300' : 'text-slate-500'
                        }`}
                      >
                        {formatMoney(fixedHardship)}
                      </span>
                    </div>

                    <div className="px-3.5 py-2.5 flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-xs sm:text-sm font-semibold text-slate-100">
                          ค่ากะ (Shift Allowance)
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {!settings.shiftWorkEnabled
                            ? 'ไม่ได้เปิดใช้งานโหมดเข้ากะ'
                            : summary.shiftAllowanceDeduction > 0
                            ? `ฐาน ${formatMoney(summary.baseShiftAmount)} · หักวันลา -${formatMoney(summary.shiftAllowanceDeduction)}`
                            : 'ได้รับเต็มจำนวน 100%'}
                        </div>
                      </div>
                      <span
                        className={`text-sm font-bold font-mono tabular-nums shrink-0 ${
                          summary.adjustedShiftAmount > 0 ? 'text-purple-300' : 'text-slate-500'
                        }`}
                      >
                        {formatMoney(summary.adjustedShiftAmount)}
                      </span>
                    </div>

                    <div className="px-3.5 py-2.5 flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-xs sm:text-sm font-semibold text-slate-100">
                          เบี้ยขยัน (Diligence)
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {summary.diligenceDeduction > 0
                            ? `ฐาน ${formatMoney(summary.baseDiligenceAmount)} · หักวันลา -${formatMoney(summary.diligenceDeduction)}`
                            : 'ได้รับเต็มจำนวน 100%'}
                        </div>
                      </div>
                      <span
                        className={`text-sm font-bold font-mono tabular-nums shrink-0 ${
                          summary.adjustedDiligenceAmount > 0 ? 'text-purple-300' : 'text-slate-500'
                        }`}
                      >
                        {formatMoney(summary.adjustedDiligenceAmount)}
                      </span>
                    </div>

                    {dailyCustomAllowances > 0 && (
                      <div className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-xs sm:text-sm font-semibold text-slate-100">
                            เบี้ยเลี้ยง / สวัสดิการรายวันอื่นๆ
                          </div>
                          <div className="text-[11px] text-slate-400">รวมจากบันทึกรายวัน</div>
                        </div>
                        <span className="text-sm font-bold font-mono tabular-nums text-purple-300 shrink-0">
                          {formatMoney(dailyCustomAllowances)}
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="rounded-xl bg-purple-950/45 border border-purple-500/45 p-3.5 flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-purple-100">
                      รวมสวัสดิการทั้งหมด
                    </span>
                    <span className="text-base sm:text-lg font-extrabold font-mono tabular-nums text-purple-300">
                      {formatMoney(summary.totalWelfareAmount)}
                    </span>
                  </div>
                </>
              )}
            </div>

            {/* Modal Footer */}
            <div className="px-4 py-3 border-t border-slate-800/90 bg-slate-900/50 flex justify-end">
              <button
                type="button"
                onClick={() => setActiveModal(null)}
                className="w-full sm:w-auto px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 text-sm font-semibold border border-slate-700 transition-colors cursor-pointer"
              >
                ปิดหน้าต่าง
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
