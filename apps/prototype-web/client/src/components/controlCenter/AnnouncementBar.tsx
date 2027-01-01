/**
 * مركز التحكم (أمر 2/1/2027 — الوكيل 2، البند 4): رسالة المستخدمين أعلى
 * التطبيق. النص والنشاط يقررهما الخادم (`switches.announcement` في رد
 * الجلسة: null حين لا رسالة أو خارج وقتها). هنا عرض نصي عادي فقط —
 * الروابط والشيفرة تظهر كنص — وزر إغلاق يخفيها على هذا الجهاز حتى يتغير
 * النص.
 */
import { useState } from "react";
import { useNetworkSession } from "@/app/useNetworkSession";
import {
  dismissAnnouncement,
  isAnnouncementDismissed,
} from "@/application/controlCenter/announcementDismissal";
import { Button, Notice } from "@/components/primitives";

export function AnnouncementBar() {
  const { session } = useNetworkSession();
  const [dismissedText, setDismissedText] = useState<string | null>(null);
  const announcement = session.switches?.announcement;
  if (announcement === null || announcement === undefined) return null;
  if (dismissedText === announcement.text || isAnnouncementDismissed(announcement.text)) return null;
  return (
    <Notice tone="info" className="announcement-bar" data-testid="announcement-bar">
      <span data-testid="announcement-text">{announcement.text}</span>
      <Button
        action="quiet"
        data-testid="announcement-close"
        onClick={() => {
          dismissAnnouncement(announcement.text);
          setDismissedText(announcement.text);
        }}
      >
        إغلاق
      </Button>
    </Notice>
  );
}
