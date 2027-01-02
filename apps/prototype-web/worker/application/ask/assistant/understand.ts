/**
 * فهم رسالة المستخدم (أمر خادم المساعد الذكي 31/12/2026 — ذ5): تنظيف الخصوصية
 * ← الطلب ← الفحص ← `AskUnderstanding`. المساعد لا يصل إلى SQL بيانات المشروع
 * إلا لقراءة الأسماء المسجّلة ليستبدلها برموزها (قراءة واحدة بلا أرقام).
 */
import type { Db } from "../../../db/db.ts";
import type { Env } from "../../../env.ts";
import { ammanDateString } from "../../../clock.ts";
import type {
  AskUnderstandBody,
  AskUnderstandResponse,
  AskUnavailableReason,
} from "../../../../../../src/domain/ask/conversation.js";
import { isKnownWord } from "../../../../../../src/domain/ask/understanding/lexicon.js";
import { normalizeArabic } from "../../../../../../src/domain/ask/understanding/normalize.js";
import { askGate } from "./gate.ts";
import { createNameTokenizer, stripContacts, stripPhones } from "./privacy.ts";
import { understandMessages } from "./messages.ts";
import { UNDERSTAND_MAX_OUTPUT_TOKENS, UNDERSTAND_SCHEMA } from "./schemas.ts";
import { UNDERSTAND_PROMPT_VERSION } from "./prompts/understand.ts";
import { runAskModelWithFallback } from "./call.ts";
import { AskProviderError } from "./provider.ts";
import { askUserCounterOf, releaseAskUserCount, reserveAskUserCount } from "./limits.ts";
import { ammanDayStartMs } from "./clock.ts";
import { checkUnderstanding } from "./understandCheck.ts";
import { namedMonthIn, type UnderstandContextInput } from "./context.ts";

export { UNDERSTAND_MAX_OUTPUT_TOKENS } from "./schemas.ts";

/** اسم الشخص من اسم موعد الدفع: «راتب أحمد» ← «أحمد»، و«الإيجار» ← لا أحد. */
function personInSchedule(name: string): string | null {
  const words = name
    .trim()
    .split(/\s+/)
    .filter(word => {
      const folded = normalizeArabic(word).text;
      return folded.length >= 3 && !/\d/.test(folded) && !isKnownWord(folded);
    });
  return words.length === 0 ? null : words.join(" ");
}

/** الأسماء المسجّلة في المشروع (زبون، مورد، صاحب موعد) — أسماء فقط، بلا أرقام. */
export async function registeredNames(db: Db, projectId: string): Promise<string[]> {
  const rows = await db
    .prepare(
      "SELECT DISTINCT counterparty_name AS name, 'person' AS source FROM balance_line WHERE project_id = ? AND counterparty_name IS NOT NULL " +
        "UNION SELECT DISTINCT counterparty_name, 'person' FROM operation WHERE project_id = ? AND counterparty_name IS NOT NULL " +
        "UNION SELECT DISTINCT customer_name, 'person' FROM sale WHERE project_id = ? AND customer_name IS NOT NULL " +
        "UNION SELECT DISTINCT name, 'schedule' FROM payment_schedule WHERE project_id = ?",
    )
    .bind(projectId, projectId, projectId, projectId)
    .all<{ name: string; source: string }>();
  return rows.results.flatMap(row => {
    const name = row.source === "schedule" ? personInSchedule(String(row.name)) : String(row.name);
    return name === null ? [] : [name];
  });
}

/** سبب التعذّر من خطأ المزوّد. */
export function unavailableReasonOf(error: unknown): AskUnavailableReason {
  if (!(error instanceof AskProviderError)) return "failed";
  if (error.kind === "quota") return "capacity";
  if (error.kind === "timeout") return "timeout";
  return "failed";
}

/**
 * المسار كله بعد قراءة الجسم: الباب، وحدّ المستخدم اليومي، والتنظيف، والطلب
 * بالاحتياطي، والفحص. الطلب الفاشل لا يُنقص من عدّاد المستخدم.
 */
export async function understandAsk(
  db: Db,
  env: Pick<Env, "AI">,
  identityId: string,
  body: AskUnderstandBody,
  now: number,
): Promise<AskUnderstandResponse> {
  const gate = await askGate(db, env, identityId, body.workspaceId, "assistant");
  if (!gate.ok) return { status: "unavailable", reason: gate.reason };
  const windowStart = ammanDayStartMs(now);
  const counter = askUserCounterOf("understand");
  if (!(await reserveAskUserCount(db, identityId, windowStart, counter, gate.settings.userDailyUnderstand))) {
    return { status: "unavailable", reason: "daily_limit" };
  }
  const release = async (): Promise<void> => releaseAskUserCount(db, identityId, windowStart, counter);
  /* التحضير (أسماء المشروع والتنظيف) بعد حجز العدّاد: إن فشل يُحرَّر العدّاد
   * ويعيد سبباً معروفاً لا خطأ خادم (مراجعة الإغلاق 01/01/2027). */
  let names: ReturnType<typeof createNameTokenizer>;
  let cleanText: string;
  let cleanRecent: string[];
  let input: UnderstandContextInput;
  let messages: ReturnType<typeof understandMessages>;
  try {
    names = createNameTokenizer(await registeredNames(db, gate.projectId));
    const clean = (text: string): string => names.clean(stripContacts(stripPhones(text)));
    cleanText = clean(body.text);
    cleanRecent = body.recent.map(clean);
    const today = ammanDateString(now);
    /* المسودات المفتوحة تُرقَّم 1..N، وأسماؤها رموز قبل أن تصل النموذج. */
    const drafts = (body.drafts ?? []).map(draft => ({
      ...draft,
      personName: draft.personName === null ? null : (names.tokenOf(draft.personName) ?? null),
      itemName: draft.itemName === null ? null : clean(draft.itemName),
    }));
    input = {
      today,
      namedMonth: namedMonthIn(cleanText, today),
      previousQuestion: body.previousQuestion ?? null,
      drafts,
      advisor:
        body.advisor === undefined || body.advisor === null
          ? null
          : { topic: body.advisor.topic, question: clean(body.advisor.question) },
      recent: cleanRecent.at(-1) ?? null,
      text: cleanText,
    };
    messages = understandMessages(input);
  } catch (error) {
    await release();
    return { status: "unavailable", reason: unavailableReasonOf(error) };
  }
  const inputChars = messages.reduce((sum, message) => sum + message.content.length, 0);
  const model = gate.settings.modelUnderstand;
  let json: unknown;
  try {
    const call = await runAskModelWithFallback(db, env.AI!, {
      task: "understand",
      primaryModel: gate.settings.modelUnderstand,
      fallbackModel: gate.settings.modelFallback,
      messages,
      schema: UNDERSTAND_SCHEMA,
      promptVersion: UNDERSTAND_PROMPT_VERSION,
      maxOutputTokens: UNDERSTAND_MAX_OUTPUT_TOKENS,
      dailyNeuronsCap: gate.settings.dailyNeuronsCap,
      now,
    });
    if (!call.ok) {
      await release();
      return { status: "unavailable", reason: "capacity" };
    }
    json = call.value.json;
  } catch (error) {
    await release();
    return { status: "unavailable", reason: unavailableReasonOf(error) };
  }
  if (typeof json !== "object" || json === null || Array.isArray(json)) {
    await release();
    return { status: "unavailable", reason: "failed" };
  }
  return {
    status: "ok",
    understanding: checkUnderstanding(json, { cleanText, cleanRecent, input, names }),
  };
}
