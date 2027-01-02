/**
 * أمر «استرجاع المشروع» (1/1/2027) — البند 5: الأمان. كل حقل في الملف مدخل
 * غير موثوق، والهضم سلامة لا أصالة: هذه الاختبارات تصنع ملفات «بهضم صحيح»
 * (تُعدَّل ثم يُعاد حساب هضمها) كما يفعل من يصنع ملفاً بقصد، وتثبت أن:
 *  - ملفاً بمعرّفات مشروع آخر موجود لا يمس ذلك المشروع ولا يكتب شيئاً؛
 *  - ملفاً بقيد غير متوازن، أو بنص في حقل مبلغ، أو بنص طويل جداً يُرفض قبل
 *    أي كتابة، في المعاينة وفي الاسترجاع؛
 *  - الاسترجاع كله يعمل بدور لا يملك الجداول (صلاحيات دور الإنتاج).
 */
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import { fileSqlUrl, scopedClient } from "./manage.v2.helpers.ts";
import {
  databaseFingerprint,
  downloadedFile,
  ownerWithProject,
  restoreWorker,
  suffix,
  useRestoreDatabase,
  wipeProject,
  withSql,
} from "./project.restore.helpers.ts";
import { digestOfEnvelopeData } from "../application/manage/exportDelete.js";
import {
  RESTORE_TEXT_MAX_UNITS,
  parseRestoreFile,
  RestoreRefused,
} from "../application/manage/restoreTransfer.js";
import { assertRestoreTypes, manageColumnTypes } from "../application/manage/restoreTypes.js";
import { restoreManageProject } from "../application/manage/restoreWrite.js";

let dbUrl = "";

beforeAll(async () => {
  const worker = await startWorker();
  dbUrl = await fileSqlUrl(worker);
  useRestoreDatabase(worker, dbUrl);
});

afterAll(async () => {
  await restoreWorker().close();
});

type Family = Array<Record<string, unknown>>;

/** الملف المنزَّل → عائلاته المستقلة (نسخة) لتُعدَّل ثم يُعاد حساب هضمها. */
function familiesOf(file: Record<string, unknown>): Record<string, Family> {
  const data: Record<string, Family> = {};
  for (const [key, value] of Object.entries(file)) {
    if (Array.isArray(value)) data[key] = structuredClone(value) as Family;
  }
  return data;
}

/** ملف معدَّل بهضم صحيح — كما يصنعه من يقصد الملف (الهضم ليس توقيعاً). */
async function craftedFile(
  file: Record<string, unknown>,
  mutate: (families: Record<string, Family>) => void,
): Promise<string> {
  const families = familiesOf(file);
  mutate(families);
  const digest = await digestOfEnvelopeData({
    project: file.project as Record<string, unknown>,
    ...families,
  } as never);
  return JSON.stringify({ ...file, ...families, digest });
}

async function postRestore(path: "preview" | "", cookie: string, text: string): Promise<Response> {
  return restoreWorker().fetch(`/api/account/mange/restore${path === "" ? "" : `/${path}`}`, {
    method: "POST",
    headers: {
      cookie,
      "content-type": "application/json",
      "x-micro-api": "1",
      "idempotency-key": `restore-${suffix()}`,
    },
    body: text,
  });
}

async function reasonOf(response: Response): Promise<string | undefined> {
  return ((await response.json()) as { error: { details?: { reason?: string } } }).error.details?.reason;
}

