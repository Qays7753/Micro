/**
 * بند 2 — اختبار سكربت توليد الزوج (scripts/backup-keygen.mjs) على آلة
 * الشخص، بـNode نفسه الذي يشغّل الاختبار:
 *  1) ينشئ الزوج: المفتاح الخاص في الملف المختار فقط بصلاحية 0600، ولا
 *     يظهر على الشاشة ولا في ملف .pub؛ والمفتاح العام يُطبع ويُكتب بجواره.
 *  2) يرفض الكتابة فوق ملف موجود (الكود 1) ولا يغيّره.
 *  3) --fingerprint يطبع البصمة نفسها التي طُبعت عند التوليد.
 *  4) الزوج الناتج يعمل فعلاً: ما يُغلَّف بالعام يُفك بالخاص (WebCrypto).
 *  5) بلا --out يطبع الاستعمال (الكود 2) ولا ينشئ شيئاً.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  importBackupPrivateKey,
  importBackupPublicKey,
  keyIdOf,
  unwrapDataKey,
  wrapDataKey,
} from "../worker/application/backup/backupCrypto.ts";

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), "backup-keygen.mjs");
let dir;

function run(args) {
  const result = spawnSync(process.execPath, [script, ...args], { encoding: "utf8" });
  return { code: result.status, stdout: result.stdout, stderr: result.stderr };
}

describe("بند 2 — سكربت توليد زوج مفاتيح النسخ", () => {
  beforeAll(() => {
    dir = mkdtempSync(path.join(os.tmpdir(), "micro-keygen-"));
  });
  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("ينشئ الزوج: الخاص في الملف المختار فقط بصلاحية 0600، والعام على الشاشة وفي .pub", () => {
    const out = path.join(dir, "owner-only", "backup-private.pem");
    const result = run(["--out", out, "--bits", "3072"]);
    expect(result.code, result.stderr).toBe(0);
    expect(result.stdout).toContain("-----BEGIN PUBLIC KEY-----");
    expect(result.stdout).toContain("-----END PUBLIC KEY-----");
    expect(result.stdout).not.toContain("PRIVATE KEY");
    expect(existsSync(out)).toBe(true);
    // 0600: مالكه وحده يقرأه ويكتبه.
    expect(statSync(out).mode & 0o777).toBe(0o600);
    const privatePem = readFileSync(out, "utf8");
    expect(privatePem).toMatch(/^-----BEGIN [A-Z ]+KEY-----\n[=/A-Za-z0-9+\n]+=*-----END [A-Z ]+KEY-----\n$/);
    expect(privatePem).not.toContain("PUBLIC");
    expect(existsSync(`${out}.pub`)).toBe(true);
    const publicPem = readFileSync(`${out}.pub`, "utf8");
    expect(publicPem).not.toContain("PRIVATE KEY");
    expect(result.stdout).toContain(publicPem.trim());
    expect(result.stdout).toMatch(/kid\): [0-9a-f]{32}/);
    expect(result.stdout).toContain("BACKUP_PUBLIC_KEY");
  });

  it("يرفض الكتابة فوق ملف موجود ولا يغيّره", () => {
    const out = path.join(dir, "existing.pem");
    const first = run(["--out", out, "--bits", "3072"]);
    expect(first.code).toBe(0);
    const before = readFileSync(out, "utf8");
    const second = run(["--out", out, "--bits", "3072"]);
    expect(second.code).toBe(1);
    expect(second.stderr).toContain(" موجود");
    expect(readFileSync(out, "utf8")).toBe(before);
    expect(second.stdout).not.toContain("BEGIN");
  });

  it("--fingerprint يطبع بصمة المفتاح العام نفسها", async () => {
    const out = path.join(dir, "fp.pem");
    const generated = run(["--out", out, "--bits", "3072"]);
    const kid = /kid\): ([0-9a-f]{32})/.exec(generated.stdout)?.[1];
    expect(kid).toBeDefined();
    const printed = run(["--fingerprint", `${out}.pub`]);
    expect(printed.code).toBe(0);
    expect(printed.stdout).toContain(kid);
  });

  it("الزوج يعمل: ما يُغلَّف بالعام يُفك بالخاص فقط", async () => {
    const out = path.join(dir, "works.pem");
    expect(run(["--out", out, "--bits", "3072"]).code).toBe(0);
    const publicKey = await importBackupPublicKey(readFileSync(`${out}.pub`, "utf8"));
    const privateKey = await importBackupPrivateKey(readFileSync(out, "utf8"));
    expect(await keyIdOf(publicKey)).toMatch(/^[0-9a-f]{32}$/);
    const dataKey = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, [
      "encrypt",
      "decrypt",
    ]);
    const wrapped = await wrapDataKey(publicKey, dataKey);
    const unwrapped = await unwrapDataKey(privateKey, wrapped);
    expect(new Uint8Array(await crypto.subtle.exportKey("raw", unwrapped))).toEqual(
      new Uint8Array(await crypto.subtle.exportKey("raw", dataKey)),
    );
  });

  it("بلا --out يطبع الاستعمال ولا ينشئ شيئاً", () => {
    const result = run([]);
    expect(result.code).toBe(2);
    expect(result.stderr).toContain("--out");
    expect(existsSync(path.join(dir, "undefined"))).toBe(false);
  });
});
