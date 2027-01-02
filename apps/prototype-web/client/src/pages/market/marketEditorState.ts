/**
 * حالة محرر النشر (سوق Micro — الموجة 4، أمر docs/market/orders/wave-4.md
 * الخطوة 4؛ مواصفة S-05/S-06 والكونسبت §16 و§20): عقد الخطوات الثلاث
 * والمعاينة — إنشاء المسودة عند أول حاجة (الصور تحتاج معرّفاً قبل الرفع)،
 * «التالي» يتحقق من حقول خطوته ثم يحفظ ثم ينتقل (ح08)، «احفظ كمسودة» بلا
 * تحقق، الصور تُصغَّر على الجهاز ثم تُرفع وتُلحق بترتيبها المحلي (ترتيب
 * المستخدم يسري على الخادم بعد اكتمال الرفع)، والانقطاع يحفظ الحالة على
 * الجهاز (marketEditorDraftLocal) ويعيدها عند العودة (ح30)، والإرسال يحفظ
 * ثم يرسل ويعالج التكرار والحد والفقدان أثناء التعديل. فصل DOC-034 عن
 * الصفحة (الرأس والأزرار والأوراق فيها).
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { formatMarketQuantity } from "@/application/market";
import {
  MarketEditorApiError,
  attachListingPhoto,
  createEditorDraft,
  fetchListingDraft,
  putListingDraft,
  removeListingPhoto,
  reorderListingPhotos,
  submitListingEditor,
  uploadEditorImage,
  resizeImageForUpload,
  type EditorDraftResponse,
  type EditorGalleryItem,
  type ListingEditorInput,
  type VendorProfileViewDto,
} from "@/application/market";
import { eraseLocalEditorDraft, readLocalEditorDraft, writeLocalEditorDraft } from "@/application/market";
import type { PhotoTile } from "@/components/market/PhotoUploader";
import type { EditorFieldError } from "@/application/market";

/** ص7: هل الخطأ 409 ملف المورد الناقص (vendor_profile_required)؟ */
function isVendorProfileError(error: unknown): boolean {
  return (
    error instanceof MarketEditorApiError && error.status === 409 && error.code === "vendor_profile_required"
  );
}

/** سبب فشل الحفظ كما تفهمه الصفحة (ف33): ملف المورد ناقص أو شروطه قديمة
 * ← الخطوة الأولى؛ المورد مُزال ← نصه؛ انقطاع ← نصه؛ غيره ← عام. */
export type EditorSaveFailure = "vendor_profile" | "terms_outdated" | "vendor_removed" | "offline" | "failed";

export function classifySaveFailure(error: unknown): EditorSaveFailure {
  if (error instanceof MarketEditorApiError) {
    if (error.status === 409 && error.code === "vendor_profile_required") return "vendor_profile";
    if (error.status === 409 && error.code === "terms_outdated") return "terms_outdated";
    if (error.status === 409 && error.code === "vendor_removed") return "vendor_removed";
    if (error.status === 400) return "failed";
    return "failed";
  }
  return typeof navigator === "undefined" || !navigator.onLine ? "offline" : "failed";
}

/* 0 = الخطوة الأولى «بيانات المورد» (الاسم والهاتف والنوع والموافقة) قبل
 * أي مسودة على الخادم — أمر «أقسام خارج نماذج المال» 2/1/2027 (ف33). */
export type EditorStep = 0 | 1 | 2 | 3 | 4;

/** نتيجة الإرسال كما تفهمها الصفحة (الأوراق والانتقالات). */
export type SubmitOutcome =
  | { kind: "ok"; status: string; revisionStatus: "none" | "pending" }
  /* سوق-10 (المرحلة 1-ب): رد الخادم 400 — أخطاء الحقول كما هي. */
  | { kind: "validation"; errors: EditorFieldError[] }
  | { kind: "duplicate"; title: string; id: string }
  | { kind: "limit"; activeListings: number }
  | { kind: "unavailable" }
  /** سوق-24 (أمر market-part1): إصدار شروط جديد بلا موافقة — افتح S-03. */
  | { kind: "terms" }
  /* سوق-10: كل رد خادم آخر غير الشبكة — لم يعد صامتاً. */
  | { kind: "failed" }
  /* سوق-10: للقطع وحده — بلا اتصال أو فشل الشبكة نفسه. */
  | { kind: "offline" };

