/**
 * أمر ما قبل التجربة (28/12/2026) — ح2: بدايات الملفات الصحيحة لأنواع
 * الوسائط الثلاثة المسموحة. مساعد مشترك للاختبارات التي ترفع بايتات
 * وهمية: يسبق البداية الصحيحة للنوع المعلن فيعبر فحص محتوى الملف في
 * storeMedia (worker/media.ts) — بلا أي استثناء للاختبار داخل الكود.
 *
 *  - JPEG: FF D8 FF.
 *  - PNG: 89 50 4E 47 0D 0A 1A 0A.
 *  - WebP: «RIFF» عند البايت 0 و«WEBP» عند البايت 8.
 *
 * «الذيل» الاختياري يحفظ تميز المحتوى بين الاختبارات (بصمة SHA-256
 * مختلفة لكل رفع) كما كانت البايتات الوهمية تفعل قبل التغيير.
 */

export const JPEG_START = [0xff, 0xd8, 0xff] as const;
export const PNG_START = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;
export const WEBP_START = [0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50] as const;

export function jpegBytes(tail: readonly number[] = []): Uint8Array {
  return Uint8Array.from([...JPEG_START, ...tail]);
}

export function pngBytes(tail: readonly number[] = []): Uint8Array {
  return Uint8Array.from([...PNG_START, ...tail]);
}

export function webpBytes(tail: readonly number[] = []): Uint8Array {
  return Uint8Array.from([...WEBP_START, ...tail]);
}
