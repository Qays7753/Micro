/**
 * QuickActions — صف الأفعال في رئيسية السوق (الموجة 1؛ مواصفة الشاشات M-01
 * والقرار 2 والكونسبت §5): «أضف إعلاناً» المميزة أولاً (الزر الأبرز)، ثم
 * «إعلاناتي». «المحفوظة» محذوفة مؤقتاً بقرار
 * MK-10 (اعتماد الموجة 1): بلاطة بلا فعل حتى موجتها (M-11) تُحذف إلى
 * الموجة 6 وتعود كما في المواصفة — نصها باقٍ في الكتالوج غير مستعمل
 * بتعليق M-11 حتى لا يُحذف من الكتالوج. الزائر يرى الأوراق نفسها وكل
 * ضغطة تفتح طلب الدخول القائم — التوجيه تملكه الصفحة (المستخدم مسجل
 * يذهب لشاشته، والزائر يفتح الدخول). أسماء المزايا من القاموس.
 */

import { ClipboardList } from "lucide-react";
import { t } from "@/application/market/strings";
import { MARKET_ICONS } from "./marketIcons";

export interface QuickActionsProps {
  /** «أضف إعلاناً» — المميزة أولاً. */
  onAddListing: () => void;
  /** «إعلاناتي». */
  onMyListings: () => void;
}

export function QuickActions({ onAddListing, onMyListings }: QuickActionsProps) {
  const AddIcon = MARKET_ICONS.add;
  const ListingsIcon = ClipboardList;
  return (
    <nav
      className="market-quick-actions"
      data-testid="market-quick-actions"
      role="group"
      aria-label={t("mk.a11y.quick_actions")}
    >
      <button
        type="button"
        className="market-action-tile market-action-tile--featured"
        onClick={onAddListing}
      >
        <AddIcon size={24} strokeWidth={2} aria-hidden="true" />
        <span className="market-action-tile__name">{t("mk.qa.add")}</span>
      </button>
      <button type="button" className="market-action-tile" onClick={onMyListings}>
        <ListingsIcon size={24} strokeWidth={1.5} aria-hidden="true" data-testid="market-action-mine" />
        <span className="market-action-tile__name">{t("mk.qa.mine")}</span>
      </button>
    </nav>
  );
}
