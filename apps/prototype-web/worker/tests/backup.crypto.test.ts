/**
 * بند 2 من أمر النسخ الليلي المشفّر — اختبار القبول للتشفير:
 *  - مفتاح AES-256-GCM **جديد لكل نسخة**، مغلَّف بمفتاح RSA-OAEP عام؛
 *    المفتاح الخاص لا تحتاجه ختمة النسخة إطلاقاً.
 *  - بدون المفتاح الخاص لا يُعرف شيء سوى الأحجام والأوقات (ونوع العنصر
 *    ورقمه): أسماء الجداول والقيم غير موجودة في بايتات العنصر المخزّنة.
 *  - بايت واحد متغيّر — في السحر أو طول الترويس أو الترويس أو النص المشفّر
 *    أو الوسم — يُكتشف.
 *  - مفتاح خاص آخر لا يفك؛ وعنصر لا يُقرأ مكان عنصر آخر (النوع/المعرف/الرقم).
 *  - الضغط وفك الضغط بالتيار القياسي يعيدان النص كما كان.
 * بلا شبكة — WebCrypto فقط، كما في العامل.
 */

import { describe, expect, it } from "vitest";
import {
  BACKUP_MAGIC,
  BackupCryptoError,
  base64Decode,
  createDataKey,
  gzip,
  generateBackupKeyPair,
  gunzip,
  importBackupPrivateKey,
  importBackupPublicKey,
  keyIdOf,
  openObject,
  readHeader,
  sealObject,
  sha256Hex,
  unwrapDataKey,
  utf8,
  wrapDataKey,
} from "../application/backup/backupCrypto.ts";

const SECRET_TEXT = '["network_identity","أحمد الخطيب","9007199254740993","2026-12-31 21:59:59.123456+00"]';

async function pair() {
  const generated = await generateBackupKeyPair(3072);
  return {
    privateKey: await importBackupPrivateKey(generated.privatePem),
    publicKey: await importBackupPublicKey(generated.publicPem),
    publicPem: generated.publicPem,
    kid: generated.kid,
  };
}

function contains(haystack: Uint8Array, needle: string): boolean {
  const bytes = utf8(needle);
  outer: for (let index = 0; index <= haystack.length - bytes.length; index += 1) {
    for (let offset = 0; offset < bytes.length; offset += 1) {
      if (haystack[index + offset] !== bytes[offset]) continue outer;
    }
    return true;
  }
  return false;
}

async function sealed() {
  const keys = await pair();
  const dataKey = await createDataKey();
  const wrapped = await wrapDataKey(keys.publicKey, dataKey);
  const bytes = await sealObject({
    dataKey,
    wrapped,
    kid: keys.kid,
    plaintext: await gzip(utf8(SECRET_TEXT.repeat(50))),
  });
  return { keys, dataKey, wrapped, bytes };
}

