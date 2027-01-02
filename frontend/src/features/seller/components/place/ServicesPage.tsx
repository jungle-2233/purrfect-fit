"use client";

import { useState } from "react";
import { Note } from "@/components/Card";
import { useToast } from "@/components/useToast";
import { currentServices, servicesLabel } from "../../placeTodos";
import type { PlaceService, PricePhotoRead, SellerPlace, ServiceDraft, ServiceType } from "../../placeTypes";
import { bandLabel, won } from "../../serviceForm";
import { SellerStatusBadge } from "../SellerStatusBadge";
import { plainButton } from "./fields";
import { PlacePage } from "./PlacePage";
import { PhotoDrafts } from "./PhotoDrafts";
import { PricePhotoButton } from "./PricePhotoButton";
import { ServiceEditor } from "./ServiceEditor";

export function ServicesPage() {
  return (
    <PlacePage title={(place) => servicesLabel(place.categories)} activeHref="/seller/services">
      {(place, setPlace) => <Services place={place} setPlace={setPlace} />}
    </PlacePage>
  );
}

function Services({ place, setPlace }: { place: SellerPlace; setPlace: (place: SellerPlace) => void }) {
  const [editing, setEditing] = useState<{ type: ServiceType; service?: PlaceService | ServiceDraft }>();
  const [read, setRead] = useState<PricePhotoRead>({ services: [], notes: [] });
  const { toast, showToast } = useToast();
  const services = currentServices(place);

  // 저장했거나 뺀 초안을 지운다. 마지막 초안이면 확인할 내용도 함께 지운다
  const dropDraft = (draft: PlaceService | ServiceDraft | undefined) =>
    setRead(({ services, notes }) => {
      const left = services.filter((one) => one !== draft);
      return { services: left, notes: left.length > 0 ? notes : [] };
    });

  return (
    <div className="grid max-w-3xl gap-4">
      <PhotoDrafts
        read={read}
        isEditing={Boolean(editing)}
        onOpen={(draft) => setEditing({ type: draft.serviceType, service: draft })}
        onDrop={dropDraft}
      />
      {/* 사진을 읽는 사이에 다른 메뉴를 열어도 결과를 받게 없애지 않고 숨긴다 */}
      <div hidden={Boolean(editing)} className="flex flex-wrap gap-2">
        {place.categories.includes("grooming") && (
          <button type="button" className={plainButton} onClick={() => setEditing({ type: "grooming" })}>+ 미용 메뉴 추가</button>
        )}
        {place.categories.includes("hotel") && (
          <button type="button" className={plainButton} onClick={() => setEditing({ type: "hotel" })}>+ 객실 추가</button>
        )}
        <PricePhotoButton placeId={place.placeId} hasDrafts={read.services.length > 0} onRead={setRead} />
      </div>
      {editing ? (
        <ServiceEditor
          placeId={place.placeId}
          type={editing.type}
          service={editing.service}
          onCancel={() => setEditing(undefined)}
          onSaved={(next) => {
            setPlace(next);
            dropDraft(editing.service);
            setEditing(undefined);
            showToast("저장했어요");
          }}
        />
      ) : (
        <>
          {services.length === 0 && <Note>아직 등록한 것이 없어요. 하나 이상 있어야 가게를 공개할 수 있어요.</Note>}
          <ul className="grid gap-3">
            {services.map((service) => (
              <li key={service.serviceId} className="flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-(--line) bg-white p-5">
                <div className="grid gap-1.5">
                  <h2 className="flex items-center gap-2 text-base font-bold">
                    {service.name}
                    {!service.isActive && <SellerStatusBadge tone="neutral" label="예약 안 받음" />}
                  </h2>
                  <PriceLines service={service} />
                </div>
                <button type="button" aria-label={`${service.name} 고치기`} className={plainButton}
                  onClick={() => setEditing({ type: service.serviceType, service })}>
                  고치기
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {toast}
    </div>
  );
}

function PriceLines({ service }: { service: PlaceService }) {
  const bands = service.weightPricing ?? [{ overKg: null, maxKg: null, price: service.price, durationMinutes: service.durationMinutes }];
  return (
    <ul className="grid gap-0.5 text-sm text-(--sub)">
      {bands.map((band, index) => (
        <li key={index}>
          {bandLabel(band.overKg, band.maxKg)} <strong className="text-foreground">{won(band.price)}</strong>
          {band.durationMinutes ? ` · ${band.durationMinutes}분` : " · 1박"}
        </li>
      ))}
      {service.extraOptions.length > 0 && <li className="text-xs">추가금: {service.extraOptions.map((extra) => extra.name).join(", ")}</li>}
    </ul>
  );
}
