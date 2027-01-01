"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Card, ErrorText } from "@/components/Card";
import { addAvailability, deleteAvailability, fetchAvailability } from "../../placeApi";
import { periodText, toPeriod } from "../../placeHours";
import { currentServices } from "../../placeTodos";
import type { Availability, SellerPlace } from "../../placeTypes";
import { InputField, plainButton, SelectField, textButton } from "./fields";
import { useSave } from "./useSave";

const EMPTY = { serviceId: "", firstDay: "", lastDay: "", capacity: "0", reason: "" };

/** 평소와 다른 날. 가게 전체는 휴무만, 메뉴나 객실은 받을 수량까지 바꿀 수 있다. */
export function ClosedDays({ place }: { place: SellerPlace }) {
  const [rows, setRows] = useState<Availability[]>();
  const [form, setForm] = useState(EMPTY);
  const { isSaving, error, setError, save } = useSave();
  const { placeId, services } = place;
  const change = (values: Partial<typeof form>) => setForm({ ...form, ...values });

  useEffect(() => {
    let active = true;
    fetchAvailability(placeId)
      .then((all) => {
        // 지난 휴무는 고칠 일이 없어 보여 주지 않는다
        if (active) setRows(all.filter((row) => Date.parse(row.endsAt) > Date.now()));
      })
      .catch(() => {
        if (active) setError("휴무 목록을 불러오지 못했어요. 화면을 새로고침해 주세요.");
      });
    return () => {
      active = false;
    };
  }, [placeId, setError]);

  function submit(event: FormEvent) {
    event.preventDefault();
    const lastDay = form.lastDay || form.firstDay;
    if (!form.firstDay || lastDay < form.firstDay) return setError("첫날과 마지막 날을 확인해 주세요.");
    if (form.serviceId && !/^\d{1,3}$/.test(form.capacity.trim())) return setError("받을 수량은 0 이상의 숫자로 적어 주세요.");
    save(async () => {
      const added = await addAvailability(placeId, {
        ...toPeriod(form.firstDay, lastDay),
        serviceId: form.serviceId || null,
        capacity: form.serviceId ? Number(form.capacity) : 0,
        reason: form.reason.trim() || null,
      });
      setRows((all = []) => [...all, added].sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt)));
      setForm(EMPTY);
    });
  }

  const targetName = (serviceId: string | null) =>
    serviceId ? (services.find((service) => service.serviceId === serviceId)?.name ?? "지운 메뉴") : "가게 전체";

  return (
    <Card title="휴무 · 수량 변경">
      {rows && rows.length > 0 && (
        <ul className="mb-4 grid divide-y divide-(--line) rounded-xl border border-(--line)">
          {rows.map((row) => (
            <li key={row.availabilityId} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
              <span>
                <strong>{periodText(row)}</strong> {targetName(row.serviceId)} {row.capacity === 0 ? "휴무" : `${row.capacity}개만 받기`}
                {row.reason && <span className="ml-2 text-xs text-(--sub)">{row.reason}</span>}
              </span>
              <button type="button" disabled={isSaving} aria-label={`${periodText(row)} ${targetName(row.serviceId)} 지우기`} className={textButton}
                onClick={() => save(async () => {
                  await deleteAvailability(placeId, row.availabilityId);
                  setRows((all) => all?.filter((one) => one !== row));
                })}>
                지우기
              </button>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={submit} className="grid gap-4">
        <div className="grid gap-4 sm:grid-cols-3">
          <SelectField label="무엇을 바꿀까요?" value={form.serviceId} onChange={(event) => change({ serviceId: event.target.value })}>
            <option value="">가게 전체 휴무</option>
            {currentServices(place).map((service) => <option key={service.serviceId} value={service.serviceId}>{service.name}</option>)}
          </SelectField>
          <InputField label="첫날" type="date" value={form.firstDay} onChange={(event) => change({ firstDay: event.target.value })} />
          <InputField label="마지막 날 (하루면 비워도 돼요)" type="date" min={form.firstDay} value={form.lastDay} onChange={(event) => change({ lastDay: event.target.value })} />
          {form.serviceId && (
            <InputField label="받을 수량 (0이면 휴무)" unit="개" value={form.capacity} onChange={(event) => change({ capacity: event.target.value })} />
          )}
          <InputField label="메모 (나만 봐요)" value={form.reason} maxLength={100} onChange={(event) => change({ reason: event.target.value })} />
        </div>
        <ErrorText id="closed-days-error">{error}</ErrorText>
        <div><button type="submit" disabled={isSaving} className={plainButton}>추가하기</button></div>
      </form>
    </Card>
  );
}
