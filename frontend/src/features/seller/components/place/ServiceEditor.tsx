"use client";

import { useState, type FormEvent } from "react";
import { Card, ErrorText } from "@/components/Card";
import { RoundCheckbox } from "@/components/RoundCheckbox";
import { saveService } from "../../placeApi";
import type { PlaceService, SellerPlace, ServiceDraft, ServiceType } from "../../placeTypes";
import { toServiceForm, toServiceInput } from "../../serviceForm";
import { ExtraOptions } from "./ExtraOptions";
import { InputField, plainButton, primaryButton } from "./fields";
import { PriceTable } from "./PriceTable";
import { useSave } from "./useSave";

type Props = {
  placeId: string;
  type: ServiceType;
  /** 저장된 메뉴면 고치고, 사진에서 읽은 초안이거나 없으면 새로 만든다. */
  service?: PlaceService | ServiceDraft;
  onCancel: () => void;
  onSaved: (place: SellerPlace) => void;
};

export function ServiceEditor({ placeId, type, service, onCancel, onSaved }: Props) {
  const [form, setForm] = useState(() => toServiceForm(type, service));
  const { isSaving, error, setError, save } = useSave();
  const serviceId = service && "serviceId" in service ? service.serviceId : null;
  const isGrooming = type === "grooming";
  const kind = isGrooming ? "메뉴" : "객실";
  const change = (values: Partial<typeof form>) => setForm({ ...form, ...values });

  function submit(event: FormEvent) {
    event.preventDefault();
    const result = toServiceInput(form);
    if ("error" in result) return setError(result.error);
    save(async () => onSaved(await saveService(placeId, serviceId, result.input)));
  }

  return (
    <form onSubmit={submit} className="grid gap-4">
      <Card title={serviceId ? `${kind} 고치기` : `새 ${kind}`}>
        <div className="grid gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <InputField label={`${kind} 이름`} placeholder={isGrooming ? "예: 전체 미용" : "예: 스탠다드룸"} value={form.name} maxLength={50} onChange={(event) => change({ name: event.target.value })} />
            {!isGrooming && <InputField label="객실 수" unit="개" value={form.capacity} onChange={(event) => change({ capacity: event.target.value })} />}
          </div>
          <InputField label="설명" value={form.description} maxLength={200} onChange={(event) => change({ description: event.target.value })} />
          <label className="flex min-h-11 w-fit cursor-pointer items-center gap-2 text-sm font-bold">
            <RoundCheckbox checked={form.isActive} onChange={(event) => change({ isActive: event.target.checked })} />
            예약 받기
          </label>
        </div>
      </Card>
      <PriceTable form={form} onChange={change} />
      <ExtraOptions extras={form.extras} isGrooming={isGrooming} onChange={(extras) => change({ extras })} />
      <ErrorText id="service-error">{error}</ErrorText>
      <div className="flex gap-2">
        <button type="submit" disabled={isSaving} className={primaryButton}>{isSaving ? "저장하는 중" : "저장"}</button>
        <button type="button" disabled={isSaving} onClick={onCancel} className={plainButton}>취소</button>
      </div>
    </form>
  );
}
