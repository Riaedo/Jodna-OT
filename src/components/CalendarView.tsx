import React, { useEffect, useMemo, useRef, useState } from 'react';
import { DailyRecord, PayrollSettings, PayrollSummary } from '../types/overtime';
import { formatCurrency, getEffectiveShiftPeriod, round2 } from '../utils/calculator';
import {
  Calendar as CalendarIcon,
  Camera,
  Check,
  Clock,
  Loader2,
  LogIn,
  LogOut,
  Plus,
  ReceiptText,
} from 'lucide-react';
import { useMoneyVisibility, MONEY_MASK } from '../context/MoneyVisibilityContext';
import { compressEvidencePhoto } from '../utils/imageCompression';
import {
  calculateAutoOtFromClockTimes,
  detectWorkWeekType,
  formatCurrentTimeHHmm,
  formatThaiShortDate,
  getEffectiveClockInPhoto,
  getEffectiveClockOutPhoto,
  getLocalTodayDateString,
  hasAnyEvidencePhoto,
} from '../utils/timeTracking';

interface CalendarViewProps {
  records: DailyRecord[];
  summary: PayrollSummary;
  settings: PayrollSettings;
  cycleLabel?: string;
  todayRecord?: DailyRecord | null;
  onSelectDate: (record: DailyRecord) => void;
  onQuickSaveRecord?: (updatedRecord: DailyRecord, customToast?: string) => Promise<void> | void;
  onOpenPaySlip?: () => void;
  onNotify?: (message: string) => void;
  latestDate?: string;
}