describe("استرجاع المشروع — الملف مدخل غير موثوق", () => {
  it("ملف بمعرّفات مشروع آخر موجود: رفض ids_in_use، وذلك المشروع كما هو ولا مشروع للمتصل", async () => {
    const a = await ownerWithProject();
    const file = await downloadedFile(a.cookie);
    const bSub = `restore-ids-${suffix()}`;
    const b = await signInAs(restoreWorker(), { sub: bSub, email: `${bSub}@example.com` });
    // البصمة بعد دخول B: دخوله يكتب صفوف هوية وجلسة لا علاقة لها بالطلب.
    const aBefore = await withSql(sql => databaseFingerprint(sql));
    const response = await postRestore("", b.cookieHeader, JSON.stringify(file));
    expect(response.status).toBe(409);
    expect(await reasonOf(response)).toBe("ids_in_use");
    // مشروع A لم يُمسّ، ولم يُنشأ للمتصل B أي صف مشروع.
    expect(await withSql(sql => databaseFingerprint(sql))).toBe(aBefore);
    const bProjects = await withSql(
      sql => sql`SELECT count(*)::int AS n FROM project p
                 JOIN network_identity i ON i.id = p.owner_account_id WHERE i.email = ${`${bSub}@example.com`}`,
    );
    expect(Number(bProjects[0]!.n)).toBe(0);
  });

  it("ملف صفوفه تحمل معرّف مشروع آخر غير معرّف مشروع الملف، أو تشير إلى صندوق ليس في الملف: رفض file_broken", async () => {
    const owner = await ownerWithProject();
    const file = await downloadedFile(owner.cookie);
    await wipeProject(owner, file);
    const otherProject = crypto.randomUUID();
    const otherBox = crypto.randomUUID();
    const before = await withSql(sql => databaseFingerprint(sql));
    const variants = [
      await craftedFile(file, families => {
        families.operations![0]!.project_id = otherProject;
      }),
      await craftedFile(file, families => {
        families.postings![0]!.ref_id = otherBox;
      }),
    ];
    for (const text of variants) {
      for (const path of ["preview", ""] as const) {
        const response = await postRestore(path, owner.cookie, text);
        expect(response.status, path).toBe(400);
        expect(await reasonOf(response), path).toBe("file_broken");
      }
    }
    expect(await withSql(sql => databaseFingerprint(sql))).toBe(before);
  });

  it("ملف بقيد غير متوازن (حركة مصروف غُيّرت بـ+4000): رفض file_broken ولا كتابة", async () => {
    const owner = await ownerWithProject();
    const file = await downloadedFile(owner.cookie);
    await wipeProject(owner, file);
    // حركة المصروف في قيد المصروف: 5000 → 9000، فمجموع القيد 4000 لا صفر.
    const expensePosting = familiesOf(file).postings!.find(posting => posting.account === "EXP")!;
    expect(expensePosting.delta_minor).toBe(30_000);
    const text = await craftedFile(file, families => {
      const posting = families.postings!.find(p => p.account === "EXP" && p.delta_minor === 30_000)!;
      posting.delta_minor = 34_000;
    });
    await expect(parseRestoreFile(text)).rejects.toMatchObject({ reason: "file_broken" });
    const before = await withSql(sql => databaseFingerprint(sql));
    for (const path of ["preview", ""] as const) {
      const response = await postRestore(path, owner.cookie, text);
      expect(response.status, path).toBe(400);
      expect(await reasonOf(response), path).toBe("file_broken");
    }
    expect(await withSql(sql => databaseFingerprint(sql))).toBe(before);
  });

  it("ملف بنص في حقل مبلغ، أو برقم نصاً، أو بنص طويل جداً: رفض file_broken ولا كتابة", async () => {
    const owner = await ownerWithProject();
    const file = await downloadedFile(owner.cookie);
    await wipeProject(owner, file);
    const before = await withSql(sql => databaseFingerprint(sql));
    const variants = [
      await craftedFile(file, families => {
        families.postings![0]!.delta_minor = "كثير";
      }),
      await craftedFile(file, families => {
        families.operations![0]!.amount_minor = "120000";
      }),
      await craftedFile(file, families => {
        families.operations![0]!.note = "ن".repeat(RESTORE_TEXT_MAX_UNITS + 1);
      }),
      await craftedFile(file, families => {
        families.boxes![0]!.created_on = "ليس تاريخاً";
      }),
    ];
    for (const text of variants) {
      // الفحص الكامل (الأنواع على أعمدة القاعدة) يجري في المسارين؛ فهما الفيصل.
      for (const path of ["preview", ""] as const) {
        const response = await postRestore(path, owner.cookie, text);
        expect(response.status, path).toBe(400);
        expect(await reasonOf(response), path).toBe("file_broken");
      }
    }
    // اسم مشروع خارج قاعدة الاسم (2–80 حرفاً) — حتى بهضم صحيح.
    const data = familiesOf(file);
    const longName: Record<string, unknown> = {
      ...file,
      project: { ...(file.project as Record<string, unknown>), name: "ن".repeat(100) },
      ...data,
    };
    longName.digest = await digestOfEnvelopeData({ project: longName.project, ...data } as never);
    await expect(parseRestoreFile(JSON.stringify(longName))).rejects.toMatchObject({ reason: "file_broken" });
    expect(await withSql(sql => databaseFingerprint(sql))).toBe(before);
  });

  it("رسالة الرفض لا تحمل نصاً من الملف (MNG-LOCAL-05)", async () => {
    const owner = await ownerWithProject();
    const file = await downloadedFile(owner.cookie);
    await wipeProject(owner, file);
    const poison = `POISON-${suffix()}`;
    const text = await craftedFile(file, families => {
      families.postings![0]!.delta_minor = poison;
    });
    const response = await postRestore("preview", owner.cookie, text);
    expect(response.status).toBe(400);
    expect(await response.text()).not.toContain(poison);
  });
});

