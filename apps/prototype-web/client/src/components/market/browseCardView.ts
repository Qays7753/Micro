/**
 * browseCardView — سوق-50 (أمر باقي السوق): التحويل الموحد لبطاقة التصفح
 * إلى بيانات البطاقة — كانت ثلاث نسخ متطابقة (الرئيسية والقسم والنتائج).
 * يجتاز أيقونة القسم الرئيسي (بديل الصورة عند فشلها أو غيابها — 3.7) وحالة
 * الحفظ و«إعلانك» كما أرسلهما الخادم.
 */
import type { BrowseListingCardDto } from "@/application/market";
import type { ListingCardData } from "./ListingCard";

export function browseCardToCardData(listing: BrowseListingCardDto): ListingCardData {
  return { ...listing, categoryIcon: listing.categoryIcon ?? null };
}