export const CalendarView: React.FC<CalendarViewProps> = ({
  records,
  summary,
  settings,
  cycleLabel,
  todayRecord,
  onSelectDate,
  onQuickSaveRecord,
  onOpenPaySlip,
  onNotify,
  latestDate,
}) => {
  const { isMoneyHidden } = useMoneyVisibility();
  const hasWorkStartDate = Boolean(settings.workStartDate && settings.workStartDate.trim() !== '');
  const todayDateStr = useMemo(() => getLocalTodayDateString(), []);

  const clockInPhotoRef = useRef<HTMLInputElement | null>(null);
  const clockOutPhotoRef = useRef<HTMLInputElement | null>(null);
  const [uploadingSlot, setUploadingSlot] = useState<'in' | 'out' | null>(null);
  const [liveTimeHHmm, setLiveTimeHHmm] = useState<string>(() => formatCurrentTimeHHmm());

  useEffect(() => {
    const timer = setInterval(() => {
      setLiveTimeHHmm(formatCurrentTimeHHmm());
    }, 15000);
    return () => clearInterval(timer);
  }, []);

  const effectiveTodayRecord = useMemo(() => {
    if (todayRecord) return todayRecord;
    return records.find((r) => r.date === todayDateStr) || null;
  }, [todayRecord, records, todayDateStr]);

  const todayWorkWeekType = useMemo(
    () =>
      detectWorkWeekType({
        date: effectiveTodayRecord?.date || todayDateStr,
        shiftGroup: settings.shiftGroup,
        records,
      }),
    [effectiveTodayRecord?.date, todayDateStr, settings.shiftGroup, records]
  );

  const todayClockInPhoto = useMemo(
    () => getEffectiveClockInPhoto(effectiveTodayRecord),
    [effectiveTodayRecord]
  );
  const todayClockOutPhoto = useMemo(
    () => getEffectiveClockOutPhoto(effectiveTodayRecord),
    [effectiveTodayRecord]
  );

  const { leadingPadding, trailingPadding } = useMemo(() => {
    if ((!hasWorkStartDate && (!records || records.length === 0)) || !records || records.length === 0) {
      return { leadingPadding: 0, trailingPadding: 0 };
    }
    const startPad = new Date(records[0].date + 'T00:00:00').getDay();
    const trailingPad = (7 - ((startPad + records.length) % 7)) % 7;
    return { leadingPadding: startPad, trailingPadding: trailingPad };
  }, [records, hasWorkStartDate]);

  const handleClockIn = async () => {
    if (!effectiveTodayRecord || !onQuickSaveRecord) return;
    const nowTime = formatCurrentTimeHHmm();
    setLiveTimeHHmm(nowTime);
    const updated: DailyRecord = {
      ...effectiveTodayRecord,
      clockInTime: nowTime,
      isBeforeWorkStart: false,
    };
    await onQuickSaveRecord(updated, `บันทึกเข้างานวันนี้ ${nowTime} น. สำเร็จ`);
  };

  const handleClockOut = async () => {
    if (!effectiveTodayRecord || !onQuickSaveRecord) return;
    const nowTime = formatCurrentTimeHHmm();
    setLiveTimeHHmm(nowTime);
    const todayShiftPeriod = getEffectiveShiftPeriod(effectiveTodayRecord, settings);

    const autoOt = calculateAutoOtFromClockTimes({
      date: effectiveTodayRecord.date,
      clockInTime: effectiveTodayRecord.clockInTime,
      clockOutTime: nowTime,
      shiftPeriod: todayShiftPeriod,
      shiftOverride: effectiveTodayRecord.shiftOverride,
      shiftType: effectiveTodayRecord.shiftType || 'NORMAL',
      shiftGroup: settings.shiftGroup,
      records,
      summary,
    });

    const updated: DailyRecord = {
      ...effectiveTodayRecord,
      shiftPeriod: todayShiftPeriod,
      clockOutTime: nowTime,
      isBeforeWorkStart: false,
      ...(autoOt.totalHours > 0
        ? {
            ot1_0: autoOt.ot1_0,
            ot1_5: autoOt.ot1_5,
            ot3_0: autoOt.ot3_0,
          }
        : {}),
    };

    const otMsg =
      autoOt.totalHours > 0
        ? ` · OT อัตโนมัติ ${autoOt.totalHours} ชม. (${autoOt.primaryMultiplierLabel})`
        : '';
    await onQuickSaveRecord(updated, `บันทึกออกงานวันนี้ ${nowTime} น.${otMsg}`);
  };

  const handleAttachPhotoChange = async (
    slot: 'in' | 'out',
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !effectiveTodayRecord || !onQuickSaveRecord) return;

    setUploadingSlot(slot);
    try {
      const compressed = await compressEvidencePhoto(file);
      const updated: DailyRecord = {
        ...effectiveTodayRecord,
        ...(slot === 'in'
          ? { clockInPhotoUrl: compressed.dataUrl, evidencePhotoUrl: undefined }
          : { clockOutPhotoUrl: compressed.dataUrl }),
        isBeforeWorkStart: false,
      };
      await onQuickSaveRecord(
        updated,
        slot === 'in' ? 'แนบรูปหลักฐานเข้างานวันนี้สำเร็จ' : 'แนบรูปหลักฐานออกงานวันนี้สำเร็จ'
      );
    } catch (err: any) {
      if (onNotify) {
        onNotify(err?.message || 'ไม่สามารถแนบรูปภาพได้ กรุณาลองใหม่');
      }
    } finally {
      setUploadingSlot(null);
    }
  };

  // Concise 1-line summary for today's Auto Clock-In card
  const todaySummaryText = useMemo(() => {
    const dateLabel = formatThaiShortDate(effectiveTodayRecord?.date || todayDateStr);
    if (!effectiveTodayRecord) {
      return `วันนี้ ${dateLabel}: พร้อมลงเวลาทำงาน`;
    }

    const parts: string[] = [];
    if (effectiveTodayRecord.clockInTime) {
      parts.push(`เข้า ${effectiveTodayRecord.clockInTime}`);
    }
    if (effectiveTodayRecord.clockOutTime) {
      parts.push(`ออก ${effectiveTodayRecord.clockOutTime}`);
    }
    if (todayClockInPhoto && todayClockOutPhoto) {
      parts.push('รูปเข้า+ออก ✓');
    } else if (todayClockInPhoto) {
      parts.push('รูปเข้า ✓');
    } else if (todayClockOutPhoto) {
      parts.push('รูปออก ✓');
    }

    const otTotal = round2(
      (Number(effectiveTodayRecord.ot1_5) || 0) +
        (Number(effectiveTodayRecord.ot1_0) || 0) +
        (Number(effectiveTodayRecord.ot2_0) || 0) +
        (Number(effectiveTodayRecord.ot3_0) || 0)
    );

    if (parts.length === 0 && otTotal === 0) {
      return `วันนี้ ${dateLabel}: ยังไม่ได้ลงเวลา · แตะปุ่มด้านบนเพื่อบันทึก`;
    }

    const otSuffix = otTotal > 0 ? ` (${otTotal} ชม. OT)` : '';
    const joined = parts.length > 0 ? parts.join(' · ') : 'บันทึกแล้ว';
    return `วันนี้ ${dateLabel}: ${joined}${otSuffix}`;
  }, [effectiveTodayRecord, todayDateStr, todayClockInPhoto, todayClockOutPhoto]);

  if (!records || records.length === 0) {
    return (
      <div className="bg-slate-950 rounded-3xl p-8 sm:p-12 text-center border border-slate-800 shadow-lg max-w-lg mx-auto space-y-4 my-8">
        <div className="w-14 h-14 rounded-2xl bg-amber-500/15 text-amber-400 border border-amber-500/30 flex items-center justify-center mx-auto">
          <CalendarIcon className="w-7 h-7" />
        </div>
        <div>
          <h3 className="text-base sm:text-lg font-bold text-white">
            ยังไม่ได้ระบุวันเริ่มทำงาน
          </h3>
          <p className="text-xs sm:text-sm text-slate-400 mt-1.5 leading-relaxed">
            ในส่วนปฏิทินและบันทึกเวลาจะคืนค่าเป็นว่างไว้ กรุณาระบุวันเริ่มทำงานในเมนู &ldquo;ตั้งค่า&rdquo; เพื่อเริ่มคำนวณและแสดงผล
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-2 sm:space-y-2.5 min-w-0 max-w-full overflow-x-hidden">
      {/* 1. Compact 2-Row Shift Calendar Header Card (Dark Neon) */}
      <div className="bg-gradient-to-br from-slate-950 via-[#0f1428] to-slate-950 rounded-xl p-2.5 sm:p-3 border border-indigo-500/25 shadow-lg shadow-slate-950/30 text-white space-y-1.5 overflow-hidden">
        {/* Row 1: Cycle Range (left) + View Pay Slip CTA (right) */}
        <div className="flex items-center justify-between gap-2 min-w-0">
          <div className="flex items-center gap-1.5 min-w-0">
            <CalendarIcon className="w-4 h-4 text-cyan-400 shrink-0" />
            <h2 className="text-xs sm:text-sm font-bold text-white truncate">
              {cycleLabel ? `รอบ ${cycleLabel}` : 'ปฏิทินกะทำงาน'}
            </h2>
          </div>

          {onOpenPaySlip && (
            <button
              type="button"
              onClick={onOpenPaySlip}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800/90 hover:bg-slate-700 text-slate-100 border border-slate-700/90 text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ReceiptText className="w-3 h-3 text-indigo-300 shrink-0" />
              <span>ดูสลิปเงินเดือน</span>
            </button>
          )}
        </div>

        {/* Row 2: Shift Info (left) + Live Total OT Hours Badge (right) */}
        <div className="flex items-center justify-between gap-2 min-w-0">
          <div className="flex items-center gap-1.5 text-[11px] sm:text-xs text-slate-300 min-w-0 truncate">
            <span className="font-bold text-emerald-300 whitespace-nowrap shrink-0">
              {settings.shiftGroup === 'NONE' ? 'ไม่มีกะ' : `กะ ${settings.shiftGroup}`}
            </span>
            <span className="text-slate-600 shrink-0" aria-hidden="true">·</span>
            <span className="truncate text-slate-300">
              {settings.shiftGroup === 'NONE'
                ? 'หยุดเสาร์-อาทิตย์ทุกสัปดาห์'
                : settings.shiftWorkEnabled
                ? 'สลับ Day/Night'
                : 'เวลาปกติ'}
            </span>
          </div>

          <div
            title={`ยอดรวมชั่วโมงโอทีทั้งหมดในรอบบิลนี้ (${summary.totalOtHours} ชั่วโมง)`}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-500/15 border border-emerald-400/40 text-emerald-300 shrink-0 whitespace-nowrap"
          >
            <Clock className="w-3 h-3 text-emerald-400 shrink-0" />
            <span className="text-[11px] font-semibold text-emerald-300/90">OT รวม:</span>
            <span className="text-xs font-extrabold font-mono tabular-nums text-white">
              {summary.totalOtHours}
            </span>
            <span className="text-[10.5px] font-semibold text-emerald-300/90">ชม.</span>
          </div>
        </div>
      </div>

      {/* 2. Compact Auto Clock-In Card ("ลงเวลาทำงานอัตโนมัติ") — Balanced Split-Button Layout */}
      {effectiveTodayRecord && onQuickSaveRecord && (
        <div className="p-[1px] rounded-xl bg-gradient-to-r from-emerald-500/70 via-cyan-500/45 to-purple-500/70 shadow-lg shadow-slate-950/30 overflow-hidden">
          <div className="bg-slate-950/95 rounded-[11px] p-2.5 space-y-1.5 overflow-hidden">
            {/* Compact Single Header Row */}
            <div className="flex items-center justify-between gap-2 min-w-0">
              <div className="flex items-center gap-1 min-w-0">
                <span className="text-[11px] sm:text-xs font-bold text-slate-100 tracking-tight truncate">
                  ลงเวลาทำงานอัตโนมัติ
                </span>
                <span className="text-[10px] font-semibold text-cyan-300/90 whitespace-nowrap shrink-0">
                  · {todayWorkWeekType === '6-DAY' ? 'สัปดาห์ 6 วัน' : 'สัปดาห์ 5 วัน'}
                </span>
              </div>
              <span className="text-[11px] font-mono tabular-nums font-semibold text-emerald-300/90 whitespace-nowrap shrink-0">
                {liveTimeHHmm} น.
              </span>
            </div>

            {/* 2-Column Split-Button Row */}
            <div className="grid grid-cols-2 gap-2">
              {/* LEFT SPLIT BUTTON: บันทึกเข้างาน | รูปเข้า */}
              <div className="min-w-0">
                <div className="flex items-stretch rounded-lg border border-emerald-500/60 bg-emerald-950/35 overflow-hidden min-h-[46px]">
                  <button
                    type="button"
                    onClick={handleClockIn}
                    className="flex-1 min-w-0 px-1.5 sm:px-2.5 py-1.5 hover:bg-emerald-900/45 active:bg-emerald-900/60 transition-colors flex flex-col items-center justify-center gap-0.5 text-center cursor-pointer"
                  >
                    <div className="flex items-center justify-center gap-1 text-emerald-300 min-w-0">
                      <LogIn className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                      <span className="text-[11px] sm:text-xs font-bold whitespace-nowrap">
                        บันทึกเข้างาน
                      </span>
                    </div>
                    <span
                      className={`text-[10px] sm:text-[11px] font-mono tabular-nums font-bold leading-none truncate max-w-full ${
                        effectiveTodayRecord.clockInTime ? 'text-emerald-200' : 'text-emerald-400/70'
                      }`}
                    >
                      {effectiveTodayRecord.clockInTime
                        ? `${effectiveTodayRecord.clockInTime} น.`
                        : 'แตะลงเวลา'}
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={uploadingSlot !== null}
                    onClick={() => clockInPhotoRef.current?.click()}
                    aria-label="แนบรูปหลักฐานเข้างาน"
                    className={`w-[54px] sm:w-[70px] shrink-0 px-1 py-1 border-l border-emerald-500/40 transition-colors flex flex-col items-center justify-center gap-0.5 cursor-pointer disabled:opacity-60 ${
                      todayClockInPhoto
                        ? 'bg-emerald-900/45 hover:bg-emerald-900/65 text-emerald-200'
                        : 'bg-emerald-950/60 hover:bg-emerald-900/50 text-emerald-300/90'
                    }`}
                  >
                    {uploadingSlot === 'in' ? (
                      <Loader2 className="w-3.5 h-3.5 text-emerald-400 animate-spin shrink-0" />
                    ) : todayClockInPhoto ? (
                      <img
                        src={todayClockInPhoto}
                        alt="รูปเข้างาน"
                        referrerPolicy="no-referrer"
                        className="w-4 h-4 rounded-sm object-cover border border-emerald-400/70 shrink-0"
                      />
                    ) : (
                      <Camera className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    )}
                    <span className="text-[9.5px] sm:text-[10px] font-bold leading-none whitespace-nowrap inline-flex items-center gap-0.5">
                      {uploadingSlot === 'in' ? (
                        'รอสักครู่'
                      ) : todayClockInPhoto ? (
                        <>
                          รูปเข้า
                          <Check className="w-2.5 h-2.5 text-emerald-400 shrink-0" />
                        </>
                      ) : (
                        'รูปเข้า'
                      )}
                    </span>
                  </button>
                </div>

                <input
                  ref={clockInPhotoRef}
                  type="file"
                  accept="image/*"
                  onChange={(e) => handleAttachPhotoChange('in', e)}
                  className="hidden"
                  aria-label="แนบรูปหลักฐานเข้างานวันนี้"
                />
              </div>

              {/* RIGHT SPLIT BUTTON: บันทึกออกงาน | รูปออก */}
              <div className="min-w-0">
                <div className="flex items-stretch rounded-lg border border-indigo-500/60 bg-indigo-950/40 overflow-hidden min-h-[46px]">
                  <button
                    type="button"
                    onClick={handleClockOut}
                    className="flex-1 min-w-0 px-1.5 sm:px-2.5 py-1.5 hover:bg-indigo-900/50 active:bg-indigo-900/65 transition-colors flex flex-col items-center justify-center gap-0.5 text-center cursor-pointer"
                  >
                    <div className="flex items-center justify-center gap-1 text-indigo-300 min-w-0">
                      <LogOut className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                      <span className="text-[11px] sm:text-xs font-bold whitespace-nowrap">
                        บันทึกออกงาน
                      </span>
                    </div>
                    <span
                      className={`text-[10px] sm:text-[11px] font-mono tabular-nums font-bold leading-none truncate max-w-full ${
                        effectiveTodayRecord.clockOutTime ? 'text-indigo-200' : 'text-indigo-400/70'
                      }`}
                    >
                      {effectiveTodayRecord.clockOutTime
                        ? `${effectiveTodayRecord.clockOutTime} น.`
                        : 'แตะลงเวลา'}
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={uploadingSlot !== null}
                    onClick={() => clockOutPhotoRef.current?.click()}
                    aria-label="แนบรูปหลักฐานออกงาน"
                    className={`w-[54px] sm:w-[70px] shrink-0 px-1 py-1 border-l border-indigo-500/40 transition-colors flex flex-col items-center justify-center gap-0.5 cursor-pointer disabled:opacity-60 ${
                      todayClockOutPhoto
                        ? 'bg-indigo-900/45 hover:bg-indigo-900/65 text-indigo-200'
                        : 'bg-indigo-950/65 hover:bg-indigo-900/55 text-indigo-300/90'
                    }`}
                  >
                    {uploadingSlot === 'out' ? (
                      <Loader2 className="w-3.5 h-3.5 text-indigo-400 animate-spin shrink-0" />
                    ) : todayClockOutPhoto ? (
                      <img
                        src={todayClockOutPhoto}
                        alt="รูปออกงาน"
                        referrerPolicy="no-referrer"
                        className="w-4 h-4 rounded-sm object-cover border border-indigo-400/70 shrink-0"
                      />
                    ) : (
                      <Camera className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                    )}
                    <span className="text-[9.5px] sm:text-[10px] font-bold leading-none whitespace-nowrap inline-flex items-center gap-0.5">
                      {uploadingSlot === 'out' ? (
                        'รอสักครู่'
                      ) : todayClockOutPhoto ? (
                        <>
                          รูปออก
                          <Check className="w-2.5 h-2.5 text-indigo-400 shrink-0" />
                        </>
                      ) : (
                        'รูปออก'
                      )}
                    </span>
                  </button>
                </div>

                <input
                  ref={clockOutPhotoRef}
                  type="file"
                  accept="image/*"
                  onChange={(e) => handleAttachPhotoChange('out', e)}
                  className="hidden"
                  aria-label="แนบรูปหลักฐานออกงานวันนี้"
                />
              </div>
            </div>

            {/* Slim 1-line status bar underneath (tappable to open today's modal) */}
            <button
              type="button"
              onClick={() => onSelectDate(effectiveTodayRecord)}
              className="w-full min-w-0 overflow-hidden text-left px-2.5 py-1 rounded-md bg-slate-900/80 hover:bg-slate-800/80 border border-slate-800/90 transition-colors cursor-pointer"
            >
              <p className="text-[11px] text-slate-300 font-mono tabular-nums truncate leading-tight">
                {todaySummaryText}
              </p>
            </button>
          </div>
        </div>
      )}

      {/* 3. Main Full-Width Dark Neon Calendar Card (Ultra-Compact Legend + Rounded-md Grid Cells) */}
      <div className="bg-slate-950 rounded-xl shadow-lg shadow-slate-950/25 border border-slate-800 overflow-hidden">
        {/* Ultra-Compact Status Legend Strip */}
        <div className="p-1.5 sm:px-3 sm:py-2 border-b border-slate-800/90 bg-slate-900/60">
          <div className="flex flex-wrap items-center gap-1">
            <span className="inline-flex items-center gap-0.5 text-[10px] leading-tight px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30 font-semibold whitespace-nowrap">
              <span>🌞</span>
              <span>Day</span>
            </span>
            <span className="inline-flex items-center gap-0.5 text-[10px] leading-tight px-1.5 py-0.5 rounded bg-purple-500/15 text-purple-300 border border-purple-500/30 font-semibold whitespace-nowrap">
              <span>🌙</span>
              <span>Night</span>
            </span>
            <span className="inline-flex items-center text-[10px] leading-tight px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-semibold whitespace-nowrap">
              1.5x
            </span>
            <span className="inline-flex items-center text-[10px] leading-tight px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30 font-semibold whitespace-nowrap">
              1.0x
            </span>
            <span className="inline-flex items-center text-[10px] leading-tight px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-300 border border-rose-500/30 font-semibold whitespace-nowrap">
              ป่วย (E)
            </span>
            <span className="inline-flex items-center text-[10px] leading-tight px-1.5 py-0.5 rounded bg-orange-500/15 text-orange-300 border border-orange-500/30 font-semibold whitespace-nowrap">
              กิจ (D)
            </span>
            <span className="inline-flex items-center text-[10px] leading-tight px-1.5 py-0.5 rounded bg-teal-500/15 text-teal-300 border border-teal-500/30 font-semibold whitespace-nowrap">
              พักร้อน (J)
            </span>
            <span className="inline-flex items-center text-[10px] leading-tight px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-200 border border-amber-400/30 font-semibold whitespace-nowrap">
              หยุด (H)
            </span>
          </div>
        </div>

        {/* 7-Column Full-Width Calendar Grid */}
        <div className="p-1 sm:p-2.5">
          {/* Day of Week Header */}
          <div className="grid grid-cols-7 gap-[2px] sm:gap-1.5 mb-1 text-center text-[10px] sm:text-xs font-bold">
            <div className="text-rose-400 bg-rose-950/40 py-0.5 sm:py-1 rounded-md border border-rose-900/50">อา.</div>
            <div className="text-slate-300 bg-slate-900 py-0.5 sm:py-1 rounded-md border border-slate-800/80">จ.</div>
            <div className="text-slate-300 bg-slate-900 py-0.5 sm:py-1 rounded-md border border-slate-800/80">อ.</div>
            <div className="text-slate-300 bg-slate-900 py-0.5 sm:py-1 rounded-md border border-slate-800/80">พ.</div>
            <div className="text-slate-300 bg-slate-900 py-0.5 sm:py-1 rounded-md border border-slate-800/80">พฤ.</div>
            <div className="text-slate-300 bg-slate-900 py-0.5 sm:py-1 rounded-md border border-slate-800/80">ศ.</div>
            <div className="text-purple-400 bg-purple-950/40 py-0.5 sm:py-1 rounded-md border border-purple-900/50">ส.</div>
          </div>

          <div className="grid grid-cols-7 gap-[2px] sm:gap-1.5">
            {/* Leading Empty Slots */}
            {leadingPadding > 0 &&
              Array.from({ length: leadingPadding }).map((_, idx) => (
                <div
                  key={`pad-start-${idx}`}
                  className="min-w-0 overflow-hidden min-h-[68px] sm:min-h-[86px] rounded-md p-1 sm:p-1.5 border border-dashed border-slate-800/60 bg-slate-900/25 pointer-events-none select-none flex items-center justify-center"
                >
                  <span className="text-[10px] text-slate-700 font-mono">•</span>
                </div>
              ))}

            {records.map((r) => {
              const dateObj = new Date(r.date + 'T00:00:00');
              const dayOfWeekIdx = dateObj.getDay();
              const thaiDays = ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'];
              const dowThai = thaiDays[dayOfWeekIdx];
              const thaiMonthAbbr = dateObj.toLocaleDateString('th-TH', { month: 'short' });

              const isBeforeStart = Boolean(
                r.isBeforeWorkStart || (settings.workStartDate && r.date < settings.workStartDate)
              );
              const isFutureInCycle = Boolean(latestDate && r.date > latestDate);
              const isOutOfRange = isBeforeStart;

              const isToday = r.date === todayDateStr;
              const isWeekend = dayOfWeekIdx === 0 || dayOfWeekIdx === 6;
              const isSick = r.shiftType === 'E';
              const isPersonal = r.shiftType === 'D';
              const isVacation = r.shiftType === 'J';
              const isLeave = isSick || isPersonal || isVacation;
              const isHoliday =
                r.shiftType === 'H' ||
                (settings.shiftGroup === 'NONE' && !isOutOfRange && dayOfWeekIdx === 6 && !isLeave);

              const ot1_5 = Number(r.ot1_5) || 0;
              const ot1_0 = Number(r.ot1_0) || 0;
              const ot3_0 = Number(r.ot3_0) || 0;
              const totalDayHours = ot1_5 + ot1_0 + ot3_0;
              const hasShiftRotation = settings.shiftWorkEnabled && settings.shiftGroup !== 'NONE';
              const scheduledShiftPeriod = getEffectiveShiftPeriod(r, settings);
              const isNight = scheduledShiftPeriod === 'NIGHT';
              const hasPhoto = hasAnyEvidencePhoto(r);

              const dayEarn =
                ot1_5 * summary.ot1_5_rate +
                ot1_0 * summary.ot1_0_rate +
                ot3_0 * summary.ot3_0_rate;

              const statusBadge = isHoliday
                ? { code: 'H', cls: 'bg-amber-950 text-amber-300 border-amber-700/70' }
                : isSick
                ? { code: 'E', cls: 'bg-rose-950 text-rose-300 border-rose-700/70' }
                : isPersonal
                ? { code: 'D', cls: 'bg-orange-950 text-orange-300 border-orange-700/70' }
                : isVacation
                ? { code: 'J', cls: 'bg-teal-950 text-teal-300 border-teal-700/70' }
                : null;

              const showShiftIcon = !isOutOfRange && (hasShiftRotation || Boolean(r.shiftOverride));
              const hasBothShiftAndStatus = Boolean(showShiftIcon && statusBadge);

              return (
                <div
                  key={r.id}
                  onClick={() => {
                    if (!isOutOfRange) {
                      onSelectDate({
                        ...r,
                        shiftType: isHoliday ? 'H' : r.shiftType,
                        shiftPeriod: scheduledShiftPeriod,
                      });
                    }
                  }}
                  className={`min-w-0 overflow-hidden min-h-[68px] sm:min-h-[86px] rounded-md p-1 sm:p-1.5 gap-0.5 border transition-all duration-150 flex flex-col justify-between relative group ${
                    isOutOfRange
                      ? 'bg-slate-900/40 border-dashed border-slate-800/80 opacity-40 cursor-not-allowed'
                      : 'cursor-pointer hover:-translate-y-0.5 ' +
                        (isToday ? 'ring-1 ring-emerald-400/80 ' : '') +
                        (totalDayHours > 0
                          ? 'bg-gradient-to-br from-slate-900 to-emerald-950/50 border-emerald-500/50 hover:border-emerald-400'
                          : isSick
                          ? 'bg-rose-950/35 border-rose-800/70 hover:border-rose-600'
                          : isPersonal
                          ? 'bg-orange-950/35 border-orange-800/70 hover:border-orange-600'
                          : isVacation
                          ? 'bg-teal-950/35 border-teal-800/70 hover:border-teal-600'
                          : isHoliday
                          ? 'bg-amber-950/30 border-amber-800/70 hover:border-amber-600'
                          : isFutureInCycle
                          ? 'bg-slate-900/75 border-slate-800/85 hover:border-indigo-500/70'
                          : 'bg-slate-900/90 border-slate-800 hover:border-indigo-500/70')
                  }`}
                >
                  {/* Top Header Block: Overflow-Proof Date + Weekday + Shift Icon + Status Badge */}
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center justify-between gap-0.5 min-w-0">
                      <div className="flex items-baseline gap-0.5 min-w-0 overflow-hidden">
                        <span
                          className={`text-[11px] sm:text-sm font-black leading-none font-mono tabular-nums shrink-0 ${
                            isOutOfRange
                              ? 'text-slate-500'
                              : isToday
                              ? 'text-emerald-300'
                              : isSick
                              ? 'text-rose-400'
                              : isPersonal
                              ? 'text-orange-400'
                              : isVacation
                              ? 'text-teal-400'
                              : isHoliday
                              ? 'text-amber-300'
                              : isWeekend
                              ? 'text-indigo-300'
                              : 'text-slate-100'
                          }`}
                        >
                          {r.dayNumber}
                        </span>
                        <span
                          className={`text-[7.5px] sm:text-[9px] font-bold leading-none truncate ${
                            dayOfWeekIdx === 0
                              ? 'text-rose-400'
                              : dayOfWeekIdx === 6
                              ? 'text-purple-400'
                              : 'text-slate-500'
                          }`}
                        >
                          {dowThai}
                        </span>
                      </div>

                      {/* Right slot: compact icon or single status badge */}
                      {isBeforeStart ? (
                        <span className="text-[7px] px-0.5 rounded bg-slate-800 text-slate-500 font-semibold leading-tight shrink-0">
                          -
                        </span>
                      ) : showShiftIcon ? (
                        <span
                          className={`text-[8px] sm:text-[9px] leading-none px-0.5 py-0.5 rounded shrink-0 ${
                            isNight
                              ? 'bg-purple-900/90 text-purple-200'
                              : 'bg-amber-900/70 text-amber-200'
                          }`}
                        >
                          {isNight ? '🌙' : '🌞'}
                        </span>
                      ) : statusBadge ? (
                        <span
                          className={`text-[8px] sm:text-[9px] px-1 leading-tight rounded font-bold border shrink-0 ${statusBadge.cls}`}
                        >
                          {statusBadge.code}
                        </span>
                      ) : null}
                    </div>

                    {/* Second micro-row when BOTH shift icon & status badge exist (or day-1 month tag) so nothing clips on mobile */}
                    {!isOutOfRange && (hasBothShiftAndStatus || r.dayNumber === 1) && (
                      <div className="flex items-center justify-between gap-0.5 min-w-0">
                        {r.dayNumber === 1 ? (
                          <span className="text-[7px] sm:text-[8px] font-extrabold px-1 leading-tight rounded bg-indigo-950 text-indigo-300 border border-indigo-700/70 truncate">
                            {thaiMonthAbbr}
                          </span>
                        ) : (
                          <span />
                        )}
                        {hasBothShiftAndStatus && statusBadge && (
                          <span
                            className={`text-[8px] sm:text-[9px] px-1 leading-tight rounded font-bold border shrink-0 ${statusBadge.cls}`}
                          >
                            {statusBadge.code}
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Middle: Compact OT Pills or Clock-In/Out Times */}
                  <div className="min-w-0 overflow-hidden">
                    {isBeforeStart ? (
                      <div className="text-[7.5px] text-slate-600 text-center truncate">
                        ก่อนเริ่ม
                      </div>
                    ) : totalDayHours > 0 ? (
                      <div className="space-y-0.5 min-w-0">
                        {ot1_5 > 0 && (
                          <div className="text-[8px] sm:text-[10px] leading-tight font-bold px-0.5 sm:px-1 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 flex items-center justify-between gap-0.5 font-mono tabular-nums min-w-0 overflow-hidden">
                            <span className="truncate">1.5x</span>
                            <span className="shrink-0">{ot1_5}h</span>
                          </div>
                        )}
                        {ot1_0 > 0 && (
                          <div className="text-[8px] sm:text-[10px] leading-tight font-bold px-0.5 sm:px-1 rounded bg-sky-500/20 text-sky-300 border border-sky-500/30 flex items-center justify-between gap-0.5 font-mono tabular-nums min-w-0 overflow-hidden">
                            <span className="truncate">1.0x</span>
                            <span className="shrink-0">{ot1_0}h</span>
                          </div>
                        )}
                        {ot3_0 > 0 && (
                          <div className="text-[8px] sm:text-[10px] leading-tight font-bold px-0.5 sm:px-1 rounded bg-purple-500/20 text-purple-300 border border-purple-500/30 flex items-center justify-between gap-0.5 font-mono tabular-nums min-w-0 overflow-hidden">
                            <span className="truncate">3.0x</span>
                            <span className="shrink-0">{ot3_0}h</span>
                          </div>
                        )}
                      </div>
                    ) : r.clockInTime || r.clockOutTime ? (
                      <div className="text-[7.5px] sm:text-[9px] leading-tight font-mono tabular-nums text-cyan-300/90 text-center truncate">
                        {r.clockInTime || '--:--'}
                      </div>
                    ) : (
                      <div className="text-[8px] sm:text-[9.5px] leading-tight text-slate-600 text-center group-hover:text-indigo-400 font-medium truncate">
                        {r.holidayName
                          ? r.holidayName.slice(0, 5)
                          : isLeave
                          ? isSick
                            ? 'ป่วย'
                            : isPersonal
                            ? 'กิจ'
                            : 'พักร้อน'
                          : '+ OT'}
                      </div>
                    )}
                  </div>

                  {/* Bottom: Compact Currency Amount + Bottom-Right Camera Icon (📷) */}
                  <div className="pt-0.5 border-t border-slate-800/80 flex items-center justify-between gap-0.5 min-w-0 text-[8px] sm:text-[10px] leading-tight">
                    {isBeforeStart ? (
                      <span className="text-slate-600 truncate min-w-0">ยังไม่เริ่ม</span>
                    ) : dayEarn > 0 ? (
                      <span className="font-bold text-emerald-400 truncate min-w-0 font-mono tabular-nums">
                        {isMoneyHidden
                          ? `+฿${MONEY_MASK}`
                          : `+฿${dayEarn >= 1000 ? Math.round(dayEarn) : formatCurrency(dayEarn)}`}
                      </span>
                    ) : (
                      <span className="text-slate-500 truncate min-w-0">
                        {r.shiftType === 'NORMAL' ? 'ปกติ' : '-'}
                      </span>
                    )}

                    {!isBeforeStart &&
                      (hasPhoto ? (
                        <span
                          title="มีรูปหลักฐานการทำงาน"
                          aria-label="มีรูปหลักฐานการทำงาน"
                          className="text-[9px] sm:text-[10px] leading-none shrink-0"
                        >
                          📷
                        </span>
                      ) : (
                        <span className="text-slate-700 group-hover:text-indigo-400 shrink-0">
                          <Plus className="w-2 sm:w-2.5 h-2 sm:h-2.5" />
                        </span>
                      ))}
                  </div>
                </div>
              );
            })}

            {/* Trailing Empty Slots */}
            {trailingPadding > 0 &&
              Array.from({ length: trailingPadding }).map((_, idx) => (
                <div
                  key={`pad-end-${idx}`}
                  className="min-w-0 overflow-hidden min-h-[68px] sm:min-h-[86px] rounded-md p-1 sm:p-1.5 border border-dashed border-slate-800/60 bg-slate-900/25 pointer-events-none select-none flex items-center justify-center"
                >
                  <span className="text-[10px] text-slate-700 font-mono">•</span>
                </div>
              ))}
          </div>
        </div>
      </div>
    </div>
  );
};
