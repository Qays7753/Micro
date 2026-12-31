/**
 * أ3 (أمر «اسأل مايكرو» 31/12/2026 — DOC-076): التقارير — تُبنى في البند أ3
 * فوق هذا الملف. إلى أن تُبنى، طلب تقرير يفشل صراحة (501 not_implemented)
 * — لا رقم تقريبي ولا صفر موهم.
 */
import type { AskFigureAnswer, AskReportRequest } from "../../../../../../src/domain/ask/index.js";
import { HttpError } from "../../../http.js";
import type { AskCall } from "./askCall.js";

export function answerReport(_call: AskCall, index: number, _request: AskReportRequest): AskFigureAnswer {
  void _request;
  throw new HttpError(501, "not_implemented", { request: index, reason: "reports_arrive_in_item_a3" });
}
