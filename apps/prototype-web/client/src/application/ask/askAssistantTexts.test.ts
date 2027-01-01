/**
 * ح5 (أمر «شاشة اسأل مايكرو» 31/12/2026 — DOC-079/WS-277): نصوص المساعد الذكي.
 *
 * القبول: بطاقة الإذن (القسم 6) والذاكرة (القسم 7) حرفياً من 1-TEXTS.md،
 * وكل `AskUnavailableReason` بنصّه من القسم 5 كما يصوغه المحرّك (بلا نص
 * مكرَّر في الشاشة)، وزر «رُفض الإذن» نصّه من المحرّك نفسه، وبطاقة الإذن
 * بحسب الحالة (سطر الصوت مع الصوت المفعّل فقط، وسطر التجديد لمن وافق على
 * نسخة أقدم فقط).
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  composeFailure,
  type AskAssistantStatus,
  type AskUnavailableReason,
  type FailureKey,
} from "@micro-domain/ask/index.js";
import { consentCardOf } from "./askAssistantRules";
import {
  emptyUnderstanding,
  failureKey,
  hiddenAmountsLine,
  isExplanationRequest,
  learnable,
  SWITCH_ON,
  unavailableLine,
} from "./askAssistantRules";
import { CONSENT, MEMORY, memoryQuestion } from "./askAssistantTexts";

const TEXTS = readFileSync(
  new URL("../../../../../../docs/ask/spec-2026-12-31/1-TEXTS.md", import.meta.url),
  "utf8",
);

const STATUS: AskAssistantStatus = {
  enabled: true,
  voiceEnabled: false,
  consent: "never",
  adviceUsed: 0,
  adviceLimit: 5,
};

describe("ح5 — نصوص المساعد الذكي", () => {
  it("بطاقة الإذن (القسم 6) حرفياً من 1-TEXTS.md", () => {
    for (const text of [
      CONSENT.title,
      CONSENT.explanation,
      CONSENT.sent,
      CONSENT.notSent,
      CONSENT.note,
      CONSENT.voice,
      CONSENT.footer,
      CONSENT.renewed,
    ])
      expect(TEXTS, text).toContain(`| ${text} |`);
    expect(TEXTS).toContain(`| الأزرار | [${CONSENT.allow}] [${CONSENT.later}] |`);
  });

  it("الذاكرة (القسم 7): سؤال الحفظ بقالب القسم 7 حرفياً وأزراره، وبعد «نعم» نصّها المعتمد", () => {
    expect(TEXTS).toContain(`| ${MEMORY.question} «{المعلومة}» [${MEMORY.yes}] [${MEMORY.no}] |`);
    expect(memoryQuestion("أفضّل المراجعة آخر كل شهر")).toBe("هل أتذكّر هذا؟ «أفضّل المراجعة آخر كل شهر»");
    expect(TEXTS).toContain(`| بعد نعم | ${MEMORY.afterYes} |`);
  });

  it("كل سبب من أسباب العقد بنص القسم 5 المعتمد وبأزراره كما يصوغه المحرّك", () => {
    const expected: Record<AskUnavailableReason, { key: FailureKey; text: string; buttons: string[] }> = {
      daily_limit: {
        key: "انتهى الحد",
        text: "انتهت أسئلة الشرح والاستشارة لهذا اليوم، وتعود غداً. أسئلة الأرقام والتسجيل تعمل كالمعتاد.",
        buttons: [],
      },
      timeout: { key: "لم يصل الشرح", text: "تعذّر الشرح الآن.", buttons: ["أعد المحاولة"] },
      failed: { key: "لم يصل الشرح", text: "تعذّر الشرح الآن.", buttons: ["أعد المحاولة"] },
      consent_needed: {
        key: "رُفض الإذن",
        text: "هذا السؤال يحتاج إلى المساعد الذكي، وهو متوقف.",
        buttons: ["شغّله"],
      },
      capacity: {
        key: "توقف الذكاء عند الجميع",
        text: "الشرح والاستشارة غير متاحين الآن. أسئلة الأرقام والتسجيل تعمل كالمعتاد.",
        buttons: [],
      },
      off: {
        key: "توقف الذكاء عند الجميع",
        text: "الشرح والاستشارة غير متاحين الآن. أسئلة الأرقام والتسجيل تعمل كالمعتاد.",
        buttons: [],
      },
    };
    for (const reason of Object.keys(expected) as AskUnavailableReason[]) {
      const want = expected[reason];
      expect(failureKey(reason), reason).toBe(want.key);
      const line = unavailableLine(reason);
      const engine = composeFailure(want.key);
      expect(line, reason).toEqual({ text: engine.text, buttons: engine.buttons });
      expect(line.text, reason).toBe(want.text);
      expect(line.buttons, reason).toEqual(want.buttons);
      expect(TEXTS, reason).toContain(
        `| ${want.key} | ${want.text}${want.buttons.length > 0 ? ` [${want.buttons[0]}]` : ""} |`,
      );
    }
  });

  it("زر [شغّله] نصّه من المحرّك نفسه، و«المبالغ مخفية والسؤال استشارة» بنصّها وزرّها", () => {
    expect(composeFailure("رُفض الإذن").buttons).toEqual([SWITCH_ON]);
    const hidden = hiddenAmountsLine();
    expect(hidden.text).toBe("أظهر المبالغ أولاً، حتى أشرح لك بالأرقام.");
    expect(hidden.buttons).toEqual(["أظهر المبالغ"]);
  });

  it("طلب شرح تحت رقم ظاهر: بكلام يطلب السبب أو الشرح، لا بسؤال أرقام ولا بكلام آخر", () => {
    for (const text of ["لماذا؟", "لماذا انخفض الربح؟", "اشرح لي", "وضّح", "ما السبب؟", "كيف حُسب؟"])
      expect(isExplanationRequest(text), text).toBe(true);
    for (const text of ["كم صافي الربح هذا الشهر؟", "كيف أزيد ربحي؟", "بعت كيك بـ10", ""])
      expect(isExplanationRequest(text), text).toBe(false);
  });

  it("بطاقة الإذن بحسب الحالة: سطر الصوت مع الصوت المفعّل فقط، وسطر التجديد لمن وافق على نسخة أقدم فقط", () => {
    const base = consentCardOf(STATUS);
    expect(base).toEqual({
      title: CONSENT.title,
      explanation: CONSENT.explanation,
      sent: CONSENT.sent,
      notSent: CONSENT.notSent,
      note: CONSENT.note,
      voice: null,
      allow: CONSENT.allow,
      later: CONSENT.later,
      footer: CONSENT.footer,
      renewed: null,
    });
    expect(consentCardOf({ ...STATUS, voiceEnabled: true }).voice).toBe(CONSENT.voice);
    expect(consentCardOf({ ...STATUS, consent: "outdated" }).renewed).toBe(CONSENT.renewed);
    for (const consent of ["never", "granted", "revoked"] as const)
      expect(consentCardOf({ ...STATUS, consent }).renewed).toBeNull();
    /* المساعد مطفأً أو مجهولاً: لا بطاقة تُطلب أصلاً؛ وإن صيغت فلا وعد صوت ولا تجديد. */
    expect(consentCardOf(null)).toEqual(base);
  });
});

describe("حفظ نمط الجملة", () => {
  it("لا يُحفظ فهم يحمل مبلغاً أو اسماً أو فترة، ويُحفظ السؤال المجرد", () => {
    const plain = { ...emptyUnderstanding(), kind: "question" as const, questionIds: [1] };
    expect(learnable(plain)).toBe(true);
    expect(learnable({ ...plain, kind: "record" })).toBe(false);
    expect(learnable({ ...plain, filter: { personName: "رنا" } })).toBe(false);
    expect(learnable({ ...plain, period: { kind: "month", month: "2026-09" } as never })).toBe(false);
  });
});
