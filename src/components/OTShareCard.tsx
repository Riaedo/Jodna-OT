import React from 'react';
import { PayrollSettings, PayrollSummary } from '../types/overtime';
import { PieChart, Clock } from 'lucide-react';
import { MainLeaveSummary } from './MainLeaveSummary';
import { useMoneyVisibility } from '../context/MoneyVisibilityContext';

interface OTShareCardProps {
  summary: PayrollSummary;
  settings?: PayrollSettings;
  cycleYear?: number;
  onGoToLeaveView?: () => void;
  children?: React.ReactNode;
}

export const OTShareCard: React.FC<OTShareCardProps> = ({ 
  summary,
  settings,
  cycleYear,
  onGoToLeaveView,
  children,
}) => {
  const { formatMoney } = useMoneyVisibility();
  const totalHours = summary.totalOtHours || 1;
  const p1_5 = summary.totalOtHours > 0 ? (summary.totalOt1_5_hours / totalHours) * 100 : 0;
  const p1_0 = summary.totalOtHours > 0 ? (summary.totalOt1_0_hours / totalHours) * 100 : 0;
  const p3_0 = summary.totalOtHours > 0 ? (summary.totalOt3_0_hours / totalHours) * 100 : 0;

  // Donut SVG circumference calculation
  const radius = 50;
  const circumference = 2 * Math.PI * radius;
  
  const stroke1_5 = (p1_5 / 100) * circumference;
  const stroke1_0 = (p1_0 / 100) * circumference;
  const stroke3_0 = (p3_0 / 100) * circumference;

  const offset1_5 = 0;
  const offset1_0 = -stroke1_5;
  const offset3_0 = -(stroke1_5 + stroke1_0);

  return (
    <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-800 overflow-hidden transition-colors">
      
      {/* Upper Section: Donut Chart on Left, OT Rate Cards on Right */}
      <div className="p-3.5 sm:p-5 flex flex-col lg:flex-row items-center justify-between gap-4 sm:gap-6 border-b border-slate-100 dark:border-slate-800/80">
        
        {/* Left Side: Donut / Pie Chart */}
        <div className="flex items-center gap-3.5 sm:gap-6 shrink-0 w-full sm:w-auto justify-center sm:justify-start">
          <div className="relative w-24 h-24 sm:w-36 sm:h-36 flex items-center justify-center shrink-0">
            <svg className="w-24 h-24 sm:w-36 sm:h-36 transform -rotate-90" viewBox="0 0 130 130">
              <circle
                cx="65"
                cy="65"
                r={radius}
                stroke="#e2e8f0"
                className="dark:stroke-slate-800"
                strokeWidth="14"
                fill="transparent"
              />
              
              {stroke1_5 > 0 && (
                <circle
                  cx="65"
                  cy="65"
                  r={radius}
                  stroke="#10b981"
                  strokeWidth="14"
                  strokeDasharray={`${stroke1_5} ${circumference}`}
                  strokeDashoffset={offset1_5}
                  fill="transparent"
                  className="transition-all duration-500"
                />
              )}

              {stroke1_0 > 0 && (
                <circle
                  cx="65"
                  cy="65"
                  r={radius}
                  stroke="#3b82f6"
                  strokeWidth="14"
                  strokeDasharray={`${stroke1_0} ${circumference}`}
                  strokeDashoffset={offset1_0}
                  fill="transparent"
                  className="transition-all duration-500"
                />
              )}

              {stroke3_0 > 0 && (
                <circle
                  cx="65"
                  cy="65"
                  r={radius}
                  stroke="#a855f7"
                  strokeWidth="14"
                  strokeDasharray={`${stroke3_0} ${circumference}`}
                  strokeDashoffset={offset3_0}
                  fill="transparent"
                  className="transition-all duration-500"
                />
              )}
            </svg>

            {/* Center Summary */}
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
              <span className="text-[9px] sm:text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                OT รวม
              </span>
              <span className="text-lg sm:text-2xl font-black text-slate-800 dark:text-white leading-tight tabular-nums">
                {summary.totalOtHours}
              </span>
              <span className="text-[9px] sm:text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
                ชั่วโมง
              </span>
            </div>
          </div>

          <div className="min-w-0 flex-1 sm:flex-initial">
            <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
              <span className="p-1 sm:p-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 shrink-0">
                <PieChart className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              </span>
              <h4 className="text-[13px] sm:text-base font-bold text-slate-800 dark:text-white whitespace-nowrap truncate">
                สัดส่วนโอที (OT Share)
              </h4>
            </div>
            <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 mt-1 whitespace-nowrap truncate">
              สรุปชั่วโมงและรายได้ OT แยกตามเรท
            </p>
            <div className="mt-2 inline-flex items-center gap-1 sm:gap-1.5 text-[10.5px] sm:text-[11px] font-semibold text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 px-2 sm:px-2.5 py-1 rounded-lg whitespace-nowrap max-w-full">
              <Clock className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-indigo-500 shrink-0" />
              <span className="whitespace-nowrap tabular-nums">
                เรทฐาน OT: {formatMoney(summary.hourlyRate)}/ชม.
              </span>
            </div>
          </div>
        </div>

        {/* Right Side: Detailed Breakdown List per Rate (Always 3 Columns × 1 Row) */}
        <div className="grid grid-cols-3 gap-2 sm:gap-3 w-full lg:flex-1">
          {(
            [
              {
                key: '1.5',
                shortLabel: 'OT 1.5x',
                fullLabel: 'OT 1.5 เท่า',
                hours: summary.totalOt1_5_hours,
                percent: p1_5,
                amount: summary.ot1_5_amount,
                cardClass:
                  'bg-emerald-50/50 dark:bg-emerald-950/20 border-emerald-200/60 dark:border-emerald-800/50',
                dotClass: 'bg-emerald-500',
                pctClass: 'text-emerald-600 dark:text-emerald-400',
                moneyClass: 'text-emerald-700 dark:text-emerald-300',
              },
              {
                key: '1.0',
                shortLabel: 'OT 1.0x',
                fullLabel: 'OT 1.0 เท่า',
                hours: summary.totalOt1_0_hours,
                percent: p1_0,
                amount: summary.ot1_0_amount,
                cardClass:
                  'bg-blue-50/50 dark:bg-blue-950/20 border-blue-200/60 dark:border-blue-800/50',
                dotClass: 'bg-blue-500',
                pctClass: 'text-blue-600 dark:text-blue-400',
                moneyClass: 'text-blue-700 dark:text-blue-300',
              },
              {
                key: '3.0',
                shortLabel: 'OT 3.0x',
                fullLabel: 'OT 3.0 เท่า',
                hours: summary.totalOt3_0_hours,
                percent: p3_0,
                amount: summary.ot3_0_amount,
                cardClass:
                  'bg-purple-50/50 dark:bg-purple-950/20 border-purple-200/60 dark:border-purple-800/50',
                dotClass: 'bg-purple-500',
                pctClass: 'text-purple-600 dark:text-purple-400',
                moneyClass: 'text-purple-700 dark:text-purple-300',
              },
            ] as const
          ).map((rate) => {
            const roundedPct = Math.round(rate.percent * 10) / 10;
            const pctText = Number.isInteger(roundedPct)
              ? `${roundedPct}%`
              : `${roundedPct.toFixed(1)}%`;
            const formattedMoney = formatMoney(rate.amount);

            return (
              <div
                key={rate.key}
                className={`min-w-0 flex flex-col justify-between p-2 sm:p-3.5 rounded-xl border ${rate.cardClass}`}
              >
                <div className="flex items-center gap-1 sm:gap-2 min-w-0">
                  <span
                    aria-hidden="true"
                    className={`w-2 h-2 sm:w-2.5 sm:h-2.5 rounded-full shrink-0 ${rate.dotClass}`}
                  />
                  <span className="font-bold text-slate-700 dark:text-slate-300 text-[11px] sm:text-xs whitespace-nowrap truncate">
                    <span className="sm:hidden">{rate.shortLabel}</span>
                    <span className="hidden sm:inline">{rate.fullLabel}</span>
                  </span>
                </div>

                <div className="mt-1.5 sm:mt-2 min-w-0">
                  <div className="flex flex-wrap items-baseline gap-x-1 gap-y-0.5 leading-tight">
                    <span className="font-extrabold text-slate-900 dark:text-white text-sm sm:text-base tabular-nums">
                      {rate.hours}
                    </span>
                    <span className="text-[10px] sm:text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      ชม.
                    </span>
                    <span
                      className={`text-[10px] sm:text-xs font-semibold tabular-nums whitespace-nowrap ${rate.pctClass}`}
                    >
                      ({pctText})
                    </span>
                  </div>
                  <span
                    title={formattedMoney}
                    className={`text-[11px] sm:text-xs font-bold block mt-1 tabular-nums font-mono truncate ${rate.moneyClass}`}
                  >
                    {formattedMoney}
                  </span>
                </div>
              </div>
            );
          })}
        </div>

      </div>

      {/* 2. Middle Section: Compact Horizontal Leave Summary Bar (กรอบหมายเลข 2 - ใต้ส่วน OT Share และเหนือแถวสรุปชั่วโมง OT ด้านล่าง) */}
      {children ? (
        children
      ) : settings ? (
        <MainLeaveSummary
          summary={summary}
          settings={settings}
          cycleYear={cycleYear}
          onGoToLeaveView={onGoToLeaveView}
          embedded={true}
        />
      ) : null}

    </div>
  );
};
