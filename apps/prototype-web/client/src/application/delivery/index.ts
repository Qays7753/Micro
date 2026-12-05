/**
 * باب بيت ديليفري (EX-D18 + خطة التسليم 2أ): تجربة صاحب المشروع وبوابة
 * السائق للقائم v1، وأسطح ديليفري v2 الجديدة (حالة المفتاح والمشروعات
 * الموحدة وصندوق الإشعارات وإشعار التجربة). الحصرية قانونية لكل استهلاك
 * من الواجهة (R6/STR-615 — الباب `application/<house>/index.ts` حصراً)،
 * وv1 يبقى كما هو حتى إزالته في الجزء 4ب. توسيع سطحه تعديل مقصود بنفس
 * الـPR (PC-3). لا كتابة تخزين محلي ولا أي أثر مالي من هذا البيت (OD12).
 * الكتالوج `strings` بابه الخاص (`@/application/delivery/strings`).
 */
export {
  answerContactAttempt,
  attachDriverEvidence,
  cancelDeliveryRequest,
  confirmDeliveryOutcome,
  confirmStatement,
  createDeliveryRequest,
  declareCollection,
  decideDeliveryChange,
  decideDeliveryConsent,
  decideDeliveryQuote,
  driverAcceptRequest,
  driverCancelBeforePickup,
  driverDeclare,
  driverDeclineRequest,
  driverRequestDetail,
  driverSubmitQuote,
  fetchBookingDetail,
  fetchDriverDirectory,
  fetchDriverPortal,
  fetchDriverRequests,
  fetchDriverStatements,
  fetchOwnerOverview,
  fetchOwnerStatements,
  proposeDeliveryChange,
  proposeDeliveryConsent,
  rateDeliveryBooking,
  recordDeliveryInstructions,
  reportNoShow,
  revokeRecipientConsent,
  submitDriverStatement,
  submitDeliveryRequest,
  submitDriverApplication,
  toggleSavedDriver,
  upsertDriverProfileDraft,
  upsertDriverVehicleDraft,
  setAcceptingNew,
  uploadDriverEvidence,
  uploadVehicleProof,
  withdrawDeliveryChange,
  withdrawDeliveryConsent,
} from "./deliveryService";
export type {
  BookingDetail,
  DriverDirectoryEntryDto,
  DriverPortalState,
  DriverRequestSummary,
  DriverStatementSummary,
  OwnerRequestSummary,
} from "./deliveryService";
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
