/**
 * باب بيت ديليفري (EX-D18 + خطة التسليم 2أ → 4ب): أسطح ديليفري v2 حصراً
 * (حالة المفتاح والمشروعات الموحدة وصندوق الإشعارات والطلب والحجز
 * والتنفيذ والتقييم والإدارة). القائم v1 أُزيل كاملاً في الجزء 4ب (ملحق
 * م.2: صفحاته ومساراته الخادمية وخدمته). الحصرية قانونية لكل استهلاك من
 * الواجهة (R6/STR-615 — الباب `application/<house>/index.ts` حصراً).
 * توسيع سطحه تعديل مقصود بنفس الـPR (PC-3). لا كتابة تخزين محلي ولا أي
 * أثر مالي من هذا البيت (OD12). الكتالوج `strings` بابه الخاص
 * (`@/application/delivery/strings`).
 */
/* الجزء 4ب (08/12/2026 — ملحق م.2 وإزالة القديم): باب v1 بالكامل
 * (deliveryService.ts والوظائف الأربعون أعلاه وأنواعه) حُذف مع صفحاته
 * الخادمية والمحلية — البيت الآن أسطح v2 حصراً. */
export {
  type DeliveryV2Settings,
  type DeliveryV2State,
  type DeliveryV2Project,
  type DeliveryNotification,
  type TestNotificationResult,
  fetchDeliveryV2State,
  fetchDeliveryV2Projects,
  createDeliveryV2Project,
  fetchDeliveryNotifications,
  markDeliveryNotificationsRead,
  sendDeliveryTestNotification,
  isDeliveryV2Closed,
} from "./deliveryV2Service";
export {
  type DeliveryVehicleType,
  type DeliveryRouteDay,
  type DriverDraft,
  type DriverStateView,
  type AdminQueueCounts,
  type AdminApplicationRow,
  type AdminApplicationDetail,
  type AdminChangeRow,
  type AdminChangeDetail,
  type AdminDriverRowDto,
  type AdminDriverLogDto,
  type AdminSearchResultsDto,
  type SuspendImpactDto,
  type DriverDuplicateDto,
  type EvidenceDecisionInput,
  type DriverRouteView,
  type DriverPriceView,
  DELIVERY_GOVERNORATES,
  DELIVERY_VEHICLE_TYPES,
  DELIVERY_ROUTE_DAYS,
  vehicleTypeLabel,
  vehicleTypeCarries,
  relativeSince,
  fetchDeliveryDriverState,
  saveDeliveryDriverStep,
  submitDeliveryDriverApplication,
  setDeliveryAcceptingNew,
  saveDeliveryDriverPrices,
  saveDeliveryDriverRoute,
  deleteDeliveryDriverRoute,
  setDeliveryRouteWeek,
  saveDeliveryWorkArea,
  saveDeliveryFullDay,
  submitDeliveryProfileEdit,
  uploadDeliveryMedia,
  fetchDeliveryAdminQueue,
  fetchDeliveryApplications,
  fetchDeliveryApplication,
  acceptDeliveryApplication,
  rejectDeliveryApplication,
  fetchDeliveryProfileChange,
  acceptDeliveryProfileChange,
  rejectDeliveryProfileChange,
  fetchDeliveryAdminDrivers,
  fetchDeliveryDriverLog,
  fetchSuspendImpact,
  suspendDeliveryDriver,
  reactivateDeliveryDriver,
  warnDeliveryDriver,
  deliveryAdminSearch,
} from "./deliveryDriverV2Service";

