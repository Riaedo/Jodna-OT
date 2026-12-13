import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  DailyRecord,
  PayrollSettings,
  PayrollSummary,
  ShiftPeriod,
  ShiftType,
} from '../types/overtime';
import {
  AlertCircle,
  Camera,
  Clock,
  Expand,
  Loader2,
  RefreshCw,
  Save,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useMoneyVisibility } from '../context/MoneyVisibilityContext';
import { getEffectiveShiftPeriod, round2 } from '../utils/calculator';
import { compressEvidencePhoto } from '../utils/imageCompression';
import {
  calculateAutoOtFromClockTimes,
  formatCurrentTimeHHmm,
  formatThaiShortDate,
  getEffectiveClockInPhoto,
  getEffectiveClockOutPhoto,
} from '../utils/timeTracking';

interface RecordModalProps {
  record: DailyRecord | null;
  records?: DailyRecord[];
  isOpen: boolean;
  onClose: () => void;
  onSave: (updatedRecord: DailyRecord) => void;
  summary: PayrollSummary;
  settings: PayrollSettings;
}

export const RecordModal: React.FC<RecordModalProps> = ({
  record,
  records = [],
  isOpen,
  onClose,
  onSave,
  summary,
  settings,
}) => {
  const { formatMoney } = useMoneyVisibility();
  const [shiftType, setShiftType] = useState<ShiftType>(record?.shiftType || 'NORMAL');
  const [shiftOverride, setShiftOverride] = useState<ShiftPeriod | undefined>(record?.shiftOverride);
  const [clockInTime, setClockInTime] = useState<string>(record?.clockInTime || '');
  const [clockOutTime, setClockOutTime] = useState<string>(record?.clockOutTime || '');
  const [clockInPhotoUrl, setClockInPhotoUrl] = useState<string>(() =>
    getEffectiveClockInPhoto(record)
  );
  const [clockOutPhotoUrl, setClockOutPhotoUrl] = useState<string>(() =>
    getEffectiveClockOutPhoto(record)
  );
  const [ot1_5, setOt1_5] = useState<number>(record?.ot1_5 || 0);
  const [ot1_0, setOt1_0] = useState<number>(record?.ot1_0 || 0);
  const [ot2_0, setOt2_0] = useState<number>(record?.ot2_0 || 0);
  const [ot3_0, setOt3_0] = useState<number>(record?.ot3_0 || 0);
  const [note, setNote] = useState<string>(record?.note || '');
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [lightboxSlot, setLightboxSlot] = useState<'in' | 'out' | null>(null);
  const [compressingSlot, setCompressingSlot] = useState<'in' | 'out' | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);

  const inPhotoInputRef = useRef<HTMLInputElement | null>(null);
  const outPhotoInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (record) {
      setShiftType(record.shiftType);
      setShiftOverride(record.shiftOverride);
      setClockInTime(record.clockInTime || '');
      setClockOutTime(record.clockOutTime || '');
      setClockInPhotoUrl(getEffectiveClockInPhoto(record));
      setClockOutPhotoUrl(getEffectiveClockOutPhoto(record));
      setOt1_5(record.ot1_5 || 0);
      setOt1_0(record.ot1_0 || 0);
      setOt2_0(record.ot2_0 || 0);
      setOt3_0(record.ot3_0 || 0);
      setNote(record.note || '');
      setShowClearConfirm(false);
      setLightboxSlot(null);
      setPhotoError(null);
    }
  }, [record]);

  const autoShiftPeriod = useMemo<ShiftPeriod>(
    () =>
      record
        ? getEffectiveShiftPeriod(
            { date: record.date, shiftPeriod: record.shiftPeriod, shiftOverride: undefined },
            settings
          )
        : 'DAY',
    [
      record?.date,
      record?.shiftPeriod,
      settings.shiftWorkEnabled,
      settings.shiftGroup,
      settings.shiftReferenceDate,
      settings.shiftReferencePeriod,
      settings.shiftReferenceType,
    ]
  );

  const effectiveShiftPeriod: ShiftPeriod = shiftOverride ?? autoShiftPeriod;

  const autoOt = useMemo(
    () =>
      calculateAutoOtFromClockTimes({
        date: record?.date,
        clockInTime,
        clockOutTime,
        shiftPeriod: effectiveShiftPeriod,
        shiftOverride,
        shiftType,
        shiftGroup: settings.shiftGroup,
        records,
        summary,
      }),
    [
      record?.date,
      clockInTime,
      clockOutTime,
      effectiveShiftPeriod,
      shiftOverride,
      shiftType,
      settings.shiftGroup,
      records,
      summary,
    ]
  );

  if (!isOpen || !record) return null;

  const applyAutoOtFor = (
    nextIn: string,
    nextOut: string,
    nextOverride: ShiftPeriod | undefined,
    nextType: ShiftType
  ) => {
    const nextPeriod = nextOverride ?? autoShiftPeriod;
    const calc = calculateAutoOtFromClockTimes({
      date: record.date,
      clockInTime: nextIn,
      clockOutTime: nextOut,
      shiftPeriod: nextPeriod,
      shiftOverride: nextOverride,
      shiftType: nextType,
      shiftGroup: settings.shiftGroup,
      records,
      summary,
    });
    if (calc.hasValidOutTime) {
      setOt1_0(calc.ot1_0);
      setOt1_5(calc.ot1_5);
      setOt2_0(0);
      setOt3_0(calc.ot3_0);
    }
  };

  const handleClockInChange = (val: string) => {
    setClockInTime(val);
    if (clockOutTime) {
      applyAutoOtFor(val, clockOutTime, shiftOverride, shiftType);
    }
  };

  const handleClockOutChange = (val: string) => {
    setClockOutTime(val);
    if (val) {
      applyAutoOtFor(clockInTime, val, shiftOverride, shiftType);
    }
  };

  const handleShiftOverrideChange = (nextOverride: ShiftPeriod | undefined) => {
    setShiftOverride(nextOverride);
    if (clockOutTime) {
      applyAutoOtFor(clockInTime, clockOutTime, nextOverride, shiftType);
    }
  };

  const handleShiftTypeChange = (nextType: ShiftType) => {
    setShiftType(nextType);
    if (clockOutTime) {
      applyAutoOtFor(clockInTime, clockOutTime, shiftOverride, nextType);
    }
  };

  const handlePhotoFileChange = async (
    slot: 'in' | 'out',
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setPhotoError(null);
    setCompressingSlot(slot);
    try {
      const compressed = await compressEvidencePhoto(file);
      if (slot === 'in') {
        setClockInPhotoUrl(compressed.dataUrl);
      } else {
        setClockOutPhotoUrl(compressed.dataUrl);
      }
    } catch (err: any) {
      setPhotoError(err?.message || 'ไม่สามารถแนบรูปภาพได้');
    } finally {
      setCompressingSlot(null);
    }
  };

  const todayOtPay = round2(
    ot1_0 * summary.ot1_0_rate +
      ot1_5 * summary.ot1_5_rate +
      ot2_0 * summary.ot2_0_rate +
      ot3_0 * summary.ot3_0_rate
  );
  const totalHours = round2(ot1_0 + ot1_5 + ot2_0 + ot3_0);

  const manualDiffersFromAuto =
    autoOt.hasValidOutTime &&
    (round2(ot1_0) !== round2(autoOt.ot1_0) ||
      round2(ot1_5) !== round2(autoOt.ot1_5) ||
      round2(ot3_0) !== round2(autoOt.ot3_0) ||
      round2(ot2_0) !== 0);

  const activeMultiplierLabel = useMemo(() => {
    const active: string[] = [];
    if (ot1_5 > 0) active.push('1.5x');
    if (ot1_0 > 0) active.push('1.0x');
    if (ot3_0 > 0) active.push('3.0x');
    if (ot2_0 > 0) active.push('2.0x');
    if (active.length > 0) return active.join('+');
    return autoOt.primaryMultiplierLabel;
  }, [ot1_5, ot1_0, ot3_0, ot2_0, autoOt.primaryMultiplierLabel]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave({
      ...record,
      shiftType,
      shiftPeriod: effectiveShiftPeriod,
      shiftOverride,
      clockInTime: clockInTime || undefined,
      clockOutTime: clockOutTime || undefined,
      clockInPhotoUrl: clockInPhotoUrl || undefined,
      clockOutPhotoUrl: clockOutPhotoUrl || undefined,
      evidencePhotoUrl: undefined,
      ot1_5: Number(ot1_5) || 0,
      ot1_0: Number(ot1_0) || 0,
      ot2_0: Number(ot2_0) || 0,
      ot3_0: Number(ot3_0) || 0,
      note,
      isBeforeWorkStart: false,
    });
    onClose();
  };

  const handleExecuteClearAndSave = () => {
    onSave({
      ...record,
      shiftType: 'NORMAL',
      shiftPeriod: autoShiftPeriod,
      shiftOverride: undefined,
      clockInTime: undefined,
      clockOutTime: undefined,
      clockInPhotoUrl: undefined,
      clockOutPhotoUrl: undefined,
      evidencePhotoUrl: undefined,
      ot1_5: 0,
      ot1_0: 0,
      ot2_0: 0,
      ot3_0: 0,
      note: '',
      isBeforeWorkStart: false,
    });
    setShowClearConfirm(false);
    onClose();
  };

  const shortThaiDate = formatThaiShortDate(record.date);
  const dayIdx = new Date(record.date + 'T00:00:00').getDay();
  const thaiDaysFull = [
    'วันอาทิตย์',
    'วันจันทร์',
    'วันอังคาร',
    'วันพุธ',
    'วันพฤหัสบดี',
    'วันศุกร์',
    'วันเสาร์',
  ];

  const lightboxPhotoUrl = lightboxSlot === 'in' ? clockInPhotoUrl : lightboxSlot === 'out' ? clockOutPhotoUrl : '';
  const lightboxTitle =
    lightboxSlot === 'in'
      ? `รูปหลักฐานเข้างาน • ${shortThaiDate}`
      : `รูปหลักฐานออกงาน • ${shortThaiDate}`;
  const lightboxTimeText =
    lightboxSlot === 'in'
      ? clockInTime
        ? `เวลาเข้างาน ${clockInTime} น.`
        : ''
      : clockOutTime
      ? `เวลาออกงาน ${clockOutTime} น.`
      : '';

  return (
    <>
      <div
        className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/80 backdrop-blur-sm overflow-x-hidden"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <div className="bg-slate-950 text-slate-100 rounded-3xl w-[calc(100vw-1.5rem)] max-w-md shadow-2xl shadow-purple-950/40 border border-slate-800 overflow-hidden flex flex-col max-h-[92dvh]">
          {/* Header */}
          <div className="px-4 py-3.5 bg-gradient-to-r from-slate-950 via-[#151332] to-slate-950 border-b border-slate-800/90 flex items-center justify-between gap-2 shrink-0">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 min-w-0">
                <Clock className="w-4 h-4 text-purple-400 shrink-0" />
                <h3 className="text-sm sm:text-base font-bold text-white truncate">
                  บันทึกเวลา &amp; OT • {shortThaiDate}
                </h3>
              </div>
              <p className="text-[11px] text-slate-400 mt-0.5 truncate">
                {thaiDaysFull[dayIdx]}
                {record.holidayName ? ` · ★ ${record.holidayName}` : ''}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="ปิดหน้าต่าง"
              className="p-2 rounded-xl hover:bg-slate-800 text-slate-400 hover:text-white transition-colors shrink-0 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Scrollable Form Body */}
          <form
            onSubmit={handleSubmit}
            className="p-3.5 sm:p-4 overflow-y-auto overflow-x-hidden space-y-3.5"
          >
            {/* Before work start warning */}
            {record.isBeforeWorkStart && (
              <div className="bg-amber-950/50 border border-amber-600/50 rounded-2xl p-2.5 flex items-start gap-2 text-[11px] text-amber-200">
                <AlertCircle className="w-4 h-4 shrink-0 text-amber-400 mt-0.5" />
                <span>
                  วันที่นี้อยู่ก่อนวันเริ่มทำงาน ({settings.workStartDate || '-'}) หากบันทึกจะนำมารวมคำนวณตามปกติ
                </span>
              </div>
            )}

            {/* 1. 2-Column Time Row (Clock In & Clock Out) */}
            <div className="grid grid-cols-2 gap-2.5">
              {/* Clock In (Emerald) */}
              <div className="min-w-0 rounded-2xl p-2.5 bg-emerald-950/30 border border-emerald-500/55 space-y-1.5">
                <div className="flex items-center justify-between gap-1">
                  <label
                    htmlFor="modal-clock-in"
                    className="text-[11px] font-bold text-emerald-300 truncate"
                  >
                    เวลาเข้างาน
                  </label>
                  <button
                    type="button"
                    onClick={() => handleClockInChange(formatCurrentTimeHHmm())}
                    className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    ตอนนี้
                  </button>
                </div>
                <input
                  id="modal-clock-in"
                  type="time"
                  value={clockInTime}
                  onChange={(e) => handleClockInChange(e.target.value)}
                  className="w-full min-w-0 bg-slate-900/90 border border-emerald-500/40 rounded-xl px-2.5 py-2 font-mono tabular-nums font-bold text-emerald-200 focus:outline-none focus:ring-2 focus:ring-emerald-400 [color-scheme:dark]"
                />
              </div>

              {/* Clock Out (Indigo) */}
              <div className="min-w-0 rounded-2xl p-2.5 bg-indigo-950/35 border border-indigo-500/55 space-y-1.5">
                <div className="flex items-center justify-between gap-1">
                  <label
                    htmlFor="modal-clock-out"
                    className="text-[11px] font-bold text-indigo-300 truncate"
                  >
                    เวลาออกงาน
                  </label>
                  <button
                    type="button"
                    onClick={() => handleClockOutChange(formatCurrentTimeHHmm())}
                    className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-indigo-500/20 hover:bg-indigo-500/30 text-indigo-200 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    ตอนนี้
                  </button>
                </div>
                <input
                  id="modal-clock-out"
                  type="time"
                  value={clockOutTime}
                  onChange={(e) => handleClockOutChange(e.target.value)}
                  className="w-full min-w-0 bg-slate-900/90 border border-indigo-500/40 rounded-xl px-2.5 py-2 font-mono tabular-nums font-bold text-indigo-200 focus:outline-none focus:ring-2 focus:ring-indigo-400 [color-scheme:dark]"
                />
              </div>
            </div>

            {/* 2. Glowing Emerald Auto OT Calculation Bar (6-Day vs 5-Day Work Week Aware) */}
            <div className="rounded-2xl px-3.5 py-2.5 bg-emerald-500/12 border border-emerald-400/45 shadow-[0_0_24px_-8px_rgba(16,185,129,0.55)] space-y-1">
              <div className="flex items-center justify-between gap-2 min-w-0">
                <div className="flex items-center gap-1.5 min-w-0">
                  <Sparkles className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span className="text-xs font-bold text-emerald-200 truncate">
                    {manualDiffersFromAuto ? 'OT ที่บันทึก:' : 'คำนวณ OT อัตโนมัติ:'}{' '}
                    <span className="font-mono tabular-nums text-white">{totalHours} ชม.</span>{' '}
                    <span className="text-emerald-300 font-mono">({activeMultiplierLabel})</span>
                  </span>
                </div>
                <span className="text-xs sm:text-sm font-black font-mono tabular-nums text-emerald-300 whitespace-nowrap shrink-0">
                  | {formatMoney(todayOtPay, { prefix: '+฿' })}
                </span>
              </div>

              <div className="flex items-center justify-between gap-2 text-[10.5px] text-emerald-300/85">
                <span className="truncate">
                  {autoOt.workWeekType === '6-DAY' ? 'สัปดาห์ 6 วัน' : 'สัปดาห์ 5 วัน'} · พัก {autoOt.breakMinutes} น. · OT เริ่ม {autoOt.otStartLabel} น.
                </span>
                {manualDiffersFromAuto && (
                  <button
                    type="button"
                    onClick={() => applyAutoOtFor(clockInTime, clockOutTime, shiftOverride, shiftType)}
                    className="font-bold text-cyan-300 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    ใช้ค่าอัตโนมัติ ({autoOt.totalHours} ชม.)
                  </button>
                )}
              </div>
            </div>

            {/* 3. Dual Side-by-Side Evidence Photo Slots (Clock-In & Clock-Out) */}
            <div className="space-y-1.5">
              <div className="grid grid-cols-2 gap-2.5">
                {/* Left Slot: รูปหลักฐานเข้างาน */}
                <div className="min-w-0 rounded-2xl p-2.5 bg-slate-900/90 border border-emerald-500/30 space-y-2 flex flex-col justify-between">
                  <div className="text-[11px] font-bold text-emerald-300 truncate">
                    รูปหลักฐานเข้างาน
                  </div>

                  {clockInPhotoUrl ? (
                    <button
                      type="button"
                      onClick={() => setLightboxSlot('in')}
                      className="w-full h-24 rounded-xl overflow-hidden border border-slate-700 hover:border-emerald-400 transition-colors cursor-pointer bg-slate-950"
                      title="แตะเพื่อขยายดูรูปหลักฐานเข้างาน"
                    >
                      <img
                        src={clockInPhotoUrl}
                        alt="รูปหลักฐานเข้างาน"
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={compressingSlot !== null}
                      onClick={() => inPhotoInputRef.current?.click()}
                      className="w-full h-24 rounded-xl border border-dashed border-slate-700 hover:border-emerald-400 bg-slate-950/70 flex flex-col items-center justify-center gap-1 text-slate-400 hover:text-emerald-300 transition-colors cursor-pointer disabled:opacity-60"
                    >
                      {compressingSlot === 'in' ? (
                        <Loader2 className="w-5 h-5 animate-spin text-emerald-400" />
                      ) : (
                        <Camera className="w-5 h-5 text-emerald-400/80" />
                      )}
                      <span className="text-[10.5px] font-semibold">
                        {compressingSlot === 'in' ? 'กำลังบีบอัด...' : 'แนบรูปเข้างาน'}
                      </span>
                    </button>
                  )}

                  {clockInPhotoUrl ? (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setLightboxSlot('in')}
                        className="flex-1 min-w-0 inline-flex items-center justify-center gap-1 px-1.5 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/35 text-emerald-200 text-[10.5px] font-bold whitespace-nowrap cursor-pointer"
                      >
                        <Expand className="w-3 h-3 shrink-0" />
                        <span>ขยายดู</span>
                      </button>
                      <button
                        type="button"
                        disabled={compressingSlot !== null}
                        onClick={() => inPhotoInputRef.current?.click()}
                        title="เปลี่ยนรูปเข้างาน"
                        className="flex-1 min-w-0 inline-flex items-center justify-center gap-1 px-1.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[10.5px] font-bold whitespace-nowrap cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw className="w-3 h-3 shrink-0" />
                        <span>เปลี่ยนรูป</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setClockInPhotoUrl('')}
                        title="ลบรูปเข้างาน"
                        aria-label="ลบรูปหลักฐานเข้างาน"
                        className="p-1.5 rounded-lg bg-rose-950/50 hover:bg-rose-900/60 border border-rose-800/70 text-rose-300 transition-colors cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={compressingSlot !== null}
                      onClick={() => inPhotoInputRef.current?.click()}
                      className="w-full inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[10.5px] font-bold whitespace-nowrap cursor-pointer disabled:opacity-50"
                    >
                      <Camera className="w-3 h-3 text-emerald-400 shrink-0" />
                      <span>อัปโหลดรูปเข้า</span>
                    </button>
                  )}

                  <input
                    ref={inPhotoInputRef}
                    type="file"
                    accept="image/*"
                    onChange={(e) => handlePhotoFileChange('in', e)}
                    className="hidden"
                    aria-label="เลือกรูปหลักฐานเข้างาน"
                  />
                </div>

                {/* Right Slot: รูปหลักฐานออกงาน */}
                <div className="min-w-0 rounded-2xl p-2.5 bg-slate-900/90 border border-indigo-500/30 space-y-2 flex flex-col justify-between">
                  <div className="text-[11px] font-bold text-indigo-300 truncate">
                    รูปหลักฐานออกงาน
                  </div>

                  {clockOutPhotoUrl ? (
                    <button
                      type="button"
                      onClick={() => setLightboxSlot('out')}
                      className="w-full h-24 rounded-xl overflow-hidden border border-slate-700 hover:border-indigo-400 transition-colors cursor-pointer bg-slate-950"
                      title="แตะเพื่อขยายดูรูปหลักฐานออกงาน"
                    >
                      <img
                        src={clockOutPhotoUrl}
                        alt="รูปหลักฐานออกงาน"
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={compressingSlot !== null}
                      onClick={() => outPhotoInputRef.current?.click()}
                      className="w-full h-24 rounded-xl border border-dashed border-slate-700 hover:border-indigo-400 bg-slate-950/70 flex flex-col items-center justify-center gap-1 text-slate-400 hover:text-indigo-300 transition-colors cursor-pointer disabled:opacity-60"
                    >
                      {compressingSlot === 'out' ? (
                        <Loader2 className="w-5 h-5 animate-spin text-indigo-400" />
                      ) : (
                        <Camera className="w-5 h-5 text-indigo-400/80" />
                      )}
                      <span className="text-[10.5px] font-semibold">
                        {compressingSlot === 'out' ? 'กำลังบีบอัด...' : 'แนบรูปออกงาน'}
                      </span>
                    </button>
                  )}

                  {clockOutPhotoUrl ? (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setLightboxSlot('out')}
                        className="flex-1 min-w-0 inline-flex items-center justify-center gap-1 px-1.5 py-1.5 rounded-lg bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-400/35 text-indigo-200 text-[10.5px] font-bold whitespace-nowrap cursor-pointer"
                      >
                        <Expand className="w-3 h-3 shrink-0" />
                        <span>ขยายดู</span>
                      </button>
                      <button
                        type="button"
                        disabled={compressingSlot !== null}
                        onClick={() => outPhotoInputRef.current?.click()}
                        title="เปลี่ยนรูปออกงาน"
                        className="flex-1 min-w-0 inline-flex items-center justify-center gap-1 px-1.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[10.5px] font-bold whitespace-nowrap cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw className="w-3 h-3 shrink-0" />
                        <span>เปลี่ยนรูป</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setClockOutPhotoUrl('')}
                        title="ลบรูปออกงาน"
                        aria-label="ลบรูปหลักฐานออกงาน"
                        className="p-1.5 rounded-lg bg-rose-950/50 hover:bg-rose-900/60 border border-rose-800/70 text-rose-300 transition-colors cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={compressingSlot !== null}
                      onClick={() => outPhotoInputRef.current?.click()}
                      className="w-full inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[10.5px] font-bold whitespace-nowrap cursor-pointer disabled:opacity-50"
                    >
                      <Camera className="w-3 h-3 text-indigo-400 shrink-0" />
                      <span>อัปโหลดรูปออก</span>
                    </button>
                  )}

                  <input
                    ref={outPhotoInputRef}
                    type="file"
                    accept="image/*"
                    onChange={(e) => handlePhotoFileChange('out', e)}
                    className="hidden"
                    aria-label="เลือกรูปหลักฐานออกงาน"
                  />
                </div>
              </div>

              {photoError && (
                <p className="text-[11px] text-rose-400 font-medium px-1">{photoError}</p>
              )}
            </div>

            {/* 4. Shift Period Override & Shift/Leave Status (Compact Override Controls) */}
            <div className="space-y-2.5">
              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label className="text-[11px] font-semibold text-slate-400">
                    กะทำงานวันนี้ (Shift)
                  </label>
                  <span className="text-[10px] font-semibold text-slate-400">
                    {shiftOverride
                      ? `กำหนดเอง: ${shiftOverride === 'NIGHT' ? '🌙 Night' : '☀️ Day'}`
                      : `อัตโนมัติ: ${autoShiftPeriod === 'NIGHT' ? '🌙 Night' : '☀️ Day'}`}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleShiftOverrideChange(undefined)}
                    className={`py-2 px-1.5 rounded-xl text-[11px] font-bold border flex flex-col items-center justify-center leading-tight transition-all cursor-pointer ${
                      shiftOverride === undefined
                        ? 'bg-cyan-500/20 text-cyan-200 border-cyan-400/70'
                        : 'bg-slate-900 text-slate-400 border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    <span>อัตโนมัติ</span>
                    <span className="text-[9px] font-medium opacity-80">(ตามรอบกะ)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleShiftOverrideChange('DAY')}
                    className={`py-2 px-2 rounded-xl text-xs font-bold border flex items-center justify-center gap-1 transition-all cursor-pointer ${
                      shiftOverride === 'DAY'
                        ? 'bg-amber-500/20 text-amber-200 border-amber-400/70'
                        : 'bg-slate-900 text-slate-400 border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    <span>☀️ Day</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleShiftOverrideChange('NIGHT')}
                    className={`py-2 px-2 rounded-xl text-xs font-bold border flex items-center justify-center gap-1 transition-all cursor-pointer ${
                      shiftOverride === 'NIGHT'
                        ? 'bg-purple-500/25 text-purple-200 border-purple-400/70'
                        : 'bg-slate-900 text-slate-400 border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    <span>🌙 Night</span>
                  </button>
                </div>
              </div>

              <div>
                <label className="text-[11px] font-semibold text-slate-400 block mb-1.5">
                  สถานะกะ / วันลา
                </label>
                <div className="grid grid-cols-5 gap-1.5">
                  {(
                    [
                      { key: 'NORMAL', label: 'ปกติ', active: 'bg-indigo-600 text-white border-indigo-400' },
                      { key: 'H', label: 'หยุด H', active: 'bg-amber-600 text-white border-amber-400' },
                      { key: 'E', label: 'ป่วย E', active: 'bg-rose-600 text-white border-rose-400' },
                      { key: 'D', label: 'กิจ D', active: 'bg-orange-600 text-white border-orange-400' },
                      { key: 'J', label: 'พัก J', active: 'bg-teal-600 text-white border-teal-400' },
                    ] as Array<{ key: ShiftType; label: string; active: string }>
                  ).map((opt) => (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => handleShiftTypeChange(opt.key)}
                      className={`py-2 px-1 rounded-xl text-[11px] font-bold border transition-all text-center whitespace-nowrap cursor-pointer ${
                        shiftType === opt.key
                          ? opt.active
                          : 'bg-slate-900 text-slate-300 border-slate-800 hover:border-slate-700'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* 5. Manual OT Override (3 compact columns) */}
            <div className="rounded-2xl p-3 bg-slate-900/75 border border-slate-800 space-y-2">
              <div className="text-[11px] font-semibold text-slate-400">
                ปรับชั่วโมง OT เอง (ถ้าต้องการแก้ไข)
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div className="min-w-0">
                  <label className="text-[10.5px] font-bold text-emerald-400 block mb-1 truncate">
                    OT 1.5x
                  </label>
                  <input
                    type="number"
                    inputMode="decimal"
                    step="0.5"
                    min="0"
                    max="24"
                    value={ot1_5 || ''}
                    placeholder="0"
                    onChange={(e) => setOt1_5(Math.max(0, Number(e.target.value) || 0))}
                    className="w-full min-w-0 bg-slate-950 border border-slate-700 rounded-xl px-2.5 py-1.5 text-sm font-bold font-mono tabular-nums text-white text-right focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
                <div className="min-w-0">
                  <label className="text-[10.5px] font-bold text-sky-400 block mb-1 truncate">
                    OT 1.0x
                  </label>
                  <input
                    type="number"
                    inputMode="decimal"
                    step="0.5"
                    min="0"
                    max="24"
                    value={ot1_0 || ''}
                    placeholder="0"
                    onChange={(e) => setOt1_0(Math.max(0, Number(e.target.value) || 0))}
                    className="w-full min-w-0 bg-slate-950 border border-slate-700 rounded-xl px-2.5 py-1.5 text-sm font-bold font-mono tabular-nums text-white text-right focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                </div>
                <div className="min-w-0">
                  <label className="text-[10.5px] font-bold text-purple-400 block mb-1 truncate">
                    OT 3.0x
                  </label>
                  <input
                    type="number"
                    inputMode="decimal"
                    step="0.5"
                    min="0"
                    max="24"
                    value={ot3_0 || ''}
                    placeholder="0"
                    onChange={(e) => setOt3_0(Math.max(0, Number(e.target.value) || 0))}
                    className="w-full min-w-0 bg-slate-950 border border-slate-700 rounded-xl px-2.5 py-1.5 text-sm font-bold font-mono tabular-nums text-white text-right focus:outline-none focus:ring-2 focus:ring-purple-500"
                  />
                </div>
              </div>
            </div>

            {/* 6. Note */}
            <div>
              <label
                htmlFor="modal-note"
                className="text-[11px] font-semibold text-slate-400 block mb-1"
              >
                หมายเหตุ (ถ้ามี)
              </label>
              <input
                id="modal-note"
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="เช่น ซ่อมบำรุงไลน์, ส่งงานเร่งด่วน..."
                className="w-full min-w-0 bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-purple-500"
              />
            </div>

            {/* 7. Full-width Electric Purple Save Button + Secondary Clear/Cancel Row */}
            <div className="pt-1 space-y-2.5">
              <button
                type="submit"
                className="w-full min-h-[46px] rounded-2xl bg-gradient-to-r from-violet-600 via-purple-600 to-fuchsia-600 hover:from-violet-500 hover:via-purple-500 hover:to-fuchsia-500 text-white font-bold text-sm shadow-lg shadow-purple-600/35 active:scale-[0.98] transition-all flex items-center justify-center gap-2 cursor-pointer"
              >
                <Save className="w-4 h-4" />
                <span>บันทึกข้อมูล</span>
              </button>

              <div className="flex items-center justify-between gap-2">
                {showClearConfirm ? (
                  <div className="flex items-center gap-2 bg-rose-950/60 px-2.5 py-1.5 rounded-xl border border-rose-800/80 flex-1">
                    <span className="text-[11px] font-bold text-rose-300 truncate">
                      ล้างเวลา/OT/รูปวันนี้?
                    </span>
                    <button
                      type="button"
                      onClick={handleExecuteClearAndSave}
                      className="px-2.5 py-1 bg-rose-600 hover:bg-rose-500 text-white rounded-lg text-[11px] font-bold whitespace-nowrap cursor-pointer"
                    >
                      ยืนยันลบ
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowClearConfirm(false)}
                      className="px-2 py-1 text-[11px] text-slate-400 hover:text-white cursor-pointer"
                    >
                      ยกเลิก
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowClearConfirm(true)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-rose-400 hover:text-rose-300 hover:bg-rose-950/40 rounded-xl transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>ล้างข้อมูลวันนี้</span>
                  </button>
                )}

                {!showClearConfirm && (
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-3 py-1.5 text-xs font-semibold text-slate-400 hover:text-white hover:bg-slate-900 rounded-xl transition-colors cursor-pointer"
                  >
                    ยกเลิก
                  </button>
                )}
              </div>
            </div>
          </form>
        </div>
      </div>

      {/* Full-Screen Evidence Photo Lightbox */}
      {lightboxSlot && lightboxPhotoUrl && (
        <div
          className="fixed inset-0 z-[60] bg-slate-950/95 backdrop-blur-md flex flex-col items-center justify-center p-4"
          onClick={() => setLightboxSlot(null)}
        >
          <div
            className="w-full max-w-2xl flex items-center justify-between gap-2 mb-3 text-white"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="min-w-0">
              <div className="text-sm font-bold truncate">{lightboxTitle}</div>
              {lightboxTimeText && (
                <div className="text-xs font-mono tabular-nums text-slate-400">
                  {lightboxTimeText}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => setLightboxSlot(null)}
              aria-label="ปิดภาพขยาย"
              className="min-h-[44px] min-w-[44px] rounded-xl bg-slate-800 hover:bg-slate-700 text-white flex items-center justify-center cursor-pointer shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <img
            src={lightboxPhotoUrl}
            alt={lightboxTitle}
            referrerPolicy="no-referrer"
            onClick={(e) => e.stopPropagation()}
            className="max-h-[80dvh] max-w-[94vw] rounded-2xl border border-slate-800 shadow-2xl object-contain"
          />
        </div>
      )}
    </>
  );
};
