"use client";

import { useId, useRef, useState } from "react";
import { AssetImage } from "@/components/AssetImage";
import type { SellerPlace } from "../../placeTypes";
import { Chip, plainButton } from "./fields";

/** 누르면 손님에게 보이는 모습을 팝업으로 연다. 손님 화면(features/nearby의 가게 상세와 견적)의 사진 자리를 흉내 낸다. 그 화면이 바뀌면 여기도 맞춘다. */
export function PhotoPreview({ place }: { place: SellerPlace }) {
  const ref = useRef<HTMLDialogElement>(null);
  const title = useId();
  /** 지금 보는 메뉴. null이면 가게 화면이다. */
  const [shownId, setShownId] = useState<string | null>(null);
  // 예약을 안 받는 메뉴는 손님에게 보이지 않는다
  const services = place.services.filter((service) => service.isActive);
  const service = services.find(({ serviceId }) => serviceId === shownId);
  const [cover, ...others] = place.photos;
  const isHotel = place.categories.includes("hotel");

  function open() {
    setShownId(null);
    ref.current?.showModal();
  }

  return (
    <>
      <button type="button" aria-haspopup="dialog" onClick={open} className={plainButton}>손님 화면 보기</button>
      <dialog ref={ref} aria-labelledby={title}
        className="m-auto max-h-[92dvh] w-[min(520px,94vw)] overflow-y-auto rounded-[20px] bg-white p-6 text-foreground shadow-2xl backdrop:bg-foreground/40">
        <div className="mb-4 flex items-center justify-between gap-2">
          <h2 id={title} className="text-lg font-bold">손님에게 이렇게 보여요</h2>
          <button type="button" aria-label="손님 화면 닫기" onClick={() => ref.current?.close()} className="size-9 shrink-0 cursor-pointer rounded-full text-xl hover:bg-(--field)">✕</button>
        </div>
        <div className="mb-4 flex flex-wrap gap-2">
          <Chip isOn={!service} onClick={() => setShownId(null)}>가게 화면</Chip>
          {services.map(({ serviceId, name }) => (
            <Chip key={serviceId} isOn={service?.serviceId === serviceId} onClick={() => setShownId(serviceId)}>{name}</Chip>
          ))}
        </div>
        {service ? (
          <div className="grid gap-3">
            <p className="text-base font-bold">{service.name}</p>
            {service.imageUrl && <AssetImage src={service.imageUrl} alt="" className="aspect-[2/1] w-full rounded-2xl object-cover" />}
            <p className="text-xs text-(--sub)">
              {service.imageUrl ? `맞춤 견적에서 이 ${isHotel ? "객실을" : "메뉴를"} 고르면 보여요.` : "사진이 없으면 이름만 보여요."}
            </p>
          </div>
        ) : (
          <div className="grid gap-3">
            {cover && <AssetImage src={cover.imageUrl} alt="" className="aspect-[2/1] w-full rounded-2xl object-cover" />}
            {others.length > 0 && (
              <div className="grid grid-cols-5 gap-2">
                {place.photos.map(({ photoId, imageUrl }) => (
                  <AssetImage key={photoId} src={imageUrl} alt="" className="aspect-[4/3] w-full rounded-lg object-cover" />
                ))}
              </div>
            )}
            <p className="text-xl font-bold">{place.name}</p>
            {place.description && <p className="line-clamp-3 text-sm whitespace-pre-line text-(--sub)">{place.description}</p>}
            {!cover && <p className="text-xs text-(--sub)">사진이 없으면 사진 자리 없이 보여요.</p>}
          </div>
        )}
      </dialog>
    </>
  );
}
