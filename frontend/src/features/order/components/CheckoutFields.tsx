import { useEffect, useState } from "react";
import { flushSync } from "react-dom";
import type { DeliveryAddress } from "@/entities/order/storage";
import { fetchAddresses, fetchDefaultDelivery } from "../api";
import { payments, sampleDelivery } from "../checkout";
import { DeliveryRequest } from "./DeliveryRequest";
import { card, cardTitle, choice, control, radio } from "./styles";

const SAMPLE = "sample";
const NEW = "new";
const DEFAULT = "default";

const fields = [
  { name: "recipient", label: "받는 분", autoComplete: "shipping name", required: true, maxLength: 40, placeholder: "이름" },
  { name: "phone", label: "휴대폰 번호", type: "tel", autoComplete: "shipping tel", required: true, maxLength: 13, placeholder: "010-1234-5678" },
  { name: "postalCode", label: "우편번호", inputMode: "numeric", autoComplete: "shipping postal-code", required: true, placeholder: "숫자 5자리", wide: true },
  { name: "address", label: "기본 주소", autoComplete: "shipping address-line1", required: true, maxLength: 120, placeholder: "도로명과 건물번호 또는 지번", wide: true },
  { name: "detail", label: "상세 주소 (선택)", autoComplete: "shipping address-line2", maxLength: 100, placeholder: "동, 호수 등", wide: true },
] as const;

function Summary({ name, delivery: { phone, postalCode, address, detail } }: { name?: string; delivery: DeliveryAddress }) {
  return (
    <>
      {name && `${name} · `}
      <span className="whitespace-nowrap">{phone.replace(/^(\d{3})(\d+)(\d{4})$/, "$1-$2-$3")}</span>
      {` · (${postalCode}) ${[address, detail].filter(Boolean).join(", ")}`}
    </>
  );
}

function DeliveryPlace({ userId }: { userId: string }) {
  const [addresses, setAddresses] = useState<DeliveryAddress[]>([]);
  const [primary, setPrimary] = useState<DeliveryAddress | null>(null);
  const [defaultFailed, setDefaultFailed] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    fetchDefaultDelivery(userId).then(row => {
      if (active) setPrimary(row);
    }).catch(() => { if (active) setDefaultFailed(true); });
    fetchAddresses(userId).then(rows => {
      if (active) setAddresses(rows.filter(row => JSON.stringify(row) !== JSON.stringify(sampleDelivery)));
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [userId]);
  const [choiceKey, setSelection] = useState<string | null>(null);
  const selection = choiceKey ?? (primary ? DEFAULT : SAMPLE);
  const [editing, setEditing] = useState(false);
  const places = [
    ...(primary ? [{ key: DEFAULT, title: "기본 배송지 · " + primary.recipient, delivery: primary }] : []),
    { key: SAMPLE, title: "예시 배송지", delivery: sampleDelivery },
    ...addresses.filter(delivery => JSON.stringify(delivery) === choiceKey || JSON.stringify(delivery) !== JSON.stringify(primary))
      .map(delivery => ({ key: JSON.stringify(delivery), title: delivery.recipient, delivery })),
    { key: NEW, title: "새 배송지 입력", delivery: undefined },
  ];
  const selected = places.find(place => place.key === selection)?.delivery;
  const open = editing || !selected;
  // 브라우저가 오류 안내를 띄우기 전에 칸이 보여야 해서 바로 펼친다.
  const edit = () => { setSelection(selection); setEditing(true); };
  const openFields = () => flushSync(edit);

  return (
    <>
      {defaultFailed && <p role="alert" className="text-sm">기본 배송지를 불러오지 못했어요. 배송지를 확인해 주세요.</p>}
      {failed && <p role="alert" className="text-sm">최근 배송지를 불러오지 못했어요. 직접 입력해 주세요.</p>}
      <fieldset className="min-w-0 space-y-2.5">
        <legend className="sr-only">배송지 선택</legend>
        {places.map(({ key, title, delivery }) => (
          <div key={key} className={`${choice} flex-wrap py-3.5`}>
            <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3.5">
              <input type="radio" name="place" className={radio} checked={selection === key}
                onChange={() => { setSelection(key); setEditing(false); }} />
              <span className="min-w-0 [overflow-wrap:anywhere]">
                <span className="block font-bold">{title}</span>
                <span className="block text-sm text-foreground-muted">
                  {delivery ? <Summary name={key === SAMPLE ? delivery.recipient : undefined} delivery={delivery} /> : "다른 곳으로 받을게요"}
                </span>
              </span>
            </label>
            {delivery && selection === key && !editing && (
              <button type="button" onClick={edit}
                className="min-h-11 shrink-0 px-2 text-sm font-bold text-brand underline">고쳐서 쓰기</button>
            )}
          </div>
        ))}
      </fieldset>
      {/* 접혀 있어도 고른 배송지의 값이 그대로 전송된다. 값이 잘못됐으면 펼쳐서 보여 준다. */}
      <div key={selection} hidden={!open}>
        <div className="grid gap-3.5 text-sm font-bold sm:grid-cols-2">
          {fields.map(({ label, ...field }) => {
            const { wide, ...input } = { wide: false, ...field };
            return (
              <label key={field.name} className={`min-w-0 ${wide ? "sm:col-span-2" : ""}`}>
                <span className="mb-1.5 block">{label}</span>
                <input {...input} className={control} defaultValue={selected?.[field.name]} onInvalid={openFields} />
              </label>
            );
          })}
        </div>
        <p className="mt-3 text-[13px] text-foreground-muted">배송 정보는 서버의 테스트 주문에 저장돼요. 예시 정보를 입력해 주세요.</p>
      </div>
    </>
  );
}

export function CheckoutFields({ userId }: { userId: string }) {
  return (
    <>
      <section aria-labelledby="delivery-title" className={`${card} space-y-4`}>
        <h2 id="delivery-title" className={cardTitle}>배송지</h2>
        <DeliveryPlace key={userId} userId={userId} />
        <DeliveryRequest />
      </section>
      <section aria-labelledby="payment-title" className={card}>
        <h2 id="payment-title" className={cardTitle}>결제 수단</h2>
        <fieldset className="mt-4 grid min-w-0 gap-2.5 sm:grid-cols-3">
          <legend className="sr-only">테스트 결제 수단</legend>
          {payments.map(payment => (
            <label key={payment} className={`${choice} text-[15px] font-bold`}>
              <input type="radio" name="payment" required value={payment} defaultChecked={payment === payments[0]} className={radio} />
              {payment}
            </label>
          ))}
        </fieldset>
      </section>
    </>
  );
}
