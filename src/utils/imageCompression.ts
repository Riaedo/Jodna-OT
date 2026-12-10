export interface CompressedImageResult {
  dataUrl: string;
  mimeType: string;
  fileSizeBytes: number;
  width: number;
  height: number;
}

const ACCEPTED_IMAGE_TYPES = new Set(['image/jpeg', 'image/jpg', 'image/png']);
const MAX_RAW_FILE_BYTES = 20 * 1024 * 1024; // 20 MB raw guard
const DEFAULT_MAX_BYTES = 420 * 1024; // ~420 KB target to fit Firestore & LocalStorage safely

export function isSupportedPaySlipFile(file: File): boolean {
  const typeLower = (file.type || '').toLowerCase();
  if (ACCEPTED_IMAGE_TYPES.has(typeLower)) return true;
  const nameLower = (file.name || '').toLowerCase();
  return nameLower.endsWith('.jpg') || nameLower.endsWith('.jpeg') || nameLower.endsWith('.png');
}

export function estimateDataUrlByteSize(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(',');
  const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
  return Math.ceil((base64.length * 3) / 4);
}

export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('ไม่สามารถอ่านไฟล์รูปภาพได้'));
      }
    };
    reader.onerror = () => reject(new Error('เกิดข้อผิดพลาดในการอ่านไฟล์รูปภาพ'));
    reader.readAsDataURL(file);
  });
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('ไฟล์รูปภาพไม่ถูกต้องหรือไม่สามารถเปิดอ่านได้'));
    img.src = src;
  });
}

/**
 * Compresses and resizes a JPG/PNG pay slip photo client-side so that it stays crisp
 * for A4 PDF output while fitting reliably under Firestore 1MB & LocalStorage limits.
 */
export async function compressPaySlipImage(
  file: File,
  options?: { maxDimension?: number; maxTargetBytes?: number }
): Promise<CompressedImageResult> {
  if (!isSupportedPaySlipFile(file)) {
    throw new Error('รองรับเฉพาะไฟล์รูปภาพ JPG และ PNG เท่านั้น');
  }
  if (file.size > MAX_RAW_FILE_BYTES) {
    throw new Error('ขนาดไฟล์รูปภาพใหญ่เกิน 20 MB กรุณาเลือกรูปภาพขนาดเล็กลง');
  }

  const maxTargetBytes = options?.maxTargetBytes ?? DEFAULT_MAX_BYTES;
  let maxDim = options?.maxDimension ?? 1400;

  const rawDataUrl = await readFileAsDataUrl(file);
  const img = await loadImageElement(rawDataUrl);

  const origWidth = img.naturalWidth || img.width;
  const origHeight = img.naturalHeight || img.height;
  if (!origWidth || !origHeight) {
    throw new Error('ไม่พบความละเอียดของรูปภาพ');
  }

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('เบราว์เซอร์ไม่รองรับการประมวลผลรูปภาพ');
  }

  let quality = 0.84;
  let resultDataUrl = '';
  let targetW = origWidth;
  let targetH = origHeight;

  for (let attempt = 0; attempt < 7; attempt++) {
    const scale = Math.min(1, maxDim / Math.max(origWidth, origHeight));
    targetW = Math.max(1, Math.round(origWidth * scale));
    targetH = Math.max(1, Math.round(origHeight * scale));

    canvas.width = targetW;
    canvas.height = targetH;

    // Fill white background so transparent PNG pay slips never turn black in JPEG
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(img, 0, 0, targetW, targetH);

    resultDataUrl = canvas.toDataURL('image/jpeg', quality);
    const byteSize = estimateDataUrlByteSize(resultDataUrl);

    if (byteSize <= maxTargetBytes) {
      return {
        dataUrl: resultDataUrl,
        mimeType: 'image/jpeg',
        fileSizeBytes: byteSize,
        width: targetW,
        height: targetH,
      };
    }

    if (quality > 0.52) {
      quality = Number((quality - 0.1).toFixed(2));
    } else {
      maxDim = Math.max(760, Math.round(maxDim * 0.8));
      quality = 0.72;
    }
  }

  const finalBytes = estimateDataUrlByteSize(resultDataUrl);
  if (resultDataUrl.length > 820000) {
    throw new Error('รูปภาพมีขนาดใหญ่เกินขีดจำกัดหลังการบีบอัด กรุณาถ่ายหรือครอปเฉพาะส่วนสลิป');
  }

  return {
    dataUrl: resultDataUrl,
    mimeType: 'image/jpeg',
    fileSizeBytes: finalBytes,
    width: targetW,
    height: targetH,
  };
}

