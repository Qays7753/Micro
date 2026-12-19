/**
 * useMyLocation — سوق Micro — الموجة 2 (أمر docs/market/orders/wave-2.md
 * الخطوة 6؛ 3.8 وMK-13): حالة «منطقتي» (مدينة ومنطقة اختيارية) — المسجل
 * يقرأها من الخادم (GET my-location) ويكتبها إليه (PUT)؛ والزائر موقعه في
 * رابط الصفحة وحده (معاملا my في filters — بلا نداء نقطة «منطقتي» إطلاقاً).
 * الحفظ يعيد الحالة الجديدة؛ وتغييرها من «غيّر» بجانب «منطقتي» (M-05 §3).
 */

import { useCallback, useEffect, useState } from "react";
import { useNetworkSession } from "@/app/useNetworkSession";
import { getMyLocation, putMyLocation, type MarketCityDto } from "@/application/market";
import type { LocationPick } from "./LocationSheet";

export interface MyLocationState {
  cityId: number | null;
  areaId: number | null;
}

export interface UseMyLocationResult {
  /** موقع «منطقتي» الحالي (null بلا موقع محفوظ). */
  myLocation: MyLocationState | null;
  /** اسم المدينة (للكابشن «إلى {المدينة}») — null بلا موقع. */
  cityName: string | null;
  signedIn: boolean;
  /** يحفظ الموقع — خادم للمسجل، ومعاودة رابط للزائر (المستدعي يكتب الرابط). */
  save: (pick: LocationPick, onUrlMyLocation: (next: MyLocationState) => void) => Promise<void>;
}

/** مدينة من قائمة المدن باسمها العربي. */
export function useMyLocation(cities: MarketCityDto[]): UseMyLocationResult {
  const { session, loading } = useNetworkSession();
  const signedIn = !loading && session.authenticated === true;
  const [serverLocation, setServerLocation] = useState<MyLocationState | null>(null);

  useEffect(() => {
    if (!signedIn) {
      setServerLocation(null);
      return;
    }
    let cancelled = false;
    getMyLocation()
      .then(result => {
        if (!cancelled)
          setServerLocation(result.cityId === null ? null : { cityId: result.cityId, areaId: result.areaId });
      })
      .catch(() => {
        if (!cancelled) setServerLocation(null);
      });
    return () => {
      cancelled = true;
    };
  }, [signedIn]);

  const save = useCallback(
    (pick: LocationPick, onUrlMyLocation: (next: MyLocationState) => void) => {
      if (!signedIn) {
        /* الزائر: موقعه في الرابط وحده — المستدعي يكتب my= (MK-13). */
        onUrlMyLocation({ cityId: pick.cityId, areaId: pick.areaId });
        return Promise.resolve();
      }
      return putMyLocation({ cityId: pick.cityId, areaId: pick.areaId }).then(result => {
        setServerLocation({ cityId: result.cityId, areaId: result.areaId });
      });
    },
    [signedIn],
  );

  const cityById = new Map(cities.map(city => [city.id, city] as const));
  const cityName =
    serverLocation === null || serverLocation.cityId === null
      ? null
      : (cityById.get(serverLocation.cityId)?.nameAr ?? null);

  return { myLocation: serverLocation, cityName, signedIn, save };
}
