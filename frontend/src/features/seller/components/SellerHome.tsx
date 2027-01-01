"use client";

import { useConsults } from "./consults/ConsultContext";
import { ConsultsPage } from "./consults/ConsultsPage";
import { usePlace } from "./place/PlaceContext";
import { PlaceHome } from "./place/PlaceHome";
import { SellerDashboard } from "./SellerDashboard";

/** 미용실·호텔을 등록한 계정은 가게 홈을, 병원은 건강 상담을, 상품 판매자는 원래 대시보드를 본다. */
export function SellerHome() {
  const { place } = usePlace();
  const { consults } = useConsults();
  if (place) return <PlaceHome place={place} />;
  return consults ? <ConsultsPage consults={consults} /> : <SellerDashboard />;
}
