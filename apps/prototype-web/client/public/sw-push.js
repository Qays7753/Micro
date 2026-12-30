/**
 * معالج دفعات Web Push (أمر ما قبل الإطلاق 5.2 — SYS-31/02/39): يُحمَّل في
 * عامل الخدمة عبر workbox.importScripts من vite.config.ts — ليس جزءًا من
 * بناء الوحدات ولا من الكاش المسبق (globIgnores) ولا يحمل أي بيانات
 * مالية؛ نصّ الحمولة صغير من نصوص الكتالوج (title/body/url/tag).
 *
 * push: يعرض الإشعار بعنوان الحمولة وجسمها؛ بلا حمولة صالحة → النص العام
 * «لديك جديد في Micro» ويفتح /notifications (ش5 — أمر مركز إشعارات واحد
 * 29/12/2026: الرابط الاحتياطي المركز الواحد).
 *
 * notificationclick: يفتح الرابط في نافذة قائمة أو يركزها إن كانت مفتوحة
 * على المسار نفسه؛ لا تنقّل إلى الإشعارات أبدًا. ش5: المقارنة المسار
 * كاملًا مع معاملات الرابط — كان indexOf يُطابق /v2/notifications/setup
 * خطأً عند رابط /v2/notifications.
 */
(function () {
  "use strict";

  var FALLBACK_TITLE = "لديك جديد في Micro";
  var FALLBACK_URL = "/notifications";

  function payloadOf(event) {
    if (!event.data) return null;
    try {
      var payload = event.data.json();
      if (payload === null || typeof payload !== "object") return null;
      return payload;
    } catch (error) {
      return null;
    }
  }

  self.addEventListener("push", function (event) {
    var title = FALLBACK_TITLE;
    var url = FALLBACK_URL;
    var options = {};
    var payload = payloadOf(event);
    if (payload !== null) {
      if (typeof payload.title === "string" && payload.title.length > 0) title = payload.title;
      if (typeof payload.body === "string" && payload.body.length > 0) options.body = payload.body;
      if (typeof payload.tag === "string" && payload.tag.length > 0) options.tag = payload.tag;
      if (typeof payload.url === "string" && payload.url.indexOf("/") === 0) url = payload.url;
    }
    options.data = { url: url };
    event.waitUntil(self.registration.showNotification(title, options));
  });

  /** مسار النافذة كاملًا (pathname + search) — للمقارنة الحرفية بالرابط. */
  function currentPathOf(client) {
    if (typeof client.url !== "string") return null;
    try {
      var parsed = new URL(client.url);
      return parsed.pathname + parsed.search;
    } catch (error) {
      return null;
    }
  }

  self.addEventListener("notificationclick", function (event) {
    event.notification.close();
    var data = event.notification.data;
    var url = data && typeof data.url === "string" && data.url.indexOf("/") === 0 ? data.url : FALLBACK_URL;
    event.waitUntil(
      self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (windows) {
        for (var i = 0; i < windows.length; i += 1) {
          var client = windows[i];
          var path = currentPathOf(client);
          /* المسار كاملًا مع المعاملات حرفيًا — /v2/notifications/setup
           * لا تطابق /notifications ولا العكس (ش5). */
          if (path !== null && path === url) {
            if (typeof client.focus === "function") return client.focus();
          }
        }
        return self.clients.openWindow(url);
      }),
    );
  });
})();
