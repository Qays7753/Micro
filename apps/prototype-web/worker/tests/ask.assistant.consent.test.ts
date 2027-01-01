/**
 * أمر «خادم المساعد الذكي وقاعدة بياناته» (31/12/2026) — ذ2: الإذن والحالة.
 *
 * القبول (نص الأمر): موافقة قديمة تصير `outdated`، وبعد الموافقة تصير
 * `granted` ولا تُطلب ثانية. والإلغاء يوقف الطلب التالي فوراً.
 * والقاعدة: المسارات الجديدة تشترط ASK_CONSENT_VERSION، ولصاحب مشروع
 * مانج وحده؛ وتشغيل المفتاح بلا ربط `AI` لا يقول «يعمل».
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  apiGet,
  apiPost,
  rawDb,
  signInAs,
  startWorker,
  type AskAiMock,
  type WorkerInstance,
} from "./harness.ts";
import { askGate, readAskAssistantStatus } from "../application/ask/assistant/gate.ts";
import { aiEnv, identityIdOf, setAskSettings, setupManageProject } from "./askAssistant.helpers.ts";
import { ASK_CONSENT_VERSION } from "../../../../src/domain/ask/conversation.js";

let worker: WorkerInstance;
let aiMock: AskAiMock;

beforeEach(async () => {
  aiMock = { nextResult: null, calls: [] };
  worker = await startWorker({ ai: aiMock });
});

afterEach(async () => {
  await worker.close();
});

/** مشروع مانج حقيقي عبر المسار نفسه، ومعرّفه من القاعدة. */
async function consentRow(
  identityId: string,
): Promise<{ granted_at: number; revoked_at: number | null; consent_version: number } | null> {
  const db = await rawDb(worker);
  return db
    .prepare("SELECT granted_at, revoked_at, consent_version FROM ask_consent WHERE identity_id = ?")
    .bind(identityId)
    .first<{ granted_at: number; revoked_at: number | null; consent_version: number }>();
}

async function status(cookie: string): Promise<{
  enabled: boolean;
  voiceEnabled: boolean;
  consent: string;
  adviceUsed: number;
  adviceLimit: number;
}> {
  const response = await apiGet(worker, cookie, "/api/ask/assistant");
  expect(response.status).toBe(200);
  return (await response.json()) as never;
}

