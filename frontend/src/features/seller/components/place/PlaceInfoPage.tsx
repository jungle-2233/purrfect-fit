"use client";

import { useState, type FormEvent } from "react";
import { Card, ErrorText } from "@/components/Card";
import { useToast } from "@/components/useToast";
import { EMPTY_ADDRESS, toAddressUpdate } from "../../placeAddress";
import { updatePlace } from "../../placeApi";
import type { PlaceUpdate, SellerPlace } from "../../placeTypes";
import { AddressField } from "./AddressField";
import { CategoryChips } from "./CategoryChips";
import { Chip, InputField, primaryButton, TextArea } from "./fields";
import { PlacePage } from "./PlacePage";
import { PlacePhotos } from "./PlacePhotos";
import { useSave } from "./useSave";

const BOOKING_MODES = [
  { value: "auto", label: "바로 확정", detail: "빈자리가 있으면 예약이 바로 확정돼요." },
  { value: "manual", label: "확인 후 확정", detail: "예약 신청을 보고 직접 수락하거나 거절해요." },
] as const;

export function PlaceInfoPage() {
  return (
    <PlacePage title="가게 정보" activeHref="/seller/place">
      {(place, setPlace) => (
        <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
          <InfoForm place={place} setPlace={setPlace} />
          <PlacePhotos place={place} setPlace={setPlace} />
        </div>
      )}
    </PlacePage>
  );
}

function InfoForm({ place, setPlace }: { place: SellerPlace; setPlace: (place: SellerPlace) => void }) {
  const [form, setForm] = useState({
    name: place.name,
    categories: place.categories,
    description: place.description ?? "",
    phone: place.phone ?? "",
    bookingMode: place.bookingMode,
    groomingCapacity: place.groomingCapacity ? String(place.groomingCapacity) : "",
    checkInTime: place.checkInTime?.slice(0, 5) ?? "",
    checkOutTime: place.checkOutTime?.slice(0, 5) ?? "",
    requirements: place.requirements.join("\n"),
    cancelPolicy: place.cancelPolicy ?? "",
  });
  const [address, setAddress] = useState(EMPTY_ADDRESS);
  const { isSaving, error, setError, save } = useSave();
  const { toast, showToast } = useToast();
  const isSalon = form.categories.includes("grooming");
  const isHotel = form.categories.includes("hotel");
  const change = (values: Partial<typeof form>) => setForm({ ...form, ...values });

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!form.name.trim()) return setError("가게 이름을 적어 주세요.");
    // 전에 둘 다 고른 가게는 하나를 골라야 저장된다
    if (form.categories.length !== 1) return setError("업종을 하나만 골라 주세요.");
    const capacity = form.groomingCapacity.trim();
    if (isSalon && capacity && !/^[1-9]\d{0,2}$/.test(capacity)) {
      return setError("동시에 받는 마릿수는 1 이상의 숫자로 적어 주세요.");
    }
    if (address.query.trim() && !address.picked) {
      return setError("주소 찾기를 누르고 목록에서 주소를 골라 주세요.");
    }
    const body: Partial<PlaceUpdate> = {
      name: form.name.trim(),
      categories: form.categories,
      description: form.description.trim() || null,
      phone: form.phone.trim() || null,
      bookingMode: form.bookingMode,
      groomingCapacity: isSalon && capacity ? Number(capacity) : null,
      checkInTime: (isHotel && form.checkInTime) || null,
      checkOutTime: (isHotel && form.checkOutTime) || null,
      requirements: form.requirements.split("\n").map((line) => line.trim()).filter(Boolean),
      cancelPolicy: form.cancelPolicy.trim() || null,
      ...toAddressUpdate(address),
    };
    save(async () => {
      setPlace(await updatePlace(place.placeId, body));
      setAddress(EMPTY_ADDRESS);
      showToast("가게 정보를 저장했어요");
    });
  }

  return (
    <form onSubmit={submit} className="grid min-w-0 gap-4">
      <Card title="기본 정보">
        <div className="grid gap-4">
          <CategoryChips value={form.categories} onChange={(categories) => change({ categories })} />
          <div className="grid gap-4 sm:grid-cols-2">
            <InputField label="가게 이름" value={form.name} maxLength={50} onChange={(event) => change({ name: event.target.value })} />
            <InputField label="전화번호" type="tel" value={form.phone} maxLength={20} onChange={(event) => change({ phone: event.target.value })} />
          </div>
          <TextArea label="가게 소개" value={form.description} maxLength={500} onChange={(event) => change({ description: event.target.value })} />
          <AddressField saved={place.address} draft={address} onChange={setAddress} />
        </div>
      </Card>

      <Card title="예약 받는 방식">
        <div className="grid gap-4">
          <fieldset>
            <legend className="mb-1.5 text-xs text-(--sub)">예약 확정 방식</legend>
            <div className="flex flex-wrap gap-2">
              {BOOKING_MODES.map(({ value, label }) => (
                <Chip key={value} isOn={form.bookingMode === value} onClick={() => change({ bookingMode: value })}>{label}</Chip>
              ))}
            </div>
            <p className="mt-2 text-xs text-(--sub)">{BOOKING_MODES.find(({ value }) => value === form.bookingMode)?.detail}</p>
          </fieldset>
          <div className="grid gap-4 sm:grid-cols-3">
            {isSalon && (
              <InputField label="같은 시간에 미용하는 마릿수" unit="마리" value={form.groomingCapacity} onChange={(event) => change({ groomingCapacity: event.target.value })} />
            )}
            {isHotel && (
              <>
                <InputField label="입실 시각" type="time" value={form.checkInTime} onChange={(event) => change({ checkInTime: event.target.value })} />
                <InputField label="퇴실 시각" type="time" value={form.checkOutTime} onChange={(event) => change({ checkOutTime: event.target.value })} />
              </>
            )}
          </div>
        </div>
      </Card>

      <Card title="보호자에게 알릴 내용">
        <div className="grid gap-4">
          <TextArea label="이용 조건 (한 줄에 하나씩)" placeholder="예: 종합백신을 맞은 아이만 이용할 수 있어요" value={form.requirements} onChange={(event) => change({ requirements: event.target.value })} />
          <TextArea label="취소 규정" placeholder="예: 이용 전날까지 무료로 취소할 수 있어요" value={form.cancelPolicy} maxLength={500} onChange={(event) => change({ cancelPolicy: event.target.value })} />
        </div>
      </Card>

      <ErrorText id="place-info-error">{error}</ErrorText>
      <div><button type="submit" disabled={isSaving} className={primaryButton}>{isSaving ? "저장하는 중" : "저장"}</button></div>
      {toast}
    </form>
  );
}
