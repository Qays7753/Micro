/**
 * أمر ما قبل الإطلاق 5.2 (SYS-31/02/39): اختبار تشفير حمولة Web Push —
 * aes128gcm وفق RFC 8291 (المبني على ترميز المحتوى المشفر في RFC 8188)
 * بـWebCrypto حصرًا. المتجه الكنوني هو مثال RFC 8291 §5 بقيم ملحقه أ:
 * فك تشفيره بمفتاح الوكيل الخاص يتحقق بوسم GCM (إثبات أن ECDH+HKDF+
 * AES-GCM يطابق المتجه بايت-ببايت)، ثم إعادة تشفير نصه تنتج الجسم
 * نفسه حرفيًا (143 بايتًا: salt||rs=4096||مفتاح الخادم العام||السجل —
 * «Content-Length: 145» في نص المثال سهو معروف والقيم الكنونية في
 * الملحق أ هي المقيسة هنا).
 *
 * لا قيمة مفاتيح إنتاج في أي ملف — متجه RFC المنشور هو مصدر القيم.
 */
import { describe, expect, it } from "vitest";
import { decryptAes128gcm, encryptAes128gcm, payloadFromBase64Url } from "../webPushPayload.ts";

/* متجه RFC 8291 §5/الملحق أ — قيم منشورة (base64url بلا حشو). */
const PT_TEXT = "When I grow up, I want to be a watermelon";
const UA_PUBLIC = payloadFromBase64Url(
  "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
);
const UA_PRIVATE = payloadFromBase64Url("q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94");
const AS_PUBLIC = payloadFromBase64Url(
  "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8",
);
const AS_PRIVATE = payloadFromBase64Url("yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw");
const AUTH_SECRET = payloadFromBase64Url("BTBZMqHH6r4Tts7J_aSIgg");
const SALT = payloadFromBase64Url("DGv6ra1nlYgDCS1FRnbzlw");
const RFC_BODY = payloadFromBase64Url(
  "DGv6ra1nlYgDCS1FRnbzlwAAEAAE_jP0qw3qcZFNtVgj9ztUlI9BMG2SBzLbuaWaUyhkgiAOWXp7e8J" +
    "guhwieZhYCZLpOXMALzASooro8Gu7eOXsD_KX3ltCm7pxU9OkrgyqCR_UJfO0tUFK3YqzehnBu7Bc" +
    "9ctbKi4FYtVYY1ZB7FKBLGyP9C6VzLhr580",
);

function equalBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) return false;
  return true;
}

describe("أمر ما قبل الإطلاق 5.2 — تشفير حمولة aes128gcm (RFC 8291)", () => {
  it("بنية الجسم: 143 بايتًا (salt 16 ثم rs=4096 ثم مفتاح الخادم 65 ثم السجل)", () => {
    expect(RFC_BODY.length).toBe(143);
    expect(RFC_BODY.slice(0, 16)).toEqual(SALT);
    expect(new DataView(RFC_BODY.slice(16, 20).buffer).getUint32(0, false)).toBe(4096);
    expect(RFC_BODY.slice(20, 85)).toEqual(AS_PUBLIC);
  });

  it("متجه §5: فك التشفير يتحقق بوسم GCM ثم إعادة التشفير تنتج الجسم نفسه", async () => {
    const opened = await decryptAes128gcm({
      body: RFC_BODY,
      receiverPrivateKey: UA_PRIVATE,
      receiverPublicKey: UA_PUBLIC,
      authSecret: AUTH_SECRET,
    });
    expect(new TextDecoder().decode(opened)).toBe(PT_TEXT);

    const produced = await encryptAes128gcm({
      plaintext: new TextEncoder().encode(PT_TEXT),
      receiverPublicKey: UA_PUBLIC,
      authSecret: AUTH_SECRET,
      salt: SALT,
      senderPrivateKey: AS_PRIVATE,
      senderPublicKey: AS_PUBLIC,
    });
    expect(equalBytes(produced, RFC_BODY)).toBe(true);
  });

  it("دورة كاملة بمفاتيح المتجه: تشفير ثم فك يرجع النص، وملح آخر جسم مختلف", async () => {
    const message = new TextEncoder().encode(
      '{"title":"تنبيه","body":"جسم","url":"/v2/notifications","tag":"micro"}',
    );
    const bodyA = await encryptAes128gcm({
      plaintext: message,
      receiverPublicKey: UA_PUBLIC,
      authSecret: AUTH_SECRET,
      salt: SALT,
      senderPrivateKey: AS_PRIVATE,
      senderPublicKey: AS_PUBLIC,
    });
    const opened = await decryptAes128gcm({
      body: bodyA,
      receiverPrivateKey: UA_PRIVATE,
      receiverPublicKey: UA_PUBLIC,
      authSecret: AUTH_SECRET,
    });
    expect(equalBytes(opened, message)).toBe(true);

    const bodyB = await encryptAes128gcm({
      plaintext: message,
      receiverPublicKey: UA_PUBLIC,
      authSecret: AUTH_SECRET,
      salt: AUTH_SECRET,
      senderPrivateKey: AS_PRIVATE,
      senderPublicKey: AS_PUBLIC,
    });
    expect(equalBytes(bodyB, bodyA)).toBe(false);
  });
});
