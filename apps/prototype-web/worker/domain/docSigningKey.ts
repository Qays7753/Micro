/**
 * أمر دفعة السيرفر 30/12/2026 (س4 — SYS-08): مفتاح التوقيع المستقل لرابط
 * وثيقة توثيق المورد — دالة واحدة تقرأه من البيئة (بدون قيمة تُطبع أو
 * تُسجَّل أبداً) ودالة HMAC-SHA256 صغيرة فوق crypto.subtle.
 *
 * المدخل: `MARKET_DOC_SIGNING_KEY` (سر اختياري في Cloudflare). إن وُجد
 * فالتوقيع والتحقق به وحده؛ وإن غاب فالطريقة القائمة ويُكتب تحذير واحد
 * بلا أي قيمة (لا المفتاح ولا طوله ولا أي جزء منه).
 */
/** الشكل الذي نقرأ منه المفتاح: أي بيئة تحمل الحقل الاختياري نفسه (Env
 * الخام أو RuntimeEnv الملتف الذي يرى المسارات — DB يُستبدل فيه بـDb). */
interface SigningKeyEnv {
  MARKET_DOC_SIGNING_KEY?: string;
}

let warnedOnce = false;

/** مفتاح التوقيع أو null — والتحذير مرة واحدة عند الغياب. */
export function documentSigningKey(env: SigningKeyEnv | undefined): string | null {
  const key = env?.MARKET_DOC_SIGNING_KEY?.trim();
  if (key === undefined || key.length === 0) {
    if (!warnedOnce) {
      warnedOnce = true;
      console.warn(
        "MARKET_DOC_SIGNING_KEY is not configured — verification document links keep the storage-derived signature; set the secret to rotate the signing key independently.",
      );
    }
    return null;
  }
  return key;
}

/** HMAC-SHA256 (hex) فوق نص بمفتاح نصي — عبر crypto.subtle (WebCrypto). */
export async function hmacSha256Hex(key: string, message: string): Promise<string> {
  const encoder = new TextEncoder();
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    encoder.encode(key) as BufferSource,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const digest = await crypto.subtle.sign("HMAC", cryptoKey, encoder.encode(message));
  return Array.from(new Uint8Array(digest))
    .map(byte => byte.toString(16).padStart(2, "0"))
    .join("");
}
