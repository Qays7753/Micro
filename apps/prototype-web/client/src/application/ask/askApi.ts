/**
 * شبكة «اسأل مايكرو» (أمر الشاشة 31/12/2026 — ح2): كل نداء إلى مسارات
 * /api/ask/* يمرّ من هنا، ولا يفتح أي مكوّن ولا صفحة طلبًا بنفسه.
 *
 * عامل رفيع فوق باب الشبكة المشترك: يبني الجسم ويعيد الشكل المعتمد في
 * العقد المشترك؛ بلا منطق أعمال ولا حساب. الأخطاء تعاد كما هي (ApiError
 * برمزه، أو TypeError عند انقطاع الاتصال) ويصنّفها من يستدعيها.
 */
import { apiFetch, apiUpload, newIdempotencyKey, ApiError } from "@/application/network";
import type {
  AskAssistantStatus,
  AskDraftCheckResponse,
  AskExplainBody,
  AskExplainResponse,
  AskFiguresBody,
  AskFiguresResponse,
  AskMemoryLine,
  AskNamesResponse,
  AskOperationDraft,
  AskTranscribeResponse,
  AskUnderstandBody,
  AskUnderstandResponse,
} from "@micro-domain/ask/index.js";

export { ApiError };

export interface AskApi {
  getNames(): Promise<AskNamesResponse>;
  getAssistant(): Promise<AskAssistantStatus>;
  /** الجسم `{ version }`؛ النسخة الحالية لنص الإذن. */
  grantConsent(version: number): Promise<void>;
  revokeConsent(): Promise<void>;
  postFigures(requests: AskFiguresBody["requests"]): Promise<AskFiguresResponse>;
  checkDrafts(operations: AskOperationDraft[]): Promise<AskDraftCheckResponse>;
  understand(body: AskUnderstandBody): Promise<AskUnderstandResponse>;
  explain(body: AskExplainBody): Promise<AskExplainResponse>;
  listMemory(): Promise<AskMemoryLine[]>;
  /** يعيد { ok, duplicate }: المعرّف نفسه مرة ثانية لا يضيف سطراً. المعرّف يُولَّد هنا. */
  addMemory(text: string): Promise<{ ok: boolean; duplicate: boolean }>;
  deleteMemory(id: string): Promise<void>;
  /** الجسم `{ id, text }`؛ المعرّف يُولَّد هنا (`imp-<uuid>`). */
  sendImprovement(text: string): Promise<void>;
  transcribe(audio: Blob): Promise<AskTranscribeResponse>;
}

export const askApi: AskApi = {
  getNames: () => apiFetch<AskNamesResponse>("/api/ask/names"),

  getAssistant: () => apiFetch<AskAssistantStatus>("/api/ask/assistant"),

  grantConsent: version =>
    apiFetch<void>("/api/ask/consent", { method: "POST", body: JSON.stringify({ version }) }),

  revokeConsent: () =>
    apiFetch<void>("/api/ask/consent/revoke", { method: "POST", body: JSON.stringify({}) }),

  postFigures: requests =>
    apiFetch<AskFiguresResponse>("/api/ask/figures", {
      method: "POST",
      body: JSON.stringify({ requests } satisfies AskFiguresBody),
    }),

  checkDrafts: operations =>
    apiFetch<AskDraftCheckResponse>("/api/ask/draft-check", {
      method: "POST",
      body: JSON.stringify({ operations }),
    }),

  understand: body =>
    apiFetch<AskUnderstandResponse>("/api/ask/understand", { method: "POST", body: JSON.stringify(body) }),

  explain: body =>
    apiFetch<AskExplainResponse>(
      "/api/ask/explain",
      { method: "POST", body: JSON.stringify(body) },
      { idempotencyKey: newIdempotencyKey() },
    ),

  listMemory: async () => (await apiFetch<{ lines: AskMemoryLine[] }>("/api/ask/memory")).lines,

  /* معرّف السطر UUID خام كما يقبل الخادم؛ بلا مولّد UUID لا يُرسل طلب يُرفض. */
  addMemory: async text => {
    const id = memoryLineId();
    return apiFetch<{ ok: boolean; duplicate: boolean }>(
      "/api/ask/memory",
      { method: "POST", body: JSON.stringify({ id, text }) },
      { idempotencyKey: newIdempotencyKey() },
    );
  },

  deleteMemory: id => apiFetch<void>(`/api/ask/memory?id=${encodeURIComponent(id)}`, { method: "DELETE" }),

  sendImprovement: text =>
    apiFetch<void>("/api/ask/improve", {
      method: "POST",
      body: JSON.stringify({ id: `imp-${newIdempotencyKey()}`, text }),
    }),

  /* الجسم ملف الصوت نفسه بنوعه (audio/webm أو audio/mp4) لا JSON — رفع خام. */
  transcribe: audio => apiUpload<AskTranscribeResponse>("/api/ask/transcribe", audio),
};

function memoryLineId(): string {
  const make = globalThis.crypto?.randomUUID?.bind(globalThis.crypto);
  if (!make) throw new TypeError("crypto.randomUUID unavailable");
  return make().toLowerCase();
}

/** انقطاع الاتصال: فشل fetch نفسه أو خطأ شبكة موحّد بلا حالة. */
export function isOfflineError(error: unknown): boolean {
  return error instanceof TypeError || (error instanceof ApiError && error.status === 0);
}

/** 404 «لا مشروع مالي بعد» — الشكل نفسه الذي يعيده باب المشروع في الخادم. */
export function isNoProjectError(error: unknown): boolean {
  if (!(error instanceof ApiError) || error.status !== 404) return false;
  const details = error.details as { surface?: unknown } | null | undefined;
  return details !== null && typeof details === "object" && details.surface === "manage_v2_project";
}

/** 401: انتهت الجلسة — الصفحة تخبر مزوّد الجلسة ليُظهر بوابة الدخول. */
export function isSignedOutError(error: unknown): boolean {
  return error instanceof ApiError && error.status === 401;
}
