/**
 * أمر خادم المساعد الذكي (31/12/2026) — ذ9: خادم الصوت.
 *
 * القبول (نص الأمر): بمزوّد وهمي: نجاح بصيغتي audio/webm وaudio/mp4، وملف
 * كبير، ونوع مرفوض، وصمت، ومهلة، وسقف، وصوت مطفأ. ولا أثر للملف أو النص في
 * القاعدة أو السجل. وvoiceEnabled في الحالة صحيح فقط حين يعمل المفتاح وربط
 * AI موجود.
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
import { identityIdOf, setAskSettings, setupManageProject } from "./askAssistant.helpers.ts";
import { ASK_CONSENT_VERSION, ASK_VOICE_MAX_BYTES } from "../../../../src/domain/ask/conversation.js";
import { transcribeAsk } from "../application/ask/assistant/voice.ts";
import { ASK_VOICE_MODEL } from "../application/ask/assistant/models.ts";
import { AskProviderError, runVoiceModel } from "../application/ask/assistant/provider.ts";

let worker: WorkerInstance;
let aiMock: AskAiMock;
let cookie: string;
let projectId: string;
let identityId: string;

const USER_EMAIL = "ask-v-user@example.test";
const SPOKEN = "بعت كيكة بعشرين دينار كاش";

function whisper(text: string, duration: number | null) {
  return duration === null ? { text } : { text, transcription_info: { duration } };
}

async function transcribe(init: {
  bytes?: Uint8Array;
  type?: string | null;
  withCookie?: boolean;
}): Promise<Response> {
  return worker.fetch("/api/ask/transcribe", {
    method: "POST",
    headers: {
      ...(init.type === null ? {} : { "content-type": init.type ?? "audio/webm" }),
      origin: worker.origin,
      "x-micro-api": "1",
      ...(init.withCookie === false ? {} : { cookie }),
    },
    body: init.bytes ?? new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]),
  });
}

async function counters(): Promise<{ question: number; understand: number; voice: number }> {
  const row = await (
    await rawDb(worker)
  )
    .prepare(
      "SELECT question_count, understand_count, voice_count FROM ask_daily_usage WHERE identity_id = ?",
    )
    .bind(identityId)
    .first<{ question_count: number; understand_count: number; voice_count: number }>();
  return {
    question: Number(row?.question_count ?? 0),
    understand: Number(row?.understand_count ?? 0),
    voice: Number(row?.voice_count ?? 0),
  };
}

async function callLog(): Promise<Array<Record<string, unknown>>> {
  const rows = await (
    await rawDb(worker)
  )
    .prepare("SELECT task, model, outcome, neurons, duration_ms FROM ask_call_log ORDER BY called_at")
    .all<Record<string, unknown>>();
  return rows.results;
}

beforeEach(async () => {
  aiMock = { nextResult: whisper(SPOKEN, 30), calls: [] };
  worker = await startWorker({ ai: aiMock });
  const user = await signInAs(worker, { sub: "ask-v-user", email: USER_EMAIL });
  cookie = user.cookieHeader;
  projectId = await setupManageProject(worker, cookie, "الصوت");
  identityId = await identityIdOf(worker, USER_EMAIL);
  await setAskSettings(await rawDb(worker), { assistantEnabled: true, voiceEnabled: true });
  expect((await apiPost(worker, cookie, "/api/ask/consent", { version: ASK_CONSENT_VERSION })).status).toBe(
    201,
  );
}, 60_000);

afterEach(async () => {
  await worker.close();
});

describe("ذ9: نجاح الصوت", () => {
  it("audio/webm وaudio/mp4: النص والمدة، وطلب المزوّد بشكل whisper المحدد، والصوت لا يُحسب من العشرين", async () => {
    const bytes = new Uint8Array(2048).map((_, index) => (index * 7) % 256);
    for (const type of ["audio/webm;codecs=opus", "audio/mp4"]) {
      aiMock.nextResult = whisper(SPOKEN, 30);
      const response = await transcribe({ bytes, type });
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ status: "ok", text: SPOKEN, seconds: 30 });
    }
    expect(aiMock.calls).toHaveLength(2);
    const inputs = aiMock.calls[0]!.inputs as Record<string, unknown>;
    // المفاتيح كما في الأمر حصراً وبترتيبها.
    expect(Object.keys(inputs)).toEqual([
      "audio",
      "task",
      "language",
      "vad_filter",
      "condition_on_previous_text",
      "initial_prompt",
    ]);
    expect(inputs.task).toBe("transcribe");
    expect(inputs.language).toBe("ar");
    expect(inputs.vad_filter).toBe(true);
    expect(inputs.condition_on_previous_text).toBe(false);
    // الصوت نفسه وصل base64 (2048 بايتاً → 2732 حرفاً: 2048 / 3 × 4).
    expect(inputs.audio).toHaveLength(2732);
    expect(typeof inputs.initial_prompt).toBe("string");
    const prompt = String(inputs.initial_prompt);
    expect(prompt).toContain("مصاري");
    expect(prompt).toContain("كاش");
    // كلمات مالية من المعجم بلا أرقام ولا أسماء أشخاص ولا أسماء مشروع.
    expect(prompt).not.toMatch(/\d/);
    expect(prompt.length).toBeLessThan(400);
    expect(aiMock.calls[0]!.model).toBe("@cf/openai/whisper-large-v3-turbo");
    // الاستهلاك بالمدة الفعلية: 30 ثانية × 46.6 / 60 = 23.3 → 24 Neurons (سقف لأعلى).
    // والصوت لا يُحسب من العشرين: عدّاد الأسئلة صفر وعدّاد الصوت 2.
    expect(await counters()).toEqual({ question: 0, understand: 0, voice: 2 });
    const log = await callLog();
    expect(log.map(row => [row.task, row.outcome, row.neurons])).toEqual([
      ["voice", "ok", 24],
      ["voice", "ok", 24],
    ]);
    const usage = await (
      await rawDb(worker)
    )
      .prepare("SELECT neurons_used, neurons_reserved FROM ask_usage_total")
      .first<{ neurons_used: number; neurons_reserved: number }>();
    // حُجز 47 (دقيقة كاملة) لكل نداء ثم صُحِّح إلى 24: المستهلَك 24 + 24 = 48،
    // والحجز المفتوح صفر بعد التصحيح.
    expect(Number(usage?.neurons_used)).toBe(48);
    expect(Number(usage?.neurons_reserved)).toBe(0);
  });

  it("بلا مدة في الجواب: تُحسب ستون ثانية (47 Neurons)", async () => {
    aiMock.nextResult = whisper("كم الربح", null);
    const response = await transcribe({});
    expect(await response.json()).toEqual({ status: "ok", text: "كم الربح", seconds: 60 });
    expect((await callLog())[0]!.neurons).toBe(47);
  });

  it("أطول من ستين ثانية: too_long بلا نص، والاستهلاك بالمدة الفعلية (90 ثانية → 70)", async () => {
    aiMock.nextResult = whisper(SPOKEN, 90);
    const response = await transcribe({});
    const body = (await response.json()) as Record<string, unknown>;
    expect(body).toEqual({ status: "too_long" });
    expect(JSON.stringify(body)).not.toContain(SPOKEN);
    // 90 × 46.6 / 60 = 69.9 → 70.
    expect((await callLog())[0]!.neurons).toBe(70);
  });

  it("صمت أو نص فارغ: no_speech", async () => {
    for (const result of [whisper("", 12), whisper("   ", 12), { text: "", transcription_info: {} }]) {
      aiMock.nextResult = result;
      expect(await (await transcribe({})).json()).toEqual({ status: "no_speech" });
    }
  });
});

describe("ذ9: الرفض والحدود", () => {
  it("ملف كبير: 400 body_too_large قبل أي اتصال بالمزوّد وبلا عدّاد", async () => {
    const response = await transcribe({ bytes: new Uint8Array(ASK_VOICE_MAX_BYTES + 1) });
    expect(response.status).toBe(400);
    expect(
      ((await response.json()) as { error: { details: { reason: string; maxBytes: number } } }).error.details,
    ).toEqual({
      reason: "body_too_large",
      maxBytes: ASK_VOICE_MAX_BYTES,
    });
    expect(aiMock.calls).toHaveLength(0);
    expect(await counters()).toEqual({ question: 0, understand: 0, voice: 0 });
  });

  it("نوع مرفوض أو جسم فارغ: 415 و400، بلا اتصال بالمزوّد", async () => {
    for (const type of ["audio/mpeg", "application/json", "video/webm"]) {
      const response = await transcribe({ type });
      expect(response.status).toBe(415);
      expect(((await response.json()) as { error: { code: string } }).error.code).toBe(
        "unsupported_media_type",
      );
    }
    const noType = await transcribe({ type: null });
    expect(noType.status).toBe(415);
    const empty = await transcribe({ bytes: new Uint8Array(0) });
    expect(empty.status).toBe(400);
    expect(aiMock.calls).toHaveLength(0);
  });

  it("مهلة المزوّد: unavailable/timeout، والعدّاد اليومي للصوت يُحرَّر والاستهلاك يُحسب بالتقدير", async () => {
    // ربط لا يجيب أبداً: سباق المهلة يرمي timeout (مهلة قصيرة للاختبار فقط).
    const hanging = { fetch: () => new Promise<Response>(() => {}) };
    await expect(
      runVoiceModel(hanging as never, {
        model: ASK_VOICE_MODEL,
        audio: "AAAA",
        initialPrompt: "",
        limits: { timeoutMs: 40 },
      }),
    ).rejects.toMatchObject({ kind: "timeout" });
    // وعلى مستوى المسار: المهلة سبب معروف، والعدّاد يُحرَّر، والاستهلاك بالتقدير.
    const db = await rawDb(worker);
    const timedOut = await transcribeAsk(
      db,
      {
        AI: {
          fetch: async () => {
            throw new AskProviderError("timeout");
          },
        } as never,
      },
      identityId,
      new Uint8Array(8),
      Date.now(),
    );
    expect(timedOut).toEqual({ status: "unavailable", reason: "timeout" });
    expect(await counters()).toEqual({ question: 0, understand: 0, voice: 0 });
    const log = await callLog();
    expect(log.map(row => [row.outcome, row.neurons])).toEqual([["timeout", 47]]);
  });

  it("الحجز يتبع حجم الملف: ملف كبير يحجز أكثر من دقيقة فسقف لا يسعه يرفض بلا نداء", async () => {
    await setAskSettings(await rawDb(worker), { dailyNeuronsCap: 100, voiceEnabled: true });
    // 300,000 بايت = ثلاث دقائق محجوزة = 3 × 47 = 141 > السقف 100: لا نداء ولا عدّاد.
    const big = await transcribe({ bytes: new Uint8Array(300_000) });
    expect(await big.json()).toEqual({ status: "unavailable", reason: "capacity" });
    expect(aiMock.calls).toHaveLength(0);
    expect(await counters()).toEqual({ question: 0, understand: 0, voice: 0 });
    // الملف الصغير: دقيقة محجوزة (47) ≤ 100، والاستهلاك بالمدة الفعلية 30 ثانية:
    // 46.6 × 30 ÷ 60 = 23.3 وبالزيادة إلى صحيح 24.
    expect((await (await transcribe({})).json()).status).toBe("ok");
    expect((await callLog()).map(row => [row.outcome, row.neurons])).toEqual([["ok", 24]]);
  });

  it("سقف الحساب: unavailable/capacity بلا نداء، والرفع يعيد العمل في الطلب التالي", async () => {
    await setAskSettings(await rawDb(worker), { dailyNeuronsCap: 10, voiceEnabled: true });
    // حد الصوت 100% من السقف = 10، والتقدير 47.
    expect(await (await transcribe({})).json()).toEqual({ status: "unavailable", reason: "capacity" });
    expect(aiMock.calls).toHaveLength(0);
    expect(await counters()).toEqual({ question: 0, understand: 0, voice: 0 });
    await setAskSettings(await rawDb(worker), { dailyNeuronsCap: 9000, voiceEnabled: true });
    expect((await (await transcribe({})).json()).status).toBe("ok");
  });

  it("صوت مطفأ: unavailable/off وعدّاد الفهم لا يُمس؛ وبلا إذن: consent_needed", async () => {
    await setAskSettings(await rawDb(worker), { voiceEnabled: false });
    expect(await (await transcribe({})).json()).toEqual({ status: "unavailable", reason: "off" });
    expect(aiMock.calls).toHaveLength(0);
    await setAskSettings(await rawDb(worker), { voiceEnabled: true });
    await apiPost(worker, cookie, "/api/ask/consent/revoke", {});
    expect(await (await transcribe({})).json()).toEqual({ status: "unavailable", reason: "consent_needed" });
    expect(aiMock.calls).toHaveLength(0);
  });

  it("حد المستخدم اليومي للصوت (60): الطلب التالي daily_limit، ولا يُمس عدّاد الأسئلة", async () => {
    // طلب حقيقي أولاً ينشئ صف نافذة اليوم (voice_count = 1).
    expect((await (await transcribe({})).json()).status).toBe("ok");
    const db = await rawDb(worker);
    await db
      .prepare("UPDATE ask_daily_usage SET voice_count = 60, question_count = 7 WHERE identity_id = ?")
      .bind(identityId)
      .run();
    expect(await (await transcribe({})).json()).toEqual({ status: "unavailable", reason: "daily_limit" });
    expect(aiMock.calls).toHaveLength(1);
    expect(await counters()).toEqual({ question: 7, understand: 0, voice: 60 });
  });

  it("حساب بلا مشروع مانج: 404", async () => {
    const stranger = await signInAs(worker, { sub: "ask-v-stranger", email: "ask-v-stranger@example.test" });
    const response = await worker.fetch("/api/ask/transcribe", {
      method: "POST",
      headers: {
        "content-type": "audio/webm",
        origin: worker.origin,
        "x-micro-api": "1",
        cookie: stranger.cookieHeader,
      },
      body: new Uint8Array([1, 2, 3]),
    });
    expect(response.status).toBe(404);
  });
});

describe("ذ9: لا أثر للملف ولا النص", () => {
  it("لا نص ولا صوت في القاعدة ولا في سجل التدقيق: سجل الطلبات أعداد ومهام فقط", async () => {
    const bytes = new Uint8Array(4096).map((_, index) => (index * 13) % 256);
    await transcribe({ bytes });
    const db = await rawDb(worker);
    const base64 = Buffer.from(bytes).toString("base64");
    const markers = [
      SPOKEN,
      "بعت كيكة",
      base64.slice(0, 64),
      Buffer.from(bytes.subarray(0, 64)).toString("latin1"),
    ];
    const tables = [
      "ask_call_log",
      "ask_usage_total",
      "ask_daily_usage",
      "ask_memory",
      "ask_improvement_question",
      "network_audit_event",
      "network_notification",
    ];
    for (const table of tables) {
      const rows = await db.prepare(`SELECT * FROM ${table}`).all<Record<string, unknown>>();
      const text = JSON.stringify(rows.results);
      for (const marker of markers) expect(text).not.toContain(marker);
    }
    const log = (await callLog())[0]!;
    expect(Object.keys(log).sort()).toEqual(["duration_ms", "model", "neurons", "outcome", "task"]);
  });

  it("voiceEnabled في الحالة صحيح فقط حين يعمل المفتاح وربط AI موجود", async () => {
    const status = async (): Promise<{ enabled: boolean; voiceEnabled: boolean }> =>
      (await (await apiGet(worker, cookie, "/api/ask/assistant")).json()) as never;
    // المفتاحان يعملان ومعهما ربط: صحيح.
    expect((await status()).voiceEnabled).toBe(true);
    // مفتاح الصوت مطفأ: خطأ.
    await setAskSettings(await rawDb(worker), { voiceEnabled: false });
    expect((await status()).voiceEnabled).toBe(false);
    // مفتاح الصوت يعمل وربط AI غائب (عامل بلا ربط): خطأ.
    const unbound = await startWorker();
    try {
      const stranger = await signInAs(unbound, { sub: "ask-v-unbound", email: "ask-v-unbound@example.test" });
      await setupManageProject(unbound, stranger.cookieHeader, "بلا ربط");
      const db = await rawDb(unbound);
      await db
        .prepare(
          "INSERT INTO ask_settings (id, voice_enabled) VALUES (1, true) ON CONFLICT (id) DO UPDATE SET voice_enabled = true",
        )
        .run();
      const body = (await (await apiGet(unbound, stranger.cookieHeader, "/api/ask/assistant")).json()) as {
        voiceEnabled: boolean;
      };
      expect(body.voiceEnabled).toBe(false);
    } finally {
      await unbound.close();
    }
    void projectId;
  });
});
