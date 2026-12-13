import React, { useMemo, useState } from 'react';
import { DailyRecord, PayrollSettings, PayrollSummary } from '../types/overtime';
import {
  FileSpreadsheet,
  Calendar,
  Columns,
  Clock,
} from 'lucide-react';
import { useMoneyVisibility } from '../context/MoneyVisibilityContext';
import { getEffectiveShiftPeriod, round2 } from '../utils/calculator';

interface TimesheetTableProps {
  records: DailyRecord[];
  summary: PayrollSummary;
  settings: PayrollSettings;
  onGoToCalendar?: () => void;
  latestDate?: string;
}

type TimesheetViewMode = 'ot' | 'worktime';

const formatHHmm = (time?: string): string => {
  if (!time || !time.trim()) return '-';
  return time.trim().slice(0, 5);
};

export const TimesheetTable: React.FC<TimesheetTableProps> = ({
  records,
  summary,
  settings,
  onGoToCalendar,
  latestDate,
}) => {
  const { formatMoney } = useMoneyVisibility();
  const [viewMode, setViewMode] = useState<TimesheetViewMode>('ot');
  const hasWorkStartDate = Boolean(settings.workStartDate && settings.workStartDate.trim() !== '');

  // 3. วันที่ต่างๆ ให้เริ่มแสดงจากวันที่เริ่มทำงาน และแสดงจนถึงวันที่ล่าสุดเท่านั้น
  const displayRecords = useMemo(() => {
    if (!hasWorkStartDate && records.length === 0) return [];
    return records.filter((r) => {
      if (hasWorkStartDate && r.date < settings.workStartDate!) return false;
      if (latestDate && r.date > latestDate) return false;
      return true;
    });
  }, [records, settings.workStartDate, latestDate, hasWorkStartDate]);

  const hasShiftRotation = settings.shiftWorkEnabled && settings.shiftGroup !== 'NONE';

  const getDisplayShiftPeriod = (record: DailyRecord) => getEffectiveShiftPeriod(record, settings);

  const getShiftBadge = (record: DailyRecord) => {
    if (record.isBeforeWorkStart) {
      return {
        label: 'ก่อนเริ่มงาน',
        desc: 'ก่อนวันเริ่มทำงาน',
        bg: 'bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-500 border-slate-200 dark:border-slate-700 font-medium',
      };
    }
    if (record.holidayName && record.shiftType === 'H') {
      return {
        label: 'H*',
        desc: record.holidayName,
        bg: 'bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-700 font-bold',
      };
    }
    switch (record.shiftType) {
      case 'H':
        return {
          label: 'H',
          desc: 'หยุด',
          bg: 'bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-700',
        };
      case 'E':
        return {
          label: 'E',
          desc: 'ป่วย',
          bg: 'bg-rose-100 dark:bg-rose-950/70 text-rose-800 dark:text-rose-300 border-rose-300 dark:border-rose-700 font-bold',
        };
      case 'D':
        return {
          label: 'D',
          desc: 'กิจ',
          bg: 'bg-orange-100 dark:bg-orange-950/70 text-orange-800 dark:text-orange-300 border-orange-300 dark:border-orange-700 font-bold',
        };
      case 'J':
        return {
          label: 'J',
          desc: 'พักร้อน',
          bg: 'bg-teal-100 dark:bg-teal-950/70 text-teal-800 dark:text-teal-300 border-teal-300 dark:border-teal-700 font-bold',
        };
      default:
        return {
          label: 'ปกติ',
          desc: 'ปกติ',
          bg: 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700',
        };
    }
  };

  // If no work start date is specified and there are no saved records, return empty notice
  if (!hasWorkStartDate && records.length === 0) {
    return (
      <div className="bg-white dark:bg-slate-900 rounded-3xl p-8 sm:p-12 text-center border border-slate-200 dark:border-slate-800 shadow-sm max-w-lg mx-auto space-y-4 my-8">
        <div className="w-14 h-14 rounded-2xl bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 flex items-center justify-center mx-auto shadow-inner">
          <Calendar className="w-7 h-7" />
        </div>
        <div>
          <h3 className="text-base sm:text-lg font-bold text-slate-800 dark:text-white">
            ยังไม่ได้ระบุวันเริ่มทำงาน
          </h3>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1.5 leading-relaxed">
            ในส่วนวันที่และตารางรอบเดือนจะคืนค่าเป็นว่างไว้ กรุณาระบุวันเริ่มทำงานในเมนู &quot;ตั้งค่า&quot; เพื่อเริ่มคำนวณและแสดงผล
          </p>
        </div>
      </div>
    );
  }

  // Split records into 2 equal halves for the single-page view on PC
  const halfIndex = Math.ceil(displayRecords.length / 2);
  const leftHalf = displayRecords.slice(0, halfIndex);
  const rightHalf = displayRecords.slice(halfIndex);

  // Helper row renderer for desktop OT view
  const renderSinglePageOtRow = (r: DailyRecord) => {
    const isWeekend = r.dayOfWeek === 'Sun' || r.dayOfWeek === 'Sat';
    const badge = getShiftBadge(r);
    const ot1_0 = Number(r.ot1_0) || 0;
    const ot1_5 = Number(r.ot1_5) || 0;
    const ot3_0 = Number(r.ot3_0) || 0;
    const totalDayHours = round2(ot1_0 + ot1_5 + ot3_0);
    const dayEarnings =
      ot1_0 * summary.ot1_0_rate +
      ot1_5 * summary.ot1_5_rate +
      ot3_0 * summary.ot3_0_rate;

    const thaiDays = ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'];
    const dayIdx = new Date(r.date + 'T00:00:00').getDay();
    const dowThai = thaiDays[dayIdx];

    return (
      <tr
        key={r.id}
        className="hover:bg-indigo-50/40 dark:hover:bg-indigo-950/30 transition-colors border-b border-slate-100 dark:border-slate-800/80 text-[11px]"
      >
        <td className="py-1 px-1.5 font-bold text-slate-800 dark:text-slate-200 whitespace-nowrap">
          <span
            className={`inline-block min-w-[20px] ${
              isWeekend ? 'text-amber-600 dark:text-amber-400' : ''
            }`}
          >
            {r.dayNumber}
          </span>
          <span
            className={`text-[10px] font-semibold ml-1 ${
              dayIdx === 0
                ? 'text-rose-500'
                : dayIdx === 6
                ? 'text-purple-500'
                : 'text-slate-400 dark:text-slate-500'
            }`}
          >
            ({dowThai})
          </span>
        </td>

        <td className="py-1 px-1 text-center whitespace-nowrap">
          {(hasShiftRotation || Boolean(r.shiftOverride)) && (
            <span
              className={`px-1 py-0.2 rounded text-[9px] font-bold mr-1 ${
                getDisplayShiftPeriod(r) === 'NIGHT'
                  ? 'bg-purple-900 text-purple-200'
                  : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
              }`}
            >
              {getDisplayShiftPeriod(r) === 'NIGHT' ? '🌙' : '🌞'}
            </span>
          )}
          <span className={`px-1.5 py-0.2 rounded text-[9px] font-semibold border ${badge.bg}`}>
            {badge.label}
          </span>
        </td>

        <td
          className={`py-1 px-1 text-center font-bold ${
            ot1_0 > 0
              ? 'text-blue-600 dark:text-blue-400 bg-blue-50/50 dark:bg-blue-950/40 rounded'
              : 'text-slate-300 dark:text-slate-700'
          }`}
        >
          {ot1_0 > 0 ? ot1_0 : '-'}
        </td>
        <td
          className={`py-1 px-1 text-center font-bold ${
            ot1_5 > 0
              ? 'text-emerald-600 dark:text-emerald-400 bg-emerald-50/50 dark:bg-emerald-950/40 rounded'
              : 'text-slate-300 dark:text-slate-700'
          }`}
        >
          {ot1_5 > 0 ? ot1_5 : '-'}
        </td>
        <td
          className={`py-1 px-1 text-center font-bold ${
            ot3_0 > 0
              ? 'text-purple-600 dark:text-purple-400 bg-purple-50/50 dark:bg-purple-950/40 rounded'
              : 'text-slate-300 dark:text-slate-700'
          }`}
        >
          {ot3_0 > 0 ? ot3_0 : '-'}
        </td>

        <td className="py-1 px-1 text-center font-black text-slate-800 dark:text-slate-100">
          {totalDayHours > 0 ? `${totalDayHours}` : '-'}
        </td>

        <td className="py-1 px-1.5 text-right font-bold text-slate-900 dark:text-white whitespace-nowrap tabular-nums font-mono">
          {dayEarnings > 0 ? formatMoney(dayEarnings) : '-'}
        </td>
      </tr>
    );
  };

  // Helper row renderer for desktop Work Time view (5 columns)
  const renderSinglePageWorkTimeRow = (r: DailyRecord) => {
    const isWeekend = r.dayOfWeek === 'Sun' || r.dayOfWeek === 'Sat';
    const badge = getShiftBadge(r);
    const ot1_0 = Number(r.ot1_0) || 0;
    const ot1_5 = Number(r.ot1_5) || 0;
    const ot2_0 = Number(r.ot2_0) || 0;
    const ot3_0 = Number(r.ot3_0) || 0;
    const totalDayHours = round2(ot1_0 + ot1_5 + ot2_0 + ot3_0);
    const clockInDisplay = formatHHmm(r.clockInTime);
    const clockOutDisplay = formatHHmm(r.clockOutTime);

    const thaiDays = ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'];
    const dayIdx = new Date(r.date + 'T00:00:00').getDay();
    const dowThai = thaiDays[dayIdx];

    return (
      <tr
        key={`wt-${r.id}`}
        className="hover:bg-violet-50/40 dark:hover:bg-violet-950/30 transition-colors border-b border-slate-100 dark:border-slate-800/80 text-[11px]"
      >
        <td className="py-1 px-1.5 font-bold text-slate-800 dark:text-slate-200 whitespace-nowrap">
          <span
            className={`inline-block min-w-[20px] ${
              isWeekend ? 'text-amber-600 dark:text-amber-400' : ''
            }`}
          >
            {r.dayNumber}
          </span>
          <span
            className={`text-[10px] font-semibold ml-1 ${
              dayIdx === 0
                ? 'text-rose-500'
                : dayIdx === 6
                ? 'text-purple-500'
                : 'text-slate-400 dark:text-slate-500'
            }`}
          >
            ({dowThai})
          </span>
        </td>

        <td className="py-1 px-1 text-center whitespace-nowrap">
          {(hasShiftRotation || Boolean(r.shiftOverride)) && (
            <span
              className={`px-1 py-0.2 rounded text-[9px] font-bold mr-1 ${
                getDisplayShiftPeriod(r) === 'NIGHT'
                  ? 'bg-purple-900 text-purple-200'
                  : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
              }`}
            >
              {getDisplayShiftPeriod(r) === 'NIGHT' ? '🌙' : '☀️'}
            </span>
          )}
          <span className={`px-1.5 py-0.2 rounded text-[9px] font-semibold border ${badge.bg}`}>
            {badge.label}
          </span>
        </td>

        <td
          className={`py-1 px-1 text-center font-mono tabular-nums font-bold ${
            clockInDisplay !== '-'
              ? 'text-emerald-600 dark:text-emerald-300'
              : 'text-slate-300 dark:text-slate-700'
          }`}
        >
          {clockInDisplay}
        </td>

        <td
          className={`py-1 px-1 text-center font-mono tabular-nums font-bold ${
            clockOutDisplay !== '-'
              ? 'text-indigo-600 dark:text-indigo-300'
              : 'text-slate-300 dark:text-slate-700'
          }`}
        >
          {clockOutDisplay}
        </td>

        <td
          className={`py-1 px-1.5 text-right font-mono tabular-nums font-extrabold whitespace-nowrap ${
            totalDayHours > 0
              ? 'text-emerald-600 dark:text-emerald-400'
              : 'text-slate-300 dark:text-slate-700'
          }`}
        >
          {totalDayHours > 0 ? `${totalDayHours}h` : '-'}
        </td>
      </tr>
    );
  };

  return (
    <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-800 overflow-hidden transition-colors">
      {/* Table Header Controls */}
      <div className="px-3 py-2.5 sm:px-4 sm:py-3 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 sm:gap-2.5 bg-slate-50/50 dark:bg-slate-800/40">
        <div className="flex items-center gap-1.5 min-w-0">
          <FileSpreadsheet className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
          <h3 className="text-sm sm:text-base font-bold text-slate-800 dark:text-white truncate">
            ตารางบันทึกเวลาทำงานล่วงเวลา (Timesheet)
          </h3>
        </div>

        {/* Action Controls: 3 Compact Buttons (ปฏิทินกะ | OT | Work Time) */}
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 self-start sm:self-auto">
          {onGoToCalendar && (
            <button
              type="button"
              onClick={onGoToCalendar}
              className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900 text-indigo-600 dark:text-indigo-300 text-xs font-bold border border-indigo-200/70 dark:border-indigo-800/70 transition-colors whitespace-nowrap cursor-pointer"
            >
              <Calendar className="w-3.5 h-3.5 shrink-0" />
              <span>ปฏิทินกะ</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setViewMode('ot')}
            aria-pressed={viewMode === 'ot'}
            className={`flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl text-xs font-bold border transition-all whitespace-nowrap cursor-pointer ${
              viewMode === 'ot'
                ? 'bg-violet-600 hover:bg-violet-500 text-white border-violet-500 shadow-sm shadow-violet-500/35'
                : 'bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700/80 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
            }`}
          >
            <Columns className="w-3.5 h-3.5 shrink-0" />
            <span>OT</span>
          </button>

          <button
            type="button"
            onClick={() => setViewMode('worktime')}
            aria-pressed={viewMode === 'worktime'}
            className={`flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl text-xs font-bold border transition-all whitespace-nowrap cursor-pointer ${
              viewMode === 'worktime'
                ? 'bg-violet-600 hover:bg-violet-500 text-white border-violet-500 shadow-sm shadow-violet-500/35'
                : 'bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700/80 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
            }`}
          >
            <Clock className="w-3.5 h-3.5 shrink-0" />
            <span>Work Time</span>
          </button>
        </div>
      </div>

      {/* Table Body Content */}
      <div className="p-2 sm:p-3">
        {/* Desktop/Tablet: Split 2 columns side-by-side (15 days left + 15 days right) */}
        <div className="hidden md:grid md:grid-cols-2 gap-3">
          {/* Left Column Table */}
          <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden bg-white dark:bg-slate-900/70">
            <div className="bg-slate-800 dark:bg-slate-950 text-white px-2.5 py-1 text-[11px] font-bold flex items-center justify-between border-b border-slate-700">
              <span>
                ช่วงที่ 1 (วันที่ {leftHalf[0]?.dayNumber} - {leftHalf[leftHalf.length - 1]?.dayNumber})
              </span>
              <span className="text-slate-400 font-normal">{leftHalf.length} วัน</span>
            </div>
            <table className="w-full text-left">
              <thead className="bg-slate-100 dark:bg-slate-800/80 text-slate-700 dark:text-slate-300 text-[10px] font-bold border-b border-slate-200 dark:border-slate-700">
                {viewMode === 'worktime' ? (
                  <tr>
                    <th className="py-1 px-1.5">วันที่ / วัน</th>
                    <th className="py-1 px-1 text-center">กะ/สถานะ</th>
                    <th className="py-1 px-1 text-center">เข้างาน</th>
                    <th className="py-1 px-1 text-center">ออกงาน</th>
                    <th className="py-1 px-1.5 text-right">OT</th>
                  </tr>
                ) : (
                  <tr>
                    <th className="py-1 px-1.5">วันที่ / วัน</th>
                    <th className="py-1 px-1 text-center">กะ/สถานะ</th>
                    <th className="py-1 px-1 text-center">1.0x</th>
                    <th className="py-1 px-1 text-center">1.5x</th>
                    <th className="py-1 px-1 text-center">3.0x</th>
                    <th className="py-1 px-1 text-center">รวม ชม.</th>
                    <th className="py-1 px-1.5 text-right">ค่า OT</th>
                  </tr>
                )}
              </thead>
              <tbody>
                {viewMode === 'worktime'
                  ? leftHalf.map(renderSinglePageWorkTimeRow)
                  : leftHalf.map(renderSinglePageOtRow)}
              </tbody>
            </table>
          </div>

          {/* Right Column Table */}
          <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden bg-white dark:bg-slate-900/70">
            <div className="bg-slate-800 dark:bg-slate-950 text-white px-2.5 py-1 text-[11px] font-bold flex items-center justify-between border-b border-slate-700">
              <span>
                ช่วงที่ 2 (วันที่ {rightHalf[0]?.dayNumber} - {rightHalf[rightHalf.length - 1]?.dayNumber})
              </span>
              <span className="text-slate-400 font-normal">{rightHalf.length} วัน</span>
            </div>
            <table className="w-full text-left">
              <thead className="bg-slate-100 dark:bg-slate-800/80 text-slate-700 dark:text-slate-300 text-[10px] font-bold border-b border-slate-200 dark:border-slate-700">
                {viewMode === 'worktime' ? (
                  <tr>
                    <th className="py-1 px-1.5">วันที่ / วัน</th>
                    <th className="py-1 px-1 text-center">กะ/สถานะ</th>
                    <th className="py-1 px-1 text-center">เข้างาน</th>
                    <th className="py-1 px-1 text-center">ออกงาน</th>
                    <th className="py-1 px-1.5 text-right">OT</th>
                  </tr>
                ) : (
                  <tr>
                    <th className="py-1 px-1.5">วันที่ / วัน</th>
                    <th className="py-1 px-1 text-center">กะ/สถานะ</th>
                    <th className="py-1 px-1 text-center">1.0x</th>
                    <th className="py-1 px-1 text-center">1.5x</th>
                    <th className="py-1 px-1 text-center">3.0x</th>
                    <th className="py-1 px-1 text-center">รวม ชม.</th>
                    <th className="py-1 px-1.5 text-right">ค่า OT</th>
                  </tr>
                )}
              </thead>
              <tbody>
                {viewMode === 'worktime'
                  ? rightHalf.map(renderSinglePageWorkTimeRow)
                  : rightHalf.map(renderSinglePageOtRow)}
              </tbody>
            </table>
          </div>
        </div>

        {/* Mobile Layout (Fits cleanly within 100% width, zero horizontal overflow) */}
        <div className="md:hidden border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          {viewMode === 'worktime' ? (
            <table className="w-full text-left table-fixed">
              <thead className="bg-slate-800 text-white text-[10px] font-bold">
                <tr>
                  <th className="py-1.5 px-1.5 w-[22%]">วันที่ / วัน</th>
                  <th className="py-1.5 px-1 text-center w-[22%]">กะ/สถานะ</th>
                  <th className="py-1.5 px-1 text-center w-[20%]">เข้างาน</th>
                  <th className="py-1.5 px-1 text-center w-[20%]">ออกงาน</th>
                  <th className="py-1.5 px-1.5 text-right w-[16%]">OT</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-[11px]">
                {displayRecords.map((r: DailyRecord) => {
                  const dayIdx = new Date(r.date + 'T00:00:00').getDay();
                  const thaiDays = ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'];
                  const dowThai = thaiDays[dayIdx];
                  const badge = getShiftBadge(r);
                  const ot1_0 = Number(r.ot1_0) || 0;
                  const ot1_5 = Number(r.ot1_5) || 0;
                  const ot2_0 = Number(r.ot2_0) || 0;
                  const ot3_0 = Number(r.ot3_0) || 0;
                  const totalDayHours = round2(ot1_0 + ot1_5 + ot2_0 + ot3_0);
                  const clockInDisplay = formatHHmm(r.clockInTime);
                  const clockOutDisplay = formatHHmm(r.clockOutTime);

                  return (
                    <tr
                      key={`mob-wt-${r.id}`}
                      className="hover:bg-slate-50 dark:hover:bg-slate-800/40"
                    >
                      <td className="py-1.5 px-1.5 font-bold text-slate-800 dark:text-slate-200 whitespace-nowrap truncate">
                        <span>{r.dayNumber}</span>
                        <span
                          className={`text-[10px] ml-0.5 font-semibold ${
                            dayIdx === 0
                              ? 'text-rose-600 dark:text-rose-400 font-bold'
                              : dayIdx === 6
                              ? 'text-purple-600 dark:text-purple-400 font-bold'
                              : 'text-slate-400'
                          }`}
                        >
                          ({dowThai})
                        </span>
                      </td>

                      <td className="py-1.5 px-0.5 text-center whitespace-nowrap overflow-hidden">
                        <div className="inline-flex items-center justify-center gap-0.5 max-w-full">
                          {(hasShiftRotation || Boolean(r.shiftOverride)) && (
                            <span className="text-[10px] leading-none shrink-0">
                              {getDisplayShiftPeriod(r) === 'NIGHT' ? '🌙' : '☀️'}
                            </span>
                          )}
                          <span
                            className={`px-1 py-0.2 rounded text-[9px] font-bold border truncate ${badge.bg}`}
                          >
                            {badge.label}
                          </span>
                        </div>
                      </td>

                      <td
                        className={`py-1.5 px-1 text-center font-mono tabular-nums font-bold truncate ${
                          clockInDisplay !== '-'
                            ? 'text-emerald-600 dark:text-emerald-300'
                            : 'text-slate-300 dark:text-slate-700'
                        }`}
                      >
                        {clockInDisplay}
                      </td>

                      <td
                        className={`py-1.5 px-1 text-center font-mono tabular-nums font-bold truncate ${
                          clockOutDisplay !== '-'
                            ? 'text-indigo-600 dark:text-indigo-300'
                            : 'text-slate-300 dark:text-slate-700'
                        }`}
                      >
                        {clockOutDisplay}
                      </td>

                      <td
                        className={`py-1.5 px-1.5 text-right font-mono tabular-nums font-extrabold whitespace-nowrap truncate ${
                          totalDayHours > 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-slate-300 dark:text-slate-700'
                        }`}
                      >
                        {totalDayHours > 0 ? `${totalDayHours}h` : '-'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : (
            <table className="w-full text-left table-fixed">
              <thead className="bg-slate-800 text-white text-[10px] font-bold">
                <tr>
                  <th className="py-1.5 px-2 w-[24%]">วันที่ / วัน</th>
                  <th className="py-1.5 px-1 text-center w-[20%]">กะ/สถานะ</th>
                  <th className="py-1.5 px-1 text-center w-[16%]">1.5x</th>
                  <th className="py-1.5 px-1 text-center w-[18%]">รวม ชม.</th>
                  <th className="py-1.5 px-1.5 text-right w-[22%]">ค่า OT</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-[11px]">
                {displayRecords.map((r: DailyRecord) => {
                  const dayIdx = new Date(r.date + 'T00:00:00').getDay();
                  const thaiDays = ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'];
                  const dowThai = thaiDays[dayIdx];
                  const badge = getShiftBadge(r);
                  const ot1_0 = Number(r.ot1_0) || 0;
                  const ot1_5 = Number(r.ot1_5) || 0;
                  const ot3_0 = Number(r.ot3_0) || 0;
                  const totalDayHours = round2(ot1_0 + ot1_5 + ot3_0);
                  const dayEarnings =
                    ot1_0 * summary.ot1_0_rate +
                    ot1_5 * summary.ot1_5_rate +
                    ot3_0 * summary.ot3_0_rate;

                  return (
                    <tr
                      key={`mob-${r.id}`}
                      className="hover:bg-slate-50 dark:hover:bg-slate-800/40"
                    >
                      <td className="py-1.5 px-2 font-bold text-slate-800 dark:text-slate-200">
                        <span>{r.dayNumber}</span>
                        <span
                          className={`text-[10px] ml-1 font-semibold ${
                            dayIdx === 0
                              ? 'text-rose-600 dark:text-rose-400 font-bold'
                              : dayIdx === 6
                              ? 'text-purple-600 dark:text-purple-400 font-bold'
                              : 'text-slate-400'
                          }`}
                        >
                          ({dowThai})
                        </span>
                      </td>

                      <td className="py-1.5 px-1 text-center">
                        <span className={`px-1 py-0.2 rounded text-[9px] font-bold ${badge.bg}`}>
                          {badge.label}
                        </span>
                        {(hasShiftRotation || Boolean(r.shiftOverride)) && (
                          <span className="text-[9px] ml-0.5">
                            {getDisplayShiftPeriod(r) === 'NIGHT' ? '🌙' : '🌞'}
                          </span>
                        )}
                      </td>

                      <td
                        className={`py-1.5 px-1 text-center font-bold ${
                          ot1_5 > 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-slate-300 dark:text-slate-700'
                        }`}
                      >
                        {ot1_5 > 0 ? `${ot1_5}` : '-'}
                      </td>

                      <td className="py-1.5 px-1 text-center font-black text-slate-800 dark:text-slate-100">
                        {totalDayHours > 0 ? `${totalDayHours}h` : '-'}
                      </td>

                      <td className="py-1.5 px-1.5 text-right font-bold text-slate-900 dark:text-white truncate tabular-nums font-mono">
                        {dayEarnings > 0 ? formatMoney(dayEarnings) : '-'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {/* Bottom Consolidated Total Strip */}
        <div className="mt-2.5 p-2 rounded-xl bg-slate-900 dark:bg-slate-950 text-white flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-3">
            <span className="text-slate-400">รอบ 30 วัน</span>
            <span>
              OT รวม: <strong className="text-emerald-400 text-sm">{summary.totalOtHours} ชม.</strong>
            </span>
          </div>
          <div className="flex items-center gap-3">
            <span>
              ยอดเงิน OT รวม:{' '}
              <strong className="text-emerald-300 text-sm tabular-nums font-mono">
                {formatMoney(summary.totalOtAmount)}
              </strong>
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
