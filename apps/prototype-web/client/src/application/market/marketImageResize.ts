/**
 * تصغير صور المحرر على الجهاز (سوق Micro — الموجة 4، أمر
 * docs/market/orders/wave-4.md الخطوة 2؛ الكونسبت §3.4/§8.6 والملحق 2.3):
 * تُصغَّر الصورة قبل الرفع فلا يرى المستخدم خطأ الحجم لصورة الكاميرا —
 * الرسم على canvas بأبعاد أصغر (أقصى ضلع محدد) ثم ترميز JPEG بجودة
 * تنازلية حتى نزل عن سقف البايتات (مع هامش عن سقف الخادم 5MB)، وصيغة
 * الإخراج JPEG (مقبولة دائماً في ALLOWED_MEDIA_TYPES). فشل فك الترميز
 * (ملف تالف أو دعم ناقص) يعيد الصورة كما هي ليقرر الخادم.
 */

const MAX_EDGE_PX = 1600;
const TARGET_BYTES = 4 * 1024 * 1024;
const MIN_QUALITY = 0.6;

export interface ResizedImage {
  blob: Blob;
  contentType: string;
}

/** يصغّر صورة على الجهاز — يقرر أبعادها ويقفلها داخل سقف البايتات. */
export async function resizeImageForUpload(file: Blob): Promise<ResizedImage> {
  if (typeof createImageBitmap !== "function") return { blob: file, contentType: file.type };
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return { blob: file, contentType: file.type };
  }
  try {
    const scale = Math.min(1, MAX_EDGE_PX / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.ceil(bitmap.width * scale));
    const height = Math.max(1, Math.ceil(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (context === null) return { blob: file, contentType: file.type };
    context.drawImage(bitmap, 0, 0, width, height);
    let quality = 0.85;
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const blob = await new Promise<Blob | null>(resolve => {
        canvas.toBlob(result => resolve(result), "image/jpeg", quality);
      });
      if (blob === null) return { blob: file, contentType: file.type };
      if (blob.size <= TARGET_BYTES || quality <= MIN_QUALITY) {
        return { blob, contentType: "image/jpeg" };
      }
      quality = Math.max(MIN_QUALITY, quality - 0.15);
    }
    return { blob: file, contentType: file.type };
  } finally {
    bitmap.close();
  }
}
