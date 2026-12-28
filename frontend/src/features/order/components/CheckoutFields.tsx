import { useEffect, useRef, useState } from "react";
import { Card } from "@/components/Card";
import { fetchAddresses } from "../api";
import type { DeliveryAddress } from "@/entities/order/storage";
import { payments, sampleDelivery } from "../checkout";

const control = "mt-1.5 block w-full min-w-0 rounded-xl border border-surface-border bg-white px-3 py-3 text-base font-normal focus:outline-2 focus:outline-brand";

const requests = ["문 앞에 놓아 주세요", "경비실에 맡겨 주세요", "배송 전에 연락해 주세요"];

function DeliveryRequest() {
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");

  return (
    <div className="sm:col-span-2" onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
    }} onKeyDown={event => {
      if (event.key === "Escape" && open) {
        setOpen(false);
        input.current?.focus();
      }
    }}>
      <label htmlFor="delivery-request">배송 요청사항 (선택)</label>
      <div className="relative mt-1.5">
        <input ref={input} id="delivery-request" className={control + " pr-12"}
          name="request" maxLength={100} autoComplete="off" value={value}
          placeholder="목록에서 선택하거나 직접 입력해 주세요"
          onCompositionStart={() => setOpen(false)}
          onChange={event => {
            setValue(event.target.value);
            setOpen(false);
          }} />
        <button type="button" aria-label="배송 요청사항 목록" aria-expanded={open}
          aria-controls="delivery-requests" className="absolute inset-y-0 right-0 w-12 cursor-pointer rounded-xl"
          onClick={() => {
            input.current?.focus();
            setOpen(!open);
          }}>
          <span aria-hidden="true">{open ? "▲" : "▼"}</span>
        </button>
        <ul id="delivery-requests" hidden={!open}
          className="absolute inset-x-0 top-full z-20 mt-1 overflow-hidden rounded-xl border border-surface-border bg-white shadow-lg">
          {requests.map(request => (
            <li key={request}>
              <button type="button"
                className="block w-full cursor-pointer px-3 py-3 text-left text-base font-normal hover:bg-surface focus-visible:bg-surface"
                onMouseDown={event => event.preventDefault()}
                onClick={() => {
                  setValue(request);
                  setOpen(false);
                  input.current?.focus();
                }}>
                {request}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export function CheckoutFields({ userId }: { userId: string }) {
  const [addresses, setAddresses] = useState<DeliveryAddress[]>([]);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    fetchAddresses(userId).then(rows => {
      if (active) setAddresses(rows.filter(row => JSON.stringify(row) !== JSON.stringify(sampleDelivery)));
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [userId]);
  const [selection, setSelection] = useState("sample");
  const selected = selection === "sample" ? sampleDelivery
    : addresses.find(address => JSON.stringify(address) === selection);

  return (
    <>
      <Card title="배송지">
        {failed && <p role="alert">최근 배송지를 불러오지 못했어요. 직접 입력해 주세요.</p>}
        <div className="grid min-w-0 gap-4 text-sm font-bold sm:grid-cols-2">
            <label className="min-w-0 sm:col-span-2">
              배송지 선택
              <select className={control} value={selected ? selection : ""}
                onChange={event => setSelection(event.target.value)}>
                <option value="sample">예시 배송지</option>
                <option value="">새 배송지 입력</option>
                {addresses.map(address => (
                  <option key={JSON.stringify(address)} value={JSON.stringify(address)}>
                    {address.recipient} · {address.address} {address.detail} · {address.phone.slice(-4)}
                  </option>
                ))}
              </select>
            </label>
          <div key={selected ? selection : ""} className="contents">
            <label>받는 분
              <input className={control} name="recipient" autoComplete="shipping name" required
                maxLength={40} defaultValue={selected?.recipient} placeholder="이름" />
            </label>
            <label>휴대폰 번호
              <input className={control} name="phone" type="tel" autoComplete="shipping tel" required
                maxLength={13} defaultValue={selected?.phone} placeholder="010-1234-5678" />
            </label>
            <label className="sm:col-span-2 sm:max-w-48">우편번호
              <input className={control} name="postalCode" inputMode="numeric" required
                autoComplete="shipping postal-code" defaultValue={selected?.postalCode} placeholder="숫자 5자리" />
            </label>
            <label className="sm:col-span-2">기본 주소
              <input className={control} name="address" autoComplete="shipping address-line1" required
                maxLength={120} defaultValue={selected?.address} placeholder="도로명과 건물번호 또는 지번" />
            </label>
            <label className="sm:col-span-2">상세 주소 (선택)
              <input className={control} name="detail" autoComplete="shipping address-line2"
                maxLength={100} defaultValue={selected?.detail} placeholder="동, 호수 등" />
            </label>
          </div>
          <DeliveryRequest />
        </div>
        <p className="mt-3 text-xs text-foreground-muted">배송 정보는 서버의 테스트 주문에 저장돼요. 예시 정보를 입력해 주세요.</p>
      </Card>
      <Card title="결제 수단">
        <fieldset className="grid gap-2 sm:grid-cols-3">
          <legend className="sr-only">테스트 결제 수단</legend>
          {payments.map(payment => (
            <label key={payment} className="flex cursor-pointer items-center gap-2 rounded-xl border border-surface-border p-3 text-sm font-bold has-checked:border-brand has-checked:bg-surface">
              <input type="radio" name="payment" required value={payment} defaultChecked={payment === payments[0]} className="accent-brand" />
              {payment}
            </label>
          ))}
        </fieldset>
      </Card>
    </>
  );
}
