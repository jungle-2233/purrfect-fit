import { useRef, useState, type FormEvent } from "react";
import { RoundCheckbox } from "@/components/RoundCheckbox";
import type { DogProfile } from "@/entities/pet/types";
import { usePlaceQuote } from "../hooks/usePlaceQuote";
import { initialQuoteFields, optionLabel, quoteSchedule, scheduleLimits, won, type QuotePlace, type QuoteService, type Schedule } from "../quote";
import type { QuotePrefill } from "@/lib/quotePrefill";
import { AssetImage } from "@/components/AssetImage";
import { QuoteSummary } from "./QuoteSummary";
import { ReservationReview } from "./ReservationReview";

const field = "min-h-12 min-w-0 w-full rounded-xl border border-surface-border bg-white px-3 text-sm text-foreground";

export function QuoteForm({ place, services, pets, preferHotel = false, prefill }: {
  place: QuotePlace; services: QuoteService[]; pets: DogProfile[]; preferHotel?: boolean; prefill?: QuotePrefill;
}) {
  const [initial] = useState(() => initialQuoteFields(services, pets, preferHotel, prefill));
  const [petId, setPetId] = useState(initial.petId);
  const [serviceId, setServiceId] = useState(initial.serviceId);
  const [selected, setSelected] = useState<string[]>([]);
  const [date, setDate] = useState(initial.date);
  const [time, setTime] = useState(initial.time);
  const [requestNote, setRequestNote] = useState("");
  const [checkOut, setCheckOut] = useState(initial.checkOut);
  const limits = scheduleLimits(date);
  const [scheduleError, setScheduleError] = useState("");
  const [reviewSchedule, setReviewSchedule] = useState<Schedule | null>(null);
  const quoteHeading = useRef<HTMLHeadingElement>(null);
  const { quote, pending, error, reset, submit } = usePlaceQuote(place.placeId);
  const service = services.find((item) => item.serviceId === serviceId) ?? services[0];
  const hospital = service.serviceType === "hospital";
  const hotel = service.serviceType === "hotel";

  const selectedOptions = selected.map((optionId) => ({ optionId }));

  function update(value: string, setter: (value: string) => void) {
    setter(value);
    reset();
    setScheduleError("");
  }

  function requestQuote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const schedule = quoteSchedule(service.serviceType, date, time, checkOut);
    if (!schedule) {
      setScheduleError(hotel ? "입실일은 오늘부터 90일 이내, 숙박은 1~30박으로 선택해 주세요." : "현재보다 늦은 시간으로 오늘부터 90일 이내에 방문 일정을 선택해 주세요.");
      return;
    }
    void submit({ petId, serviceId: service.serviceId, selectedOptions, ...schedule });
  }

  function openReview() {
    const schedule = quoteSchedule(service.serviceType, date, time, checkOut);
    if (schedule) {
      setReviewSchedule(schedule);
    } else {
      reset();
      setScheduleError("이용 일정을 다시 선택하고 견적을 확인해 주세요.");
    }
  }

  if (reviewSchedule && quote?.estimatedPrice != null) {
    return <ReservationReview place={place} petName={(pets.find((pet) => pet.petId === petId) ?? pets[0]).name}
      serviceName={service.name} request={{ ...reviewSchedule, petId, selectedOptions, serviceId: service.serviceId }}
      requestNote={hospital ? requestNote.trim() : undefined}
      quote={{ ...quote, estimatedPrice: quote.estimatedPrice }}
      onEdit={() => {
        setReviewSchedule(null);
        requestAnimationFrame(() => quoteHeading.current?.focus());
      }} />;
  }

  return (
    <form onSubmit={requestQuote} className="grid gap-5">
      <h2 ref={quoteHeading} tabIndex={-1} className="text-lg font-bold">{hospital ? "진료 예약" : "견적 조건 선택"}</h2>
      <label className="grid gap-2 text-sm font-bold">
        반려견
        <select className={field} value={petId} onChange={(e) => update(e.target.value, setPetId)}>
          {pets.map((pet) => <option key={pet.petId} value={pet.petId}>
            {pet.name} · {pet.weightKg == null ? "체중 미등록" : `${pet.weightKg}kg`}
          </option>)}
        </select>
      </label>
      {!hospital && <label className="grid gap-2 text-sm font-bold">
        미용 메뉴 또는 객실
        <select className={field} value={service.serviceId} onChange={(e) => {
          setSelected([]);
          update(e.target.value, setServiceId);
        }}>
          {services.map((item) => <option key={item.serviceId} value={item.serviceId}>
            {item.name} · {item.serviceType === "hotel" ? "1박" : "1회"} {won(item.price)}{item.weightPricing?.length ? "부터" : ""}
          </option>)}
        </select>
        {service.description && <span className="font-normal text-foreground-muted">{service.description}</span>}
      </label>}
      {!hospital && service.imageUrl && (
        <AssetImage src={service.imageUrl} alt={service.name + (hotel ? " 객실 사진" : " 미용 예시")}
          className="aspect-[2/1] w-full rounded-2xl object-cover" />
      )}
      {!!service.extraOptions?.length && (
        <fieldset className="grid gap-1">
          <legend className="mb-2 text-sm font-bold">추가 옵션 (선택)</legend>
          {service.extraOptions.map((option) => (
            <label key={option.optionId} className="flex min-h-12 cursor-pointer items-center gap-3 rounded-xl bg-surface-muted px-3 py-2 text-sm">
              <RoundCheckbox checked={selected.includes(option.optionId)} onChange={(event) => {
                const checked = event.target.checked;
                setSelected((ids) => checked ? [...ids, option.optionId] : ids.filter((id) => id !== option.optionId));
                reset();
              }} />
              <span className="flex-1 font-semibold">{option.name}</span>
              <span className="text-xs tabular-nums text-brand">{optionLabel(option)}</span>
            </label>
          ))}
        </fieldset>
      )}
      <fieldset className="min-w-0">
        <legend className="mb-2 text-sm font-bold">{hotel ? "숙박 일정" : "방문 일정"}</legend>
        <p className="mb-2 text-xs text-foreground-muted">
          {hotel ? "오늘부터 90일 이내에 입실하고 최대 30박까지 예약할 수 있어요." : "오늘부터 90일 이내의 날짜를 선택해 주세요."}
        </p>
        <div className="grid grid-cols-2 gap-3">
          <label className="grid min-w-0 gap-2 text-xs text-foreground-muted">
            {hotel ? "입실일" : "방문 날짜"}
            <input className={field} type="date" required min={limits.today} max={limits.lastStart} value={date}
              onChange={(e) => update(e.target.value, setDate)} />
          </label>
          {hotel ? <label className="grid min-w-0 gap-2 text-xs text-foreground-muted">
            퇴실일
            <input className={field} type="date" required min={limits.firstCheckout} max={limits.lastCheckout} value={checkOut}
              onChange={(e) => update(e.target.value, setCheckOut)} />
          </label> : <label className="grid min-w-0 gap-2 text-xs text-foreground-muted">
            방문 시간 (한국 시간)
            <input className={field} type="time" step={hospital ? 1800 : undefined} required value={time} onChange={(e) => update(e.target.value, setTime)} />
          </label>}
        </div>
        {hotel && (place.checkInTime || place.checkOutTime) && (
          <p className="mt-2 text-xs text-foreground-muted">
            {[place.checkInTime && `입실 ${place.checkInTime.slice(0, 5)}`,
              place.checkOutTime && `퇴실 ${place.checkOutTime.slice(0, 5)}`].filter(Boolean).join(" · ")}
          </p>
        )}
      </fieldset>
      {(scheduleError || error) && <p role="alert" className="text-sm font-semibold text-brand">{scheduleError || error}</p>}
      {hospital && <label className="grid gap-2 text-sm font-bold">
        증상 및 요청사항 (선택)
        <textarea className={field + " py-3"} maxLength={1000} value={requestNote}
          onChange={(event) => setRequestNote(event.target.value)} />
      </label>}
      <QuoteSummary hospital={hospital} quote={quote} pending={pending} onContinue={openReview} />
    </form>
  );
}