// ─── الجزء 3ب (الدليل والحجز والرد): بيت خدمة الحجز — الأسماء المتزاحمة
// مع v1 مسماة بالاسم المؤهل (fetchDeliveryV2DriverRequests) حصراً.
export {
  type DirectoryCard as DeliveryV2DirectoryCard,
  type DirectoryResult as DeliveryV2DirectoryResult,
  type DriverPublicProfile as DeliveryV2DriverPublicProfile,
  type BookingDraftInput as DeliveryV2BookingDraftInput,
  type DraftAnalysis as DeliveryV2DraftAnalysis,
  type BookingRow as DeliveryV2BookingRow,
  type BookingDetail as DeliveryV2BookingDetail,
  type BookingContext as DeliveryV2BookingContext,
  fetchDirectory,
  fetchDriverEntry,
  fetchDriverProfile,
  toggleDirectoryFavorite,
  sendRouteRequest,
  fetchBookingContext,
  saveBookingProfile,
  recordBookingConsent,
  analyzeBookingDraft,
  sendBookingRequest,
  modifyBookingRequest,
  fetchOwnerBookings,
  fetchBooking,
  approveBookingPrice,
  rejectBookingPrice,
  cancelBooking,
  fetchDriverRequests as fetchDeliveryV2DriverRequests,
  fetchDriverRequestDetail,
  /* M-10 (أمر 26/12/2026): رئيسية واجهة السائق عند الفتح. */
  driverSurfaceHome,
  driverApproveRequest,
  driverApologizeRequest,
  fetchDriverWork,
  suspendProjectDeliveryApi,
  restoreProjectDeliveryApi,
} from "./deliveryBookingV2Service";

// ─── الجزء 3ج (التنفيذ والإغلاق والمال): بيت خدمة التنفيذ — أوراق الطرفين
// والمال وطابور الإدارة وطابور انقطاع السائق الأربع (G-07 — الطابور عبر
// المهايئ المسجل storage/delivery/offlineOutboxStorage حصرًا).
export {
  type SheetOutcome as DeliveryV2SheetOutcome,
  type ExecutionBookingRow as DeliveryV2ExecutionBookingRow,
  type ExecutionBookingDetail as DeliveryV2ExecutionBookingDetail,
  type OwnerBalances as DeliveryV2OwnerBalances,
  type DriverBalanceDetail as DeliveryV2DriverBalanceDetail,
  type BookingMoneyRow as DeliveryV2BookingMoneyRow,
  type AdminCaseRowView as DeliveryV2AdminCaseRowView,
  type AdminCaseQueue as DeliveryV2AdminCaseQueue,
  type AdminCaseDetailView as DeliveryV2AdminCaseDetailView,
  ownerRecordNoShow,
  ownerConfirmArrival,
  ownerReportNotArrived,
  ownerReportProblem,
  ownerConfirmCompletion,
  fileDeliveryReport,
  fetchOwnerBalances,
  fetchDriverBalance,
  ownerConfirmMoneyReceipt,
  fetchMoneyPreview,
  fetchAdminCases,
  fetchAdminCase,
  adminCloseCase,
  adminNoShowDecision,
  adminCloseBooking,
  adminNotify,
  fetchAdminProject,
  type AdminProjectView as DeliveryV2AdminProjectView,
  queueDriverSheet,
  flushOutbox,
  readOutbox,
  clearOutbox,
  driverObjectNoShow,
  driverHandOverMoney,
  driverCancelAfterConfirm,
} from "./deliveryExecutionV2Service";
export { fetchDriverLog, objectRating, submitRating } from "./deliveryRatingV2Service";
export type {
  DeliveryV2DriverLog,
  DeliveryV2DriverMoneyProject,
  DeliveryV2Reputation,
  DeliveryV2RatingReceipt,
} from "./deliveryRatingV2Service";

// ─── الجزء 4أ (الدفعة الثانية): G-08 وD-07 وO-14 والأدوات الإدارية ───
export {
  type OpenProposalView as DeliveryV2OpenProposal,
  type ProposalReceipt as DeliveryV2ProposalReceipt,
  type ApproveAllResult as DeliveryV2ApproveAllResult,
  type DriverPickRow as DeliveryV2DriverPickRow,
  type DriverPickList as DeliveryV2DriverPickList,
  type RepeatFlagRow as DeliveryV2RepeatFlagRow,
  type DriverDocumentRow as DeliveryV2DriverDocumentRow,
  type RouteRequestRow as DeliveryV2RouteRequestRow,
  createProposal,
  answerProposal,
  driverApproveAll,
  fetchDriverPickList,
  adminRatingDecision,
  fetchAdminFlags,
  adminIgnoreFlags,
  fetchAdminDocuments,
  fetchAdminRouteRequests,
} from "./deliveryPart4aService";

/* 6.2 (أمر ما قبل الإطلاق — SYS-43/91/94): مشاركة ملف السائق العام
 * (مشاركة الجهاز + نسخ احتياطي) — باب البيت للواجهة (R6/STR-615). */
export {
  type DriverProfileShareOutcome,
  driverProfileShareUrl,
  shareDriverProfile,
} from "./shareDriverProfile";
