/* ملف فحص مؤقت للمقارنة مع main — لا يُلتزم. */
import { it } from "vitest";
import { understandMessage } from "./understand.js";
import { understandMessage as mainUnderstand } from "../understandingMain/understand.js";
import type { AskUnderstanding } from "../conversation.js";
import { NAMES, TODAY } from "./hardeningNames.fixture.js";
import type { AskOperationDraft } from "../conversation.js";

const SENTENCES: Array<[string]> = [
  // A
  ["حوالي 10 دنانير مصاريف"],
  ["حوالي 50 من الكاش للحساب"],
  ["حوّلي 50 من الكاش للحساب"],
  ["صرفت حوالي 10 كهرباء"],
  ["بعت بحوالي 50"],
  ["حوالي 20 كهرباء"],
  ["حوالي 3 كيكات لبعت"],
  ["حوالي 10 عالحساب"],
  ["حوالي 10 لرنا"],
  ["حوالي كم بيعت"],
  ["حوالي 50"],
  // B
  ["لسا ما رجعت له"],
  ["ما رجعت لرنا"],
  ["ما بدي ارجع لرنا"],
  ["رجعت لرنا 5"],
  ["كم رجع لرنا"],
  ["رجع له الطلب"],
  ["رجعت لسامر 5"],
  ["رجعت لسامر الكيكة"],
  ["لسا ما رجعت لك شي"],
  ["برجعلك اخر الشهر"],
  ["لما برجع لرنا"],
  // C
  ["صرفت 10 على البيت"],
  ["مصروف البيت كم"],
  ["سحبت من البيت"],
  ["بعت 10 عالبيت"],
  ["اجار البيت 10"],
  ["مصروف بيت 20"],
  ["راتب البيت"],
  ["بيتي كم"],
  // D
  ["اخذ 10"],
  ["اخذت 10"],
  ["رنا اخذت 10"],
  ["سامر اخذ 10"],
  ["اخذ سامر 10"],
  ["رنا اخذت كنافة ب 9"],
  ["اخذت من رنا 20"],
  // E
  ["كيفك"],
  ["شلونك"],
  ["اخبارك"],
  ["كيفك كم بيعت"],
  ["عامل ايه"],
  ["كيف حالك"],
  // F
  ["مصاريف المحل"],
  ["دكان رنا كم"],
  ["بعدين بتسجل"],
  ["صرفت 10 وبعدين 20"],
  ["الساعه كم"],
  ["كهربا 3.5"],
  ["مصاريف محل 20"],
  ["اجار الدكان"],
  ["اعطيت المحل 10"],
  // G
  ["شو اعلى مصروف"],
  ["الاعلى مبيعات"],
  ["اقرب موعد اقبضه"],
  ["تحصيلي كم"],
  ["الحصيله هاي الشهر"],
  ["مين اقدم زبون"],
  ["اقدم دين"],
  ["مين قطعني"],
  ["قطع سامر"],
  ["دعايه 10"],
  ["صرفت 10 دعايه"],
  ["جبت كراتين ب 5"],
  ["كرتونه ب 1"],
  // H
  ["مصروفا 10"],
  ["الو 10"],
  ["كم الفين"],
  ["بعت بالفين"],
  ["للكاش حولت 10 من الحساب"],
  ["صرفت 10 مصروفا"],
  ["كم مئة"],
  // I
  ["دفع 5 من 12"],
  ["سامر دفع 5 من 12"],
  ["من 12 دفع 5"],
  ["بيع تاريخ 12"],
  ["كهربا 10 يوم 5/1"],
  ["200 يوم الاحد"],
  ["صرفت 10 من 15"],
  ["دفع 10 من تاريخ 12"],
  ["صرفت 15 من 10"],
  // J
  ["بعت بخمسمئة"],
  ["بعت 10 و نص"],
  ["بعت 10 ونصفه"],
  ["قبضت نصه"],
  ["قبضت نصهم"],
  ["بعت بنصهم"],
  // K
  ["الشهر 9"],
  ["شهر 9"],
  ["رمضان"],
  ["آخر اسبوعين"],
  ["آخر سنتين"],
  ["من اول الشهر"],
  ["قبل اسبوعين"],
  ["الاسبوعين الجايين"],
  ["الشهر الجاي"],
  ["رمضان اللي راح"],
  // L
  ["شو اول شيء اعمل"],
  ["اول شي اسويه"],
  ["اهم شي"],
  ["من اول الشهر كم بيعت"],
  ["اول شهر"],
  ["اول زبون"],
  // M
  ["كم المخزون"],
  ["الرصيد المتوفر"],
  ["كم الطحين عندي"],
  ["رصيد الكاش"],
  ["كم عندي سكر"],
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