/** دور بصلاحيات الإنتاج نفسها (نمط اختبارات PR #506): قراءة وكتابة فقط، ولا
 * يملك أي جدولاً. قاعدة الاختبار تعمل بدور المالك، فلا تكشف وحدها ما يحتاج
 * ملكية الجداول. */
async function withAppRole<T>(run: (sql: postgres.Sql) => Promise<T>): Promise<T> {
  const role = `app_role_${suffix()}`;
  const admin = scopedClient(dbUrl);
  await admin.unsafe(`CREATE ROLE ${role} LOGIN PASSWORD '${role}'`);
  await admin.unsafe(`GRANT USAGE ON SCHEMA public TO ${role}`);
  await admin.unsafe(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${role}`);
  const url = new URL(dbUrl);
  url.username = role;
  url.password = role;
  const sql = scopedClient(url.toString());
  try {
    return await run(sql);
  } finally {
    await sql.end();
    await admin.unsafe(`DROP OWNED BY ${role}`);
    await admin.unsafe(`DROP ROLE ${role}`);
    await admin.end();
  }
}

describe("استرجاع المشروع — بدور الإنتاج المحدود", () => {
  it("الاسترجاع كله (فحص ثم كتابة ثم تصدير) ينجح بدور لا يملك الجداول، والرفض يعمل به أيضاً", async () => {
    const owner = await ownerWithProject();
    const file = await downloadedFile(owner.cookie);
    await wipeProject(owner, file);
    const expectedDigest = String(file["digest"]);

    const outcome = await withAppRole(async sql => {
      const parsed = await parseRestoreFile(JSON.stringify(file));
      const types = await manageColumnTypes(sql);
      assertRestoreTypes(parsed, types);
      const result = await restoreManageProject(sql, parsed, types, { ownerAccountId: owner.accountId });
      // والدور نفسه لا يستطيع الاسترجاع مرة أخرى فوق المشروع الممتلئ.
      let refusal: string | null = null;
      try {
        await restoreManageProject(sql, parsed, types, { ownerAccountId: owner.accountId });
      } catch (error) {
        refusal = error instanceof RestoreRefused ? error.reason : String(error);
      }
      return { result, refusal };
    });
    expect(outcome.result.projectId).toBe(owner.projectId);
    expect(outcome.result.counts["operation"]).toBe(2);
    expect(outcome.result.counts["ledger_posting"]).toBeGreaterThan(0);
    // التصدير بعد الاسترجاع من مسار التنزيل الحقيقي: الهضم نفسه. (تصدير
    // النسخة بالدور من خارج العامل يعطي هضماً آخر لأن عميل الاختبار يكتب
    // bigint نصاً؛ الهضم يُقارن على المسار الحقيقي وحده.)
    expect((await downloadedFile(owner.cookie))["digest"]).toBe(expectedDigest);
    expect(outcome.refusal).toBe("project_not_empty");
    // حارسا الإلحاق ما زالا مسلّحين بعد الاسترجاع: تعديل قيد مرفوض حتى للمالك.
    await withSql(async sql => {
      await expect(
        sql`UPDATE ledger_posting SET delta_minor = delta_minor WHERE project_id = ${owner.projectId}`,
      ).rejects.toThrow(/append-only/);
    });
  });
});
