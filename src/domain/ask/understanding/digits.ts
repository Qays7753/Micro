/**
 * الرقم المكتوب بالأرقام: صحيح وكسر، أو وقت، أو رقم غامض.
 * «2,5» و«2.5» = 2.500؛ و«1,250» غامض (فاصلة ألف أم فاصلة عشرية؟) فلا يُخمَّن.
 * حساب صحيح بلا تقريب: الجزء الكسري يُكمل إلى ثلاث منازل (الفلس).
 */
export interface ParsedDigits {
  /** المبلغ بالفلس إن كان دنانير؛ null في الوقت والرقم الغامض. */
  fils: number | null;
  /** بدائل الرقم الغامض بالفلس، من الأصغر. */
  alternatives: number[] | null;
  /** دقائق منذ منتصف الليل إن كان الرقم ساعة «7:30». */
  timeMinutes: number | null;
}

function filsOf(integer: string, fraction: string): number {
  const padded = fraction.padEnd(3, "0").slice(0, 3);
  return Number(integer) * 1000 + Number(padded);
}

function parseClock(raw: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(raw);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  return hours <= 23 && minutes <= 59 ? hours * 60 + minutes : null;
}

const UNCLEAR: ParsedDigits = { fils: null, alternatives: null, timeMinutes: null };

/** رقم واحد كما كتبه المستخدم، بأرقام إنجليزية بعد التنظيف. */
export function parseDigits(raw: string): ParsedDigits {
  const clock = parseClock(raw);
  if (clock !== null) return { ...UNCLEAR, timeMinutes: clock };
  // «1,250.500»: النقطة عشرية دائماً، والفواصل قبلها فواصل آلاف.
  if (raw.includes(".")) {
    const dot = raw.lastIndexOf(".");
    const integer = raw.slice(0, dot).replace(/,/g, "");
    const fraction = raw.slice(dot + 1);
    return fraction.length > 3 ? UNCLEAR : { ...UNCLEAR, fils: filsOf(integer, fraction) };
  }
  const groups = raw.split(",");
  const first = groups[0] ?? "0";
  if (groups.length === 1) return { ...UNCLEAR, fils: filsOf(first, "") };
  const second = groups[1] ?? "";
  // «1,250»: فاصلة الألف أم الفاصلة العشرية؟ لا يُخمَّن.
  if (groups.length === 2 && second.length === 3) {
    return { ...UNCLEAR, alternatives: [filsOf(first, second), filsOf(groups.join(""), "")] };
  }
  // «3,0» فاصلة عشرية؛ و«1,000,000» فواصل آلاف.
  const decimal = groups.length === 2 && second.length <= 2;
  const fils = decimal ? filsOf(first, second) : filsOf(groups.join(""), "");
  return { ...UNCLEAR, fils };
}