describe("ذ2: الإذن والحالة", () => {
  it("موافقة قديمة تصير outdated، وبعد الموافقة بالنسخة الحالية granted ولا تُطلب ثانية", async () => {
    const owner = await signInAs(worker, { sub: "ask-c-1", email: "ask-c-1@example.test" });
    await setupManageProject(worker, owner.cookieHeader, "الإذن");
    const identityId = await identityIdOf(worker, "ask-c-1@example.test");
    // طلب قديم بلا version: يسجّل 0 — كما كان قبل الأمر.
    const oldGrant = await apiPost(worker, owner.cookieHeader, "/api/ask/consent", {});
    expect(oldGrant.status).toBe(201);
    expect((await consentRow(identityId))?.consent_version).toBe(0);
    const outdated = await status(owner.cookieHeader);
    expect(outdated.consent).toBe("outdated");
    expect(outdated.enabled).toBe(false);
    expect(outdated.voiceEnabled).toBe(false);
    expect(outdated.adviceUsed).toBe(0);
    expect(outdated.adviceLimit).toBe(20);
    // الموافقة بالنسخة الحالية: granted.
    const grant = await apiPost(worker, owner.cookieHeader, "/api/ask/consent", {
      version: ASK_CONSENT_VERSION,
    });
    expect(grant.status).toBe(201);
    expect((await status(owner.cookieHeader)).consent).toBe("granted");
    const first = await consentRow(identityId);
    expect(first?.consent_version).toBe(ASK_CONSENT_VERSION);
    // النسخة نفسها مرة ثانية: لا تحرك granted_at ولا تُطلب ثانية.
    const again = await apiPost(worker, owner.cookieHeader, "/api/ask/consent", {
      version: ASK_CONSENT_VERSION,
    });
    expect(again.status).toBe(201);
    expect((await consentRow(identityId))?.granted_at).toBe(first?.granted_at);
    expect((await status(owner.cookieHeader)).consent).toBe("granted");
    // طلب قديم بعدها لا يخفض النسخة.
    await apiPost(worker, owner.cookieHeader, "/api/ask/consent", {});
    expect((await consentRow(identityId))?.consent_version).toBe(ASK_CONSENT_VERSION);
    // نسخة غير صحيحة: 400 ولا يتغير شيء.
    expect((await apiPost(worker, owner.cookieHeader, "/api/ask/consent", { version: "1" })).status).toBe(
      400,
    );
    expect((await apiPost(worker, owner.cookieHeader, "/api/ask/consent", { version: -1 })).status).toBe(400);
    expect((await consentRow(identityId))?.consent_version).toBe(ASK_CONSENT_VERSION);
    // المسار القديم يرى الموافقة كما كان.
    const legacy = (await (await apiGet(worker, owner.cookieHeader, "/api/ask/status")).json()) as {
      governance: { consent: string };
    };
    expect(legacy.governance.consent).toBe("granted");
  });

  it("الإلغاء يوقف الطلب التالي فوراً: الباب يعيد consent_needed بعد الإلغاء مباشرة", async () => {
    const owner = await signInAs(worker, { sub: "ask-c-2", email: "ask-c-2@example.test" });
    await setupManageProject(worker, owner.cookieHeader, "الإلغاء");
    const identityId = await identityIdOf(worker, "ask-c-2@example.test");
    const db = await rawDb(worker);
    await setAskSettings(db, { assistantEnabled: true, voiceEnabled: true });
    expect((await askGate(db, aiEnv(), identityId, undefined, "assistant")).ok).toBe(false);
    await apiPost(worker, owner.cookieHeader, "/api/ask/consent", { version: ASK_CONSENT_VERSION });
    const open = await askGate(db, aiEnv(), identityId, undefined, "assistant");
    expect(open.ok).toBe(true);
    expect(open.ok && open.projectId).toBeDefined();
    const revoked = await apiPost(worker, owner.cookieHeader, "/api/ask/consent/revoke", {});
    expect(revoked.status).toBe(200);
    const next = await askGate(db, aiEnv(), identityId, undefined, "assistant");
    expect(next).toEqual({ ok: false, reason: "consent_needed" });
    expect((await status(owner.cookieHeader)).consent).toBe("revoked");
    // منح جديد بعد الإلغاء يعيد التشغيل ويحدّث granted_at.
    await apiPost(worker, owner.cookieHeader, "/api/ask/consent", { version: ASK_CONSENT_VERSION });
    expect((await askGate(db, aiEnv(), identityId, undefined, "assistant")).ok).toBe(true);
  });

  it("المسارات الجديدة لصاحب مشروع مانج وحده: بلا مشروع 404، ومشروع غيره 404، ومشروعه يمرّ", async () => {
    const owner = await signInAs(worker, { sub: "ask-c-3", email: "ask-c-3@example.test" });
    const projectId = await setupManageProject(worker, owner.cookieHeader, "الملكية");
    const outsider = await signInAs(worker, { sub: "ask-c-4", email: "ask-c-4@example.test" });
    const db = await rawDb(worker);
    await setAskSettings(db, { assistantEnabled: true });
    await apiPost(worker, owner.cookieHeader, "/api/ask/consent", { version: ASK_CONSENT_VERSION });
    const ownerId = await identityIdOf(worker, "ask-c-3@example.test");
    const outsiderId = await identityIdOf(worker, "ask-c-4@example.test");
    // الطالب بلا مشروع مانج: 404 واحدة، ولا يُطلب منه إذن.
    await expect(askGate(db, aiEnv(), outsiderId, undefined, "assistant")).rejects.toMatchObject({
      status: 404,
    });
    // مشروع غيره ولو كرره في workspaceId: 404 نفسها.
    await expect(
      askGate(db, aiEnv(), ownerId, "00000000-0000-0000-0000-000000000000", "assistant"),
    ).rejects.toMatchObject({
      status: 404,
    });
    const own = await askGate(db, aiEnv(), ownerId, projectId, "assistant");
    expect(own.ok).toBe(true);
    // حالة غير المسجل ترى إذنها فقط (لا بيانات مشروع).
    const outsiderStatus = await status(outsider.cookieHeader);
    expect(outsiderStatus.consent).toBe("never");
    // الحالة بلا ربط AI لا تقول «يعمل» ولو كان المفتاح مفتوحاً.
    const noBinding = await readAskAssistantStatus(db, {}, ownerId, Date.now());
    expect(noBinding.enabled).toBe(false);
    expect(noBinding.voiceEnabled).toBe(false);
    const bound = await readAskAssistantStatus(db, aiEnv(), ownerId, Date.now());
    expect(bound.enabled).toBe(true);
  });
});