/**
 * Compresses a daily work/OT evidence photo client-side into a compact JPEG Data URL
 * (targeting <= 18 KB binary / <= 36,000 base64 chars) so up to 31 daily records with
 * photos fit comfortably inside a single 1 MiB Firestore cycle document.
 */
export async function compressEvidencePhoto(file: File): Promise<CompressedImageResult> {
  const typeLower = (file.type || '').toLowerCase();
  const nameLower = (file.name || '').toLowerCase();
  const isImage =
    typeLower.startsWith('image/') ||
    /\.(jpe?g|png|webp|gif|bmp|avif|heic|heif)$/i.test(nameLower);

  if (!isImage) {
    throw new Error('กรุณาเลือกไฟล์รูปภาพเท่านั้น');
  }
  if (file.size > MAX_RAW_FILE_BYTES) {
    throw new Error('ขนาดไฟล์รูปภาพใหญ่เกิน 20 MB กรุณาเลือกรูปภาพขนาดเล็กลง');
  }

  const rawDataUrl = await readFileAsDataUrl(file);
  const img = await loadImageElement(rawDataUrl);

  const origWidth = img.naturalWidth || img.width;
  const origHeight = img.naturalHeight || img.height;
  if (!origWidth || !origHeight) {
    throw new Error('ไม่สามารถอ่านความละเอียดของรูปภาพได้');
  }

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('เบราว์เซอร์ไม่รองรับการประมวลผลรูปภาพ');
  }

  const maxTargetBytes = 10.5 * 1024; // ~10.5 KB binary -> ~14.2 KB base64 (safe for 62 dual photos/cycle)
  const maxAllowedChars = 15800;
  let maxDim = 560;
  let quality = 0.72;
  let resultDataUrl = '';
  let targetW = origWidth;
  let targetH = origHeight;

  for (let attempt = 0; attempt < 11; attempt++) {
    const scale = Math.min(1, maxDim / Math.max(origWidth, origHeight));
    targetW = Math.max(1, Math.round(origWidth * scale));
    targetH = Math.max(1, Math.round(origHeight * scale));

    canvas.width = targetW;
    canvas.height = targetH;

    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(img, 0, 0, targetW, targetH);

    resultDataUrl = canvas.toDataURL('image/jpeg', quality);
    const byteSize = estimateDataUrlByteSize(resultDataUrl);

    if (byteSize <= maxTargetBytes && resultDataUrl.length <= maxAllowedChars) {
      return {
        dataUrl: resultDataUrl,
        mimeType: 'image/jpeg',
        fileSizeBytes: byteSize,
        width: targetW,
        height: targetH,
      };
    }

    if (quality > 0.4) {
      quality = Number((quality - 0.1).toFixed(2));
    } else {
      maxDim = Math.max(260, Math.round(maxDim * 0.78));
      quality = 0.58;
    }
  }

  if (resultDataUrl.length > maxAllowedChars) {
    throw new Error('รูปภาพมีขนาดใหญ่เกินไปหลังบีบอัด กรุณาถ่ายหรือครอปรูปให้เล็กลง');
  }

  return {
    dataUrl: resultDataUrl,
    mimeType: 'image/jpeg',
    fileSizeBytes: estimateDataUrlByteSize(resultDataUrl),
    width: targetW,
    height: targetH,
  };
}