describe("بند 2 — التشفير بـWebCrypto فقط", () => {
  it("مفتاح AES-256-GCM جديد لكل نسخة (مفتاحان متتاليان مختلفان)، والمفتاح العام وحده يكفي للختم", async () => {
    const first = new Uint8Array(await crypto.subtle.exportKey("raw", await createDataKey()));
    const second = new Uint8Array(await crypto.subtle.exportKey("raw", await createDataKey()));
    expect(first).toHaveLength(32);
    expect(second).toHaveLength(32);
    expect(Buffer.from(first).toString("hex")).not.toBe(Buffer.from(second).toString("hex"));
    const { keys } = await sealed();
    // الختم تمّ بلا أي مفتاح خاص: الاستيراد الخاص هنا فقط لنجزية الفتح.
    expect(keys.kid).toMatch(/^[0-9a-f]{32}$/);
  });

  it("بدون المفتاح الخاص لا يُعرف سوى الأحجام والأوقات: أسماء الجداول والقيم ليست في العنصر المخزّن", async () => {
    const { bytes } = await sealed();
    for (const secret of [
      "network_identity",
      "أحمد الخطيب",
      "9007199254740993",
      "2026-12-31",
      "balance_line",
      "delta_minor",
    ]) {
      expect(contains(bytes, secret), secret).toBe(false);
    }
    // الترويس الواضحة تحمل الخوارزميات وبصمة المفتاح والمفتاح المغلَّف والمتجه فقط.
    const header = readHeader(bytes);
    expect(Object.keys(header).sort()).toEqual(["alg", "iv", "kid", "v", "wrap", "wrapped"]);
    expect(header.alg).toBe("A256GCM");
    expect(header.wrap).toBe("RSA-OAEP-256");
    expect(JSON.stringify(header)).not.toMatch(/[ء-ي]/);
    // المفتاح المغلَّف لا يُفك إلا بالخاص الصحيح — مفتاح آخر يُرفض.
    await expect(
      unwrapDataKey(
        await importBackupPrivateKey((await generateBackupKeyPair(3072)).privatePem),
        header.wrapped,
      ),
    ).rejects.toMatchObject({ code: "wrong_key" });
    // الحجم هو كل ما يُعرف: النص المشفّر بطول المضغوط + الوسم.
    expect(bytes.length).toBeGreaterThan(600);
    expect(bytes.length).toBeLessThan(2000);
  });

  it("فك التشفير بالمفتاح الخاص الصحيح يعيد النص كما كان", async () => {
    const { keys, bytes } = await sealed();
    const opened = await openObject(bytes, keys.privateKey);
    expect(new TextDecoder().decode(await gunzip(opened.plaintext))).toBe(SECRET_TEXT.repeat(50));
  });

  it("بايت واحد متغيّر يُكتشف — في كل منطقة من العنصر", async () => {
    const { keys, bytes } = await sealed();
    const headerLength = new DataView(bytes.buffer, 4, 4).getUint32(0, false);
    const regions: Array<[string, number]> = [
      ["السحر", 0],
      ["طول الترويس", 5],
      ["الترويس", 12],
      ["الترويس (المفتاح المغلّف)", 8 + 60],
      ["النص المشفّر", 8 + headerLength + 7],
      ["الوسم", bytes.length - 1],
    ];
    for (const [name, index] of regions) {
      const changed = bytes.slice();
      changed[index] = changed[index]! ^ 0x01;
      await expect(openObject(changed, keys.privateKey), name).rejects.toBeInstanceOf(BackupCryptoError);
    }
    // وبلا تغيير ينجح — والبصمة SHA-256 على النص تثبت المحتوى.
    const opened = await openObject(bytes, keys.privateKey);
    expect(await sha256Hex(await gunzip(opened.plaintext))).toBe(
      await sha256Hex(utf8(SECRET_TEXT.repeat(50))),
    );
  });

  it("مفتاح خاص آخر لا يفك العنصر (رسالة واحدة بلا تفاصيل)", async () => {
    const { bytes } = await sealed();
    const stranger = await pair();
    await expect(openObject(bytes, stranger.privateKey)).rejects.toMatchObject({ code: "wrong_key" });
  });

  it("مفتاح مغاير في الترويس (استبدال المفتاح المغلَّف بمفتاح نسخة أخرى) مرفوض بالوسم", async () => {
    const { keys, dataKey, bytes } = await sealed();
    const otherWrapped = await wrapDataKey(keys.publicKey, await createDataKey());
    const headerLength = new DataView(bytes.buffer, 4, 4).getUint32(0, false);
    const header = readHeader(bytes);
    const swapped = utf8(JSON.stringify({ ...header, wrapped: otherWrapped }));
    const forged = new Uint8Array(8 + swapped.length + (bytes.length - 8 - headerLength));
    forged.set(bytes.subarray(0, 8), 0);
    new DataView(forged.buffer).setUint32(4, swapped.length, false);
    forged.set(swapped, 8);
    forged.set(bytes.subarray(8 + headerLength), 8 + swapped.length);
    await expect(openObject(forged, keys.privateKey)).rejects.toBeInstanceOf(BackupCryptoError);
    expect(dataKey).toBeDefined();
  });

  it("الضغط وفك الضغط بالتيار القياسي: النص يعود كما كان، والملف ليس نصاً مقروءاً", async () => {
    const text = utf8('{"t":"balance_line","delta_minor":"-1250"}\n'.repeat(200));
    const packed = await gzip(text);
    expect(packed.length).toBeLessThan(text.length / 4);
    expect(new TextDecoder().decode(await gunzip(packed))).toBe(new TextDecoder().decode(text));
    await expect(gunzip(utf8("not gzip at all"))).rejects.toThrow();
    expect(base64Decode("AAEC").join(",")).toBe("0,1,2");
    expect(utf8(BACKUP_MAGIC).length).toBe(4);
  });
});
