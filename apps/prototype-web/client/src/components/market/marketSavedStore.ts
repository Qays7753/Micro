/**
 * مخزن حالة الحفظ المشترك (سوق-34 — أمر باقي السوق 27/12/2026): حالة
 * واحدة لكل شبكة (الرئيسية والقسم والنتائج) ولشاشة الإعلان M-09 —
 * «إعلان حُفظ من البطاقة يظهر محفوظاً في صفحته والعكس».
 *
 * - الترطيب من رد التصفح (سوق-34/سوق-49): الخادم يضمّن saved في بطاقات
 *   المسجل وحده — طلب واحد لكل صفحة لا طلب لكل بطاقة، ولا يظهر الحقل
 *   للزائر إطلاقاً.
 * - التبديل متفائل فوري مع رجوع عند الفشل ورسالة واحدة؛ وطلبات الإعلان
 *   الواحد تُنفَّذ بالتسلسل (سلسلة لكل معرّف) فالضغطتان السريعتان تنتقلان
 *   بالترتيب نفسه إلى الخادم والحالة النهائية تطابقه.
 * - فعل الحفظ المعلّق بعد الدخول (M-12) يُستهلك هنا مرة واحدة على مستوى
 *   المخزن: الزائر يرى ورقة الدخول، وبعد الدخول يُنفَّذ الحفظ بلا ضغطة
 *   ثانية — أياً عن الشاشة التي عاد إليها.
 *
 * المخزن في الذاكرة وحدها (لا تخزين) — قاعدة المواصفة 3.9/§13.1.
 *
 * سوق-34 (متابعة فحوص ما قبل الـPR): الخطاف React هنا — الملف في طبقة
 * المكوّنات لا التطبيق (IMPORT_BOUNDARIES: طبقة التطبيق بلا React).
 */

import { useCallback, useEffect, useSyncExternalStore } from "react";
import { setSavedListingState } from "@/application/market";
import { readPendingAction, dismissPendingAction } from "@/application/market";
import { t } from "@/application/market/strings";

/** المعرّفات المحفوظة — مصدر الحقيقة الواحد المشترك. */
const savedIds = new Set<string>();
/** سلاسل الطلبات لكل معرّف — تضمن ترتيب الضغطات المتتابعة. */
const inflight = new Map<string, Promise<void>>();
const listeners = new Set<() => void>();
let version = 0;
let saveError: string | null = null;

function emit(): void {
  version += 1;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function applyLocal(listingId: string, saved: boolean): void {
  if (saved) savedIds.add(listingId);
  else savedIds.delete(listingId);
}

/* ف32 (أمر «أقسام خارج نماذج المال» 2/1/2027): ما حفظه المستخدم بيده في هذه
 * الجلسة وأكّده الخادم — تُعلن بطاقته «حُفظ في المحفوظة» (ما حدث) حتى
 * يُزال أو يُلغى حفظه؛ الترطيب من الخادم لا يُعدّ فعلاً من المستخدم. */
const justSavedIds = new Set<string>();

/** حقيقة الخادم لبطاقة واحدة (M-09: toggle الجاهز ثم حالة الحفظ). */
export function applyServerSaved(listingId: string, saved: boolean): void {
  if (inflight.has(listingId)) return; // ضغطة جارية — كلمتها أحق
  applyLocal(listingId, saved);
  emit();
}

/** ترطيب من رد التصفح — بطاقات المسجل وحدها تحمل saved. */
export function hydrateSavedCards(items: { id: string; saved?: boolean }[]): void {
  let changed = false;
  for (const item of items) {
    if (item.saved === undefined) continue;
    if (inflight.has(item.id)) continue; // تفاؤل جارٍ لا يُداس
    const has = savedIds.has(item.id);
    if (item.saved !== has) {
      applyLocal(item.id, item.saved);
      changed = true;
    }
  }
  if (changed) emit();
}

/** تبديل الحفظ — متفائل فوراً، مع رجوع ورسالة عند الفشل، وبالتسلسل
 * لكل إعلان حتى تطابق الحالة النهائية الخادم مهما تتابعت الضغطات. */
export function toggleSavedListingCard(listingId: string): void {
  const next = !savedIds.has(listingId);
  applyLocal(listingId, next);
  saveError = null;
  emit();
  const prior = inflight.get(listingId) ?? Promise.resolve();
  const run = prior
    .then(() => setSavedListingState(listingId, next))
    .then(body => {
      applyLocal(listingId, body.saved);
      if (body.saved) justSavedIds.add(listingId);
      else justSavedIds.delete(listingId);
      emit();
    })
    .catch(() => {
      applyLocal(listingId, !next);
      justSavedIds.delete(listingId);
      saveError = t("mk.save.error");
      emit();
    })
    .finally(() => {
      if (inflight.get(listingId) === run) inflight.delete(listingId);
    });
  inflight.set(listingId, run);
}

/** فعل الحفظ المعلّق بعد الدخول — يُستهلك مرة واحدة على مستوى المخزن
 * (قراءة ثم محي قبل التنفيذ) فمهما تسابقت الشاشات لا يُنفَّذ مرتين. */
export function runPendingSaveOnce(): void {
  const pending = readPendingAction();
  if (pending === null || pending.action !== "save") return;
  dismissPendingAction();
  toggleSavedListingCard(pending.listingId);
}

/** الخطاف المشترك لكل شبكة وشاشة الإعلان — ترطيب وتفويض وخطأ واحد. */
export function useSavedListings(session: { authenticated: boolean }): {
  isSaved: (listingId: string) => boolean;
  /** حفظه المستخدم بيده في هذه الجلسة وأكّده الخادم — للإعلان على البطاقة. */
  isJustSaved: (listingId: string) => boolean;
  toggleSave: (listingId: string) => void;
  saveError: string | null;
  clearSaveError: () => void;
} {
  useSyncExternalStore(
    subscribe,
    () => version,
    () => version,
  );
  /* الفعل المعلّق بعد الدخول: أول مستهلك يأخذه (المحيي قبل التنفيذ). */
  useEffect(() => {
    if (session.authenticated) runPendingSaveOnce();
  }, [session.authenticated]);
  const isSaved = useCallback((listingId: string) => savedIds.has(listingId), []);
  const isJustSaved = useCallback((listingId: string) => justSavedIds.has(listingId), []);
  const toggleSave = useCallback((listingId: string) => {
    toggleSavedListingCard(listingId);
  }, []);
  const clearSaveError = useCallback(() => {
    if (saveError !== null) {
      saveError = null;
      emit();
    }
  }, []);
  return { isSaved, isJustSaved, toggleSave, saveError, clearSaveError };
}
