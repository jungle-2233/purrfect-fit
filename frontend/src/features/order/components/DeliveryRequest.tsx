import { useState } from "react";
import { control } from "./styles";

const requests = ["문 앞에 놓아 주세요", "경비실에 맡겨 주세요", "배송 전에 연락해 주세요"];
const CUSTOM = "직접 입력";

/** 배송 요청사항. 고른 문구나 직접 적은 글이 request로 전송된다. 다시 누르면 취소된다. */
export function DeliveryRequest() {
  const [picked, setPicked] = useState<string | null>(null);
  const [text, setText] = useState("");
  return (
    <div role="group" aria-labelledby="delivery-request" className="border-t border-surface-border pt-[18px]">
      <h3 id="delivery-request" className="text-[15px] font-bold">
        배송 요청사항 <span className="font-normal text-foreground-muted">(선택)</span>
      </h3>
      <div className="mt-2.5 flex flex-wrap gap-2">
        {[...requests, CUSTOM].map(label => (
          <button key={label} type="button" aria-pressed={picked === label}
            onClick={() => setPicked(picked === label ? null : label)}
            className="min-h-11 rounded-full bg-surface-muted px-[18px] text-sm font-bold text-brand hover:bg-brand-soft aria-pressed:bg-brand aria-pressed:text-white">
            {label}
          </button>
        ))}
      </div>
      {picked === CUSTOM
        ? <input name="request" aria-label="배송 요청사항 직접 입력" maxLength={100} autoComplete="off" autoFocus
            value={text} onChange={event => setText(event.target.value)}
            placeholder="기사님께 전할 말을 적어 주세요" className={`${control} mt-2.5`} />
        : <input type="hidden" name="request" value={picked ?? ""} />}
    </div>
  );
}
