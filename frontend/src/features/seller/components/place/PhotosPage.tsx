"use client";

import { useState } from "react";
import { AssetImage } from "@/components/AssetImage";
import { Card, ErrorText, Note } from "@/components/Card";
import { useConfirm } from "@/components/useConfirm";
import { useToast } from "@/components/useToast";
import { checkPhoto, PHOTO_GUIDE, shrinkPhoto } from "@/lib/photo";
import { addPlacePhoto, deletePlacePhoto, deleteServicePhoto, setCoverPhoto, setServicePhoto } from "../../placeApi";
import { currentServices } from "../../placeTodos";
import type { SellerPlace } from "../../placeTypes";
import { plainButton, textButton } from "./fields";
import { PhotoPicker } from "./PhotoPicker";
import { PhotoPreview } from "./PhotoPreview";
import { PlacePage } from "./PlacePage";
import { useSave } from "./useSave";

const MAX_PHOTOS = 5; // 서버의 MAX_PHOTOS와 같다
const TILE_BUTTON = "min-h-8 cursor-pointer rounded-lg bg-white/90 px-2 text-xs font-bold text-(--brand) hover:bg-white disabled:cursor-default disabled:opacity-50";

export function PhotosPage() {
  return (
    <PlacePage title="사진" activeHref="/seller/photos">
      {(place, setPlace) => <Photos place={place} setPlace={setPlace} />}
    </PlacePage>
  );
}

function Photos({ place, setPlace }: { place: SellerPlace; setPlace: (place: SellerPlace) => void }) {
  /** 미리보기에서 보는 메뉴. null이면 가게 화면이다. */
  const [shownId, setShownId] = useState<string | null>(null);
  const { isSaving, error, setError, save } = useSave();
  const { toast, showToast } = useToast();
  const { confirm, dialog } = useConfirm();
  const { placeId, photos } = place;
  const services = currentServices(place);
  const menuName = place.categories.includes("hotel") ? "객실" : "메뉴";

  function apply(next: SellerPlace, message: string, serviceId: string | null) {
    setPlace(next);
    setShownId(serviceId);
    showToast(message);
  }

  function change(work: () => Promise<SellerPlace>, message: string, serviceId: string | null = null) {
    void save(async () => apply(await work(), message, serviceId));
  }

  function upload(photo: File, send: (photo: string) => Promise<SellerPlace>, serviceId: string | null = null) {
    const problem = checkPhoto(photo);
    if (problem) return setError(problem);
    void save(async () => {
      const shrunk = await shrinkPhoto(photo).catch(() => null);
      if (!shrunk) return setError("사진을 읽지 못했어요. 다른 사진을 골라 주세요.");
      apply(await send(shrunk), "사진을 올렸어요", serviceId);
    });
  }

  async function remove(name: string, work: () => Promise<SellerPlace>, serviceId: string | null = null) {
    const isOk = await confirm(`${name} 사진을 지울까요?`, "지우기", { detail: "지운 사진은 되돌릴 수 없어요.", isDanger: true });
    if (isOk) change(work, "사진을 지웠어요", serviceId);
  }

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
      {dialog}
      <div className="grid min-w-0 gap-4">
        <div className="empty:hidden"><ErrorText id="place-photos-error">{error}</ErrorText></div>
        <Card title="가게 사진">
          <p className="mb-3 text-xs text-(--sub)">맨 앞 사진이 대표 사진이에요 · {photos.length} / {MAX_PHOTOS}장 · {PHOTO_GUIDE}</p>
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {photos.map(({ photoId, imageUrl }, index) => (
              <li key={photoId} className="relative aspect-square overflow-hidden rounded-xl border border-(--line)">
                <AssetImage src={imageUrl} alt={`가게 사진 ${index + 1}`} className="size-full object-cover" />
                <div className="absolute inset-x-1.5 bottom-1.5 flex items-center justify-between gap-1">
                  {index === 0 ? (
                    <span className="rounded-lg bg-(--brand) px-2 py-1.5 text-xs font-bold text-white">대표</span>
                  ) : (
                    <button type="button" disabled={isSaving} aria-label={`가게 사진 ${index + 1}을 대표 사진으로`} className={TILE_BUTTON}
                      onClick={() => change(() => setCoverPhoto(placeId, photoId), "대표 사진을 바꿨어요")}>
                      대표로
                    </button>
                  )}
                  <button type="button" disabled={isSaving} aria-label={`가게 사진 ${index + 1} 지우기`} className={TILE_BUTTON}
                    onClick={() => remove("이", () => deletePlacePhoto(placeId, photoId))}>
                    지우기
                  </button>
                </div>
              </li>
            ))}
            {photos.length < MAX_PHOTOS && (
              <li>
                <PhotoPicker label="가게 사진 추가" isDisabled={isSaving}
                  onPick={(photo) => upload(photo, (file) => addPlacePhoto(placeId, file))}
                  className="grid aspect-square w-full cursor-pointer place-items-center rounded-xl border border-dashed border-(--sub) bg-(--field) text-sm font-bold text-(--brand)">
                  + 사진 추가
                </PhotoPicker>
              </li>
            )}
          </ul>
        </Card>

        <Card title={`${menuName} 사진`}>
          <p className="mb-1 text-xs text-(--sub)">{menuName}마다 한 장씩 넣어요.</p>
          {services.length === 0 && <Note>아직 등록한 {menuName}{menuName === "객실" ? "이" : "가"} 없어요.</Note>}
          <ul className="divide-y divide-(--line)">
            {services.map(({ serviceId, name, imageUrl, isActive }) => (
              <li key={serviceId} className="flex flex-wrap items-center gap-3 py-3">
                <span className="grid size-16 shrink-0 place-items-center overflow-hidden rounded-xl bg-(--field) text-xs text-(--sub)">
                  {imageUrl ? <AssetImage src={imageUrl} alt={`${name} 사진`} className="size-full object-cover" /> : "없음"}
                </span>
                <span className="min-w-28 flex-1 text-sm font-bold">
                  {name}
                  {!isActive && <span className="block text-xs font-normal text-(--sub)">예약 안 받음</span>}
                </span>
                {imageUrl && (
                  <button type="button" disabled={isSaving} aria-label={`${name} 사진 지우기`} className={textButton}
                    onClick={() => remove(`${name}의`, () => deleteServicePhoto(placeId, serviceId), serviceId)}>
                    지우기
                  </button>
                )}
                <PhotoPicker label={`${name} 사진 ${imageUrl ? "바꾸기" : "넣기"}`} isDisabled={isSaving} className={plainButton}
                  onPick={(photo) => upload(photo, (file) => setServicePhoto(placeId, serviceId, file), serviceId)}>
                  {imageUrl ? "바꾸기" : "사진 넣기"}
                </PhotoPicker>
              </li>
            ))}
          </ul>
        </Card>
      </div>
      <PhotoPreview place={place} shownId={shownId} onShow={setShownId} />
      <p role="status" className="sr-only">{isSaving ? "저장하는 중이에요" : ""}</p>
      {toast}
    </div>
  );
}
