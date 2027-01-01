/* ملف فحص مؤقت للمقارنة مع main — لا يُلتزم. */
import { it } from "vitest";
import { understandMessage } from "./understand.js";
import { understandMessage as mainUnderstand } from "../understandingMain/understand.js";
import type { AskUnderstanding } from "../conversation.js";
import { NAMES, TODAY } from "./hardeningNames.fixture.js";
import type { AskOperationDraft } from "../conversation.js";

const SENTENCES: Array<[string]> = [
  ["مبيعات آخر 3 شهور"],
  ["كم بيعت من 3 شهور"],
  ["مصاريف الشهرين الماضيين"],
  ["بيعات هذا الاسبوع"],
  ["كم قبضت من الجمعة"],
  ["صرفت 10 يوم 15"],
  ["الخميس الجاي كم موعد عليّ"],
  ["مبيعات الاسبوع الماضي"],
  ["من اول السنة"],
  ["من اول 2026"],
  ["السنة الماضية"],
  ["سنة 2026"],
  ["الشهر الجاي"],
  ["شهر 2"],
  ["شهر 2/2026"],
  ["15/1"],
  ["يوم الجمعة"],
  ["الجمعة الماضي"],
  ["من تاريخ 1/1/2027"],
  ["الربع الاول"],
  ["الصيف"],
  ["الشتا"],
  ["بعت بالفين ونص"],
  ["صرفت 150 قرش"],
  ["صرفت 3.5 دينار"],
  ["صرفت نصف دينار"],
  ["بعت 1000"],
  ["صرفت ١٠ دنانير"],
  ["صرفت 10 JD"],
  ["بعت ب 10.750"],
  ["بعت كيكات ب 100"],
  ["صرفت 5 آلاف"],
  ["قبضت الفين"],
  ["صرفت خمسين"],
  ["بعت بعشرين"],
  ["صرفت ميت"],
  ["بعت بميتين"],
  ["بعت كيكات ب 5"],
  ["صرفت 10 كهربا و 20 ميه"],
  ["بعت لرنا كيكة ب 5 كاش"],
  ["حوليت من رنا 20"],
  ["رنا حولتلي 12"],
  ["حولتلي رنا 12"],
  ["سلمى حولتلي 12"],
  ["دفعتلي رنا 12"],
  ["رنا دفعتلي 12"],
  ["اخذت من الدرج 40"],
  ["طلعت 30 من الكاش للبيت"],
  ["حطيت 200 من جيبي بالصندوق"],
  ["بعت مرتجع ب 5"],
  ["رجعت كيكة لرنا"],
  ["رجعت لرنا كيكة"],
  ["رنا رجعت الكيكة"],
  ["سامر رجعلي 15"],
  ["رجعتلي 15"],
  ["رجعت لرنا الحسن 5 من الطلب"],
  ["قبضت 60 من طلب رنا"],
  ["بيعت 5"],
  ["انباعت 3 كيكات"],
  ["الغاءات اليوم"],
  ["خصمت لرنا 5"],
  ["شطبته لرنا"],
  ["كتبت off"],
  ["سجل مصروف 10"],
  ["سجل 10 كهرباء"],
  ["سجلي بيع 5"],
  ["سجلها"],
  ["وهذا الشهر؟"],
  ["والشهر الماضي؟"],
  ["ومبارح؟"],
  ["اقل ولا اكثر"],
  ["بربح ولا بخسر"],
  ["جواب مباشر"],
  ["يعني وش رايك"],
  ["شو تنصحني"],
  ["أكيد؟"],
  ["اكيد بيعتها"],
  ["ايوه سجلها"],
  ["لا"],
  ["نعم"],
  ["تمام سجلها"],
  ["بس خمس دنانير"],
  ["بدل 10 خمس"],
  ["خليه كاش"],
  ["خليه بالحساب"],
  ["بدل رنا سارة"],
  ["بدل الكاش الحساب"],
  ["شو يعني الهامش"],
  ["شو يعني الربح"],
  ["كم رصيدي"],
  ["كم رصيدي بالكاش"],
  ["كم فلوسي"],
  ["كيمصاري"],
  ["شو وضعي"],
  ["اعطني نصيحة"],
  ["وين ألاقي الفواتير"],
  ["وين سجلتي مصاريف الشهر"],
  ["مسح كل شي"],
  ["تراجع"],
  ["رجعها"],
  ["الغي آخر عملية"],
  ["الغي طلب رنا"],
  ["خصم 10"],
  ["كم باقي على الموعد"],
  ["اقرب موعد عليّ ادفعه"],
  ["مين عليه فلوس"],
  ["مين الي عليه"],
  ["على رنا كم"],
  ["كم على رنا"],
  ["رنا عليها كم"],
  ["رنا عندها كم"],
];

function signature(got: AskUnderstanding): string {
  const ops = got.operations
    .map(
      (op: AskOperationDraft) =>
        `${op.type} ${op.amountFils}/${op.paidFils} ${op.personName ?? "-"} ${op.category ?? "-"} ${op.box ?? "-"}>${op.toBox ?? "-"} ${op.effectiveOn ?? "-"} m[${op.missing}] g[${op.guessed}]`,
    )
    .join(" + ");
  return `${got.kind} [${got.questionIds}] c=${got.confident} ${got.special ?? ""} choice=${got.choice?.reason ?? "-"} p=${got.period ? `${got.period.kind}:${got.period.from}..${got.period.to}` : "-"} | ${ops} | unread=${got.unread.join(",")}`;
}

it("compare", () => {
  let same = 0;
  const lines: string[] = [];
  for (const [text] of SENTENCES) {
    const input = {
      text,
      today: TODAY,
      names: NAMES,
      openDraft: null,
      lastAnswer: null,
    };
    const mine = signature(understandMessage(input));
    const main = signature(mainUnderstand(input));
    if (mine === main) same += 1;
    else lines.push(`${text}\n   main: ${main}\n   mine: ${mine}`);
  }
  console.log(`SAME ${same}/${SENTENCES.length}\n${lines.join("\n")}`);
});