export interface EditorDraftInfo {
  listingId: string;
  status: string;
  revisionStatus: "none" | "pending";
  rejectionReason: string | null;
  hasPendingRevision: boolean;
}

/* سوق-58 (أمر باقي السوق): القيمتان الافتراضيتان تُكتبان فعلاً عند إنشاء
 * الإعلان (كانتا تُعرضان مختارتين وهما null فيأتي «مطلوب» على حقل يبدو
 * ممتلئاً) — الساعات «في أي وقت» دائماً في البداية. القناة تُحسم بحسب
 * واتساب عند تغييره في خطوة التواصل. */
const EMPTY_INPUT: ListingEditorInput = { contactHours: { always: true } };

/** مفتاح بلاطة فريد (سوق-8 — المرحلة 1-ب): هواتف كثيرة تسمي كل الصور
 * image.jpg فالاسم لا يصلح — المفتاح فريد دائماً (نمط newIdempotencyKey
 * نفسه للمحيطات بلا crypto.randomUUID). */
function newTileId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `tile-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/** صورة بلاط من معرض الخادم — اسم الملف من عنوان الوسيط. */
function tileFromGalleryItem(item: EditorGalleryItem): PhotoTile {
  return {
    tileId: newTileId(),
    mediaId: item.mediaId,
    fileName: item.url.split("/").pop() ?? item.mediaId,
    url: item.url,
    status: "done",
  };
}

function tilesFromGallery(gallery: EditorGalleryItem[]): PhotoTile[] {
  return [...gallery].sort((a, b) => a.sort - b.sort).map(tileFromGalleryItem);
}

export interface EditorLoad {
  profile: VendorProfileViewDto;
  draft: EditorDraftResponse | null;
}

export interface EditorStateOptions {
  /* هل اكتمل ملف المورد؟ الحفظ الذاتي يعمل بعده فقط — قبله يبقى ما كُتب
   * على الجهاز (مسودة الجهاز) حتى لا يفشل إنشاء المسودة بـ409. */
  vendorReady?: boolean;
}

export function useMarketEditorState(listingId: string | null, options: EditorStateOptions = {}) {
  const vendorReady = options.vendorReady ?? true;
  const [info, setInfo] = useState<EditorDraftInfo | null>(null);
  const [input, setInput] = useState<ListingEditorInput>(EMPTY_INPUT);
  const [photos, setPhotos] = useState<PhotoTile[]>([]);
  const [step, setStep] = useState<EditorStep>(1);
  const [saved, setSaved] = useState(false);
  /* الحفظ الذاتي (ف33): «saving» أثناء الرفع، و«saveFailed» حين فشل آخر
   * حفظ لغير سبب الحقول — يُعلن فوق شريط الأزرار ويُعاد عند كل تغيير. */
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState<EditorSaveFailure>(null);
  const [dirty, setDirty] = useState(false);
  const [offline, setOffline] = useState(typeof navigator !== "undefined" ? !navigator.onLine : false);
  const filesByTile = useRef(new Map<string, File>());
  const alive = useRef(true);
  /* سوق-8 (المرحلة 1-ب): المسودة بمرجع واحد — حلقة pickFiles كانت تقرأ
   * info من إغلاق قديم فينشئ لكل صورة مسودة خاصة. */
  const draftId = useRef<string | null>(null);
  const creating = useRef<Promise<string> | null>(null);
  const inputRef = useRef(input);
  inputRef.current = input;

  /* الانقطاع (§20): عودة الاتصال تعيد حالة المحرر المحفوظة على الجهاز
   * (ح30) وتُلغى مسودة الجهاز — الحفظ يعود للخادم عند «التالي»/«احفظ». */
  useEffect(() => {
    const goOnline = () => {
      setOffline(false);
      const local = readLocalEditorDraft();
      if (local === null) return;
      /* سوق-63: النسخة لا تُمسح هنا — تُمسح بعد نجاح الحفظ في الخادم
       * فقط، فبقاء الانقطاع بعد عودة قصيرة لا يضيعها. ف33: مسودة الخطوة
       * الأولى تُستعاد حقولها ولا تفرض خطوتها (الملف يقررها في الصفحة). */
      if (local.step !== 0) setStep(local.step);
      setInput(local.fields as ListingEditorInput);
      setDirty(true);
    };
    const goOffline = () => setOffline(true);
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    return () => {
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
    };
  }, []);

  /* سوق-63: استعادة مسودة الجهاز عند فتح المحرر نفسه — إعلان جديد مع
   * null، وإعلان قائم بمعرّفه فقط؛ نسخة إعلان لا تظهر في إعلان آخر ولا
   * في إعلان جديد (مرة واحدة عند التركيب). */
  useEffect(() => {
    const local = readLocalEditorDraft();
    if (local === null) return;
    const currentListingId = info?.listingId ?? null;
    if (local.listingId !== currentListingId) return;
    /* ف33: مسودة الخطوة الأولى (بلا حقول إعلان) تُستعاد حقولها فقط إن
     * وُجدت — الخطوة 0 يقررها الملف في الصفحة لا هنا. */
    if (local.step === 0 && local.profile !== undefined) {
      if (Object.keys(local.fields).length > 0) setInput(local.fields as ListingEditorInput);
      return;
    }
    setStep(local.step);
    setInput(local.fields as ListingEditorInput);
    setDirty(true);
  }, []);

  /* حفظ الحالة على الجهاز عند الانقطاع مع كل تغيير (بلا رفع). */
  useEffect(() => {
    if (!offline) return;
    writeLocalEditorDraft({
      listingId: info?.listingId ?? null,
      step,
      fields: input as Record<string, unknown>,
      pendingPhotoIds: photos.map(photo => photo.fileName),
      savedAt: Date.now(),
    });
  }, [offline, input, step, info?.listingId, photos]);

  /* التحميل: تعديل يقرأ المسودة (فقدانها = غير متاح للتعديل). */
  useEffect(() => {
    alive.current = true;
    if (listingId !== null) {
      fetchListingDraft(listingId)
        .then((draft: EditorDraftResponse) => {
          if (!alive.current) return;
          /* سوق-8: تعبئة مرجع المسودة عند التحميل للتعديل — الأفعال
           * اللاحقة (إزالة/ترتيب) تستعمله لا حالة info. */
          draftId.current = draft.listing.id;
          setInfo({
            listingId: draft.listing.id,
            status: draft.listing.status,
            revisionStatus: draft.listing.revisionStatus,
            rejectionReason: draft.listing.rejectionReason,
            hasPendingRevision: draft.listing.hasPendingRevision,
          });
          const { listing, gallery } = draft;
          setInput({
            title: listing.title,
            description: listing.description,
            categoryId: listing.categoryId,
            subcategoryId: listing.subcategoryId,
            kind: listing.kind,
            condition: listing.condition,
            madeInJordan: listing.madeInJordan,
            propertyValueIds: listing.propertyValueIds,
            priceMode: listing.priceMode,
            price: listing.price,
            priceNote: listing.priceNote,
            unitId: listing.unitId,
            unitOther: listing.unitOther,
            /* سوق-67: الكميات بلا أصفار كسر زائدة في حقول المحرر. */
            minQty: formatMarketQuantity(listing.minQty) ?? listing.minQty,
            multiplier: formatMarketQuantity(listing.multiplier) ?? listing.multiplier,
            /* سوق-67: كميات الشرائح والخيارات بلا أصفار كسر زائدة كذلك. */
            tiers: (listing.tiers ?? []).map(tier => ({
              ...tier,
              fromQty: formatMarketQuantity(tier.fromQty) ?? tier.fromQty,
            })),
            availability: listing.availability,
            options: (listing.options ?? []).map(option => ({
              ...option,
              minQty:
                option.minQty === null || option.minQty === undefined
                  ? option.minQty
                  : (formatMarketQuantity(option.minQty) ?? option.minQty),
            })),
            cityId: listing.cityId,
            areaId: listing.areaId,
            deliveryMode: listing.deliveryMode,
            deliverCityIds: listing.deliverCityIds,
            servesCityIds: listing.servesCityIds,
            paymentMethods: listing.paymentMethods,
            contactPhone: listing.contactPhone,
            whatsappMode: listing.whatsappMode,
            whatsappPhone: listing.whatsappPhone,
            preferredChannel:
              listing.preferredChannel ??
              (listing.whatsappMode === "same" || listing.whatsappMode === "other" ? "call" : null),
            /* سوق-58: مسودة قديمة فيها null تُفتح بالقيمتين محفوظتين فعلاً —
             * القناة «اتصال» مع واتساب قائم، والساعات «في أي وقت». */
            contactHours: listing.contactHours ?? { always: true },
          });
          setPhotos(tilesFromGallery(gallery));
        })
        .catch(() => undefined);
    }
    return () => {
      alive.current = false;
    };
  }, [listingId]);

  /** تعديل الحقول — كائن واحد يُدمج (بلا خطوات وسيطة). */
  const patch = useCallback((part: Partial<ListingEditorInput>) => {
    setInput(current => ({ ...current, ...part }));
    setDirty(true);
    setSaved(false);
  }, []);

  /** قالب آخر إعلان (قرار 10/§8.5): يُعبأ مرة واحدة عند أول تحميل. */
  const seeded = useRef(false);
  const seedFromTemplate = useCallback((template: VendorProfileViewDto["lastListingTemplate"]) => {
    if (seeded.current || template === null) return;
    seeded.current = true;
    setInput(current => ({
      ...current,
      ...(template.cityId !== null ? { cityId: template.cityId } : {}),
      ...(template.areaId !== null ? { areaId: template.areaId } : {}),
      ...(template.deliveryMode !== null ? { deliveryMode: template.deliveryMode } : {}),
      deliverCityIds: template.deliverCityIds,
      servesCityIds: template.servesCityIds,
      paymentMethods: template.paymentMethods,
      ...(template.contactPhone !== null ? { contactPhone: template.contactPhone } : {}),
      ...(template.whatsappMode !== null ? { whatsappMode: template.whatsappMode } : {}),
      ...(template.whatsappPhone !== null ? { whatsappPhone: template.whatsappPhone } : {}),
      ...(template.preferredChannel !== null ? { preferredChannel: template.preferredChannel } : {}),
      ...(template.contactHours !== null ? { contactHours: template.contactHours } : {}),
    }));
  }, []);

  /** تعبئة السوق من بيانات الحساب (تكملة M-12 — أمر phase4-final):
   * تدمج القيم المعطاة للحقول الفارغة وحدها — الفحص داخل setInput على
   * القيمة الحالية فلا يكتب فوق ما كتبه المستخدم أو فوق مسودة، ولا تغيّر
   * dirty (نمط قالب آخر إعلان نفسه) فالخروج بعد التعبئة وحدها لا يسأل
   * عن الحفظ. إصلاح مراجعة الكود 4 (الوكيل الثاني 27/12/2026): المنطقة
   * تُعبّأ فقط إن كانت المدينة النهائية (الحالية إن وُجدت وإلا مدينة
   * الحساب) هي مدينة الحساب نفسها — منطقة الحساب لا تتبع مدينة أخرى
   * اختارها المورد قبل وصول الرد. */
  const fillFromAccount = useCallback(
    (values: { contactPhone?: string; cityId?: number; areaId?: number }) => {
      setInput(current => {
        const finalCityId = current.cityId ?? values.cityId ?? null;
        const areaFitsAccountCity = values.cityId !== undefined && finalCityId === values.cityId;
        return {
          ...current,
          ...(values.contactPhone !== undefined && (current.contactPhone ?? "") === ""
            ? { contactPhone: values.contactPhone }
            : {}),
          /* (?? null) — القيمة الابتدائية undefined والفراغ المحفوظ null كلاهما فارغ. */
          ...(values.cityId !== undefined && (current.cityId ?? null) === null
            ? { cityId: values.cityId }
            : {}),
          ...(values.areaId !== undefined && (current.areaId ?? null) === null && areaFitsAccountCity
            ? { areaId: values.areaId }
            : {}),
        };
      });
    },
    [],
  );

  /** إنشاء المسودة عند أول حاجة (تقبل النقص) — مرة واحدة (سوق-8: المرجع
   * والوعد المشترك بدل إغلاق info/input القديم — الكود الحرفي من الأمر). */
  const ensureDraft = useCallback((): Promise<string> => {
    if (draftId.current !== null) return Promise.resolve(draftId.current);
    creating.current ??= createEditorDraft(inputRef.current)
      .then(created => {
        draftId.current = created.listing.id;
        setInfo({
          listingId: created.listing.id,
          status: created.listing.status,
          revisionStatus: created.listing.revisionStatus,
          rejectionReason: created.listing.rejectionReason,
          hasPendingRevision: created.listing.hasPendingRevision,
        });
        return created.listing.id;
      })
      .finally(() => {
        creating.current = null;
      });
    return creating.current;
  }, []);

  /** حفظ المسودة (بلا تحقق) — يحدّث المعرض من استجابة الخادم. يقرأ آخر
   * حالة (inputRef) لا قيمة مغلَّقة، فيصلح للحفظ الذاتي وللأزرار معاً. */
  const saveDraft = useCallback(async (): Promise<void> => {
    setSaving(true);
    setSaveFailed(null);
    try {
      const id = await ensureDraft();
      const response = await putListingDraft(id, inputRef.current);
      /* سوق-63: نجاح الحفظ في الخادم هو وحده يمسح نسخة الجهاز. */
      eraseLocalEditorDraft();
      if (alive.current) {
        setSaved(true);
        setDirty(false);
        setPhotos(current => {
          const pending = current.filter(photo => photo.status !== "done");
          return [...tilesFromGallery(response.gallery), ...pending];
        });
      }
    } catch (error) {
      if (alive.current) setSaveFailed(classifySaveFailure(error));
      throw error;
    } finally {
      if (alive.current) setSaving(false);
    }
  }, [ensureDraft]);

  /* الحفظ الذاتي (ف33 — «المسودة تُحفظ وحدها ولو كانت ناقصة»): بعد كل
   * تغيير وهناك تغيير غير محفوظ وملف المورد مكتمل ولسنا في الخطوة الأولى
   * ولا انقطاع — بعد مهلة قصيرة. الفشل يُعلن ولا يوقف؛ التغيير التالي
   * أو عودة الاتصال يعيد المحاولة. */
  const autosaveRef = useRef<(() => Promise<void>) | null>(null);
  autosaveRef.current = () => saveDraft();
  useEffect(() => {
    if (!vendorReady || !dirty || step === 0 || offline) return;
    const timer = globalThis.setTimeout(() => {
      autosaveRef.current?.().catch(() => undefined);
    }, 700);
    return () => globalThis.clearTimeout(timer);
  }, [vendorReady, dirty, step, offline, input, photos]);

  /* عودة الاتصال بعد انقطاع: ما كُتب وهو مقطوع يُرفع فوراً. */
  useEffect(() => {
    if (offline || !vendorReady || !dirty || step === 0) return;
    autosaveRef.current?.().catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [offline]);

  /* ─── الصور: التقاط → تصغير على الجهاز → رفع → إلحاق بالترتيب ─── */

  /** يرفع ملفاً ويلحقه ثم يطبّق ترتيب المستخدم المحلي على الخادم كاملاً. */
  const uploadAndAttach = useCallback(
    async (file: File, tileId: string) => {
      const id = await ensureDraft();
      const resized = await resizeImageForUpload(file);
      const uploaded = await uploadEditorImage(resized.blob, resized.contentType);
      const attached = await attachListingPhoto(id, uploaded.mediaId);
      /* ترتيب المستخدم يسري: بعد أول إلحاق يكتمل فيه الجميع نعيد الترتيب
       * الكامل بمفاتيح البلاطات المحلية (المعلّقة تُرتب عند نهايتها) —
       * سوق-8: التمييز بالمفتاح الفريد لا بالاسم (الأسماء تتكرر). */
      setPhotos(current => {
        const pending = current.filter(photo => photo.status !== "done" && photo.tileId !== tileId);
        const next = [...tilesFromGallery(attached.gallery), ...pending];
        if (pending.length === 0 && next.length > 1) {
          const order = current.map(photo => photo.mediaId).filter(mediaId => mediaId !== null) as string[];
          const uploadedId = uploaded.mediaId;
          if (!order.includes(uploadedId)) order.push(uploadedId);
          void reorderListingPhotos(id, order).catch(() => undefined);
        }
        return next;
      });
      setDirty(true);
    },
    [ensureDraft],
  );

  const pickFiles = useCallback(
    async (files: File[]) => {
      const room = 6 - photos.length;
      for (const file of files.slice(0, Math.max(room, 0))) {
        /* سوق-8: مفتاح فريد لكل بلاطة — الأسماء المتطابقة (image.jpg من
         * الهاتف) كانت تتصادم فتفقد البلاطات والمعلّقة معاً. */
        const tileId = newTileId();
        filesByTile.current.set(tileId, file);
        setPhotos(current => [
          ...current,
          { tileId, mediaId: null, fileName: file.name, url: null, status: "uploading" },
        ]);
        try {
          if (!navigator.onLine) throw new Error("offline");
          await uploadAndAttach(file, tileId);
        } catch (error) {
          /* ص7 (أمر 29/12/2026): 409 ملف المورد الناقص يُعرض برسالة صريحة
           * وزر فتح الورقة — كان يُطوى في status:"failed" الواحدة. */
          setPhotos(current =>
            current.map(entry =>
              entry.tileId === tileId
                ? {
                    ...entry,
                    status: "failed",
                    failReason: isVendorProfileError(error) ? "vendor_profile" : null,
                  }
                : entry,
            ),
          );
        }
      }
    },
    [photos.length, uploadAndAttach],
  );

  const retryPhoto = useCallback(
    async (tileId: string) => {
      const file = filesByTile.current.get(tileId);
      if (file === undefined) return;
      setPhotos(current =>
        current.map(entry =>
          entry.tileId === tileId ? { ...entry, status: "uploading", failReason: null } : entry,
        ),
      );
      try {
        await uploadAndAttach(file, tileId);
      } catch (error) {
        /* ص7: نفس التمييز في إعادة المحاولة. */
        setPhotos(current =>
          current.map(entry =>
            entry.tileId === tileId
              ? {
                  ...entry,
                  status: "failed",
                  failReason: isVendorProfileError(error) ? "vendor_profile" : null,
                }
              : entry,
          ),
        );
      }
    },
    [uploadAndAttach],
  );

  const removePhoto = useCallback(
    async (tileId: string) => {
      const tile = photos.find(photo => photo.tileId === tileId);
      filesByTile.current.delete(tileId);
      setPhotos(current => current.filter(photo => photo.tileId !== tileId));
      /* سوق-8: مرجع المسودة الواحد لا حالة info (كانت تغلقاً قديماً). */
      if (tile !== undefined && tile.mediaId !== null && draftId.current !== null) {
        await removeListingPhoto(draftId.current, tile.mediaId).catch(() => undefined);
      }
      setDirty(true);
    },
    [photos],
  );

  /** تقديم/تأخير: محلياً فوراً، وعلى الخادم حين الجميع مرفوع. */
  const movePhoto = useCallback(
    async (tileId: string, direction: -1 | 1) => {
      const index = photos.findIndex(photo => photo.tileId === tileId);
      const target = index + direction;
      if (index === -1 || target < 0 || target >= photos.length) return;
      const next = [...photos];
      [next[index], next[target]] = [next[target], next[index]];
      setPhotos(next);
      setDirty(true);
      if (draftId.current !== null && next.every(photo => photo.mediaId !== null)) {
        await reorderListingPhotos(
          draftId.current,
          next.map(photo => photo.mediaId as string),
        ).catch(() => undefined);
      }
    },
    [photos],
  );

  /* ─── الإرسال: حفظ ثم تحقق الخادم الكامل ثم الحالات ─── */

  const publish = useCallback(async (): Promise<SubmitOutcome> => {
    if (!navigator.onLine) return { kind: "offline" };
    try {
      const id = await ensureDraft();
      await putListingDraft(id, input);
      const submitted = await submitListingEditor(id);
      eraseLocalEditorDraft();
      return {
        kind: "ok",
        status: submitted.listing.status,
        revisionStatus: submitted.listing.revisionStatus,
      };
    } catch (error) {
      /* سوق-10 (المرحلة 1-ب): لا صمت بعد الآن — 400 أخطاء حقول (كما عند
       * التحقق)، و409/410 حالاتها، وغيره فشل يُعلن؛ وoffline للانقطاع
       * وفشل الشبكة نفسه حصراً (كان كل خطأ يعود offline فلا يظهر شيء). */
      if (!(error instanceof MarketEditorApiError)) return { kind: "offline" };
      /* رموز الخادم الكانونية (marketVendorV2): listing_duplicate و
       * listing_limit_reached — والتطابق على البنية لا على اللفظ. */
      if (
        error.status === 409 &&
        (error.code === "duplicate" || error.code === "listing_duplicate") &&
        error.duplicateOf !== null
      ) {
        return { kind: "duplicate", title: error.duplicateOf.title, id: error.duplicateOf.id };
      }
      if (error.status === 409 && (error.code === "limit" || error.code === "listing_limit_reached")) {
        return { kind: "limit", activeListings: 0 };
      }
      if (error.status === 410) return { kind: "unavailable" };
      /* سوق-24: الإصدار قديم — الإنشاء والإرسال يطلبان الموافقة أولاً. */
      if (error.status === 409 && error.code === "terms_outdated") return { kind: "terms" };
      if (error.status === 400) return { kind: "validation", errors: error.errors };
      return { kind: "failed" };
    }
  }, [ensureDraft, input]);

  /** أخطاء حقول الخادم عند الإرسال (تحقق كامل) — تعرض تحت الحقول. */
  const serverFieldErrors = useCallback((error: unknown): EditorFieldError[] => {
    if (error instanceof MarketEditorApiError && error.status === 400) return error.errors;
    return [];
  }, []);

  /* سوق-63: إغلاق المحرر لا يمسح مسودة الجهاز — تعود عند فتح الإعلان نفسه؛
   * المسح بعد نجاح الحفظ في الخادم حصراً. */
  const closeEditor = useCallback(() => {}, []);

  return {
    info,
    input,
    saving,
    saveFailed,
    patch,
    seedFromTemplate,
    fillFromAccount,
    photos,
    step,
    setStep,
    saved,
    dirty,
    offline,
    saveDraft,
    /* سوق-56 (أمر باقي السوق): المعرّف الراجع من ضمان المسودة — تستعمله
     * المعاينة بدل قراءة info القديمة بعد الحفظ. */
    ensureDraft,
    pickFiles,
    retryPhoto,
    removePhoto,
    movePhoto,
    publish,
    serverFieldErrors,
    closeEditor,
  };
}
