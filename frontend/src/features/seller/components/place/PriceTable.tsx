import { Card } from "@/components/Card";
import { SegmentedControl } from "@/components/SegmentedControl";
import { bandLabel, EMPTY_BAND, type BandForm, type ServiceForm } from "../../serviceForm";
import { InputField, plainButton, textButton } from "./fields";

type Props = { form: ServiceForm; onChange: (values: Partial<ServiceForm>) => void };

/** 체중 구간은 끝 체중만 적는다. 시작은 앞 구간에서 이어지므로 겹치거나 비지 않는다. */
export function PriceTable({ form, onChange }: Props) {
  const { bands, isFlat, serviceType } = form;
  const isGrooming = serviceType === "grooming";
  const last = bands[bands.length - 1];
  const setBand = (index: number, values: Partial<BandForm>) =>
    onChange({ bands: bands.map((band, one) => (one === index ? { ...band, ...values } : band)) });

  return (
    <Card title={isGrooming ? "요금" : "1박 요금"}>
      <div className="grid gap-4">
        <div className="max-w-xs">
          <SegmentedControl
            name="price-kind"
            label="요금을 정하는 방법"
            options={[{ value: "bands", label: "체중별 가격" }, { value: "flat", label: "모두 같은 가격" }]}
            value={isFlat ? "flat" : "bands"}
            onChange={(value) => onChange({ isFlat: value === "flat" })}
          />
        </div>
        <ul className="grid gap-4">
          {(isFlat ? bands.slice(0, 1) : bands).map((band, index) => {
            const start = index === 0 ? form.overKg : bands[index - 1].maxKg;
            const name = isFlat ? "" : `${index + 1}번째 구간 `;
            return (
              <li key={index} className="grid gap-2">
                {!isFlat && (
                  <div className="flex items-center justify-between gap-2 text-sm font-bold">
                    <span>
                      {bandLabel(start, band.maxKg)}
                      {band.label && <span className="ml-1.5 text-xs font-normal text-(--sub)">사진: {band.label}</span>}
                    </span>
                    {bands.length > 1 && (
                      <button type="button" aria-label={`${name}지우기`} className={textButton} onClick={() => onChange({ bands: bands.filter((_, one) => one !== index) })}>지우기</button>
                    )}
                  </div>
                )}
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  {!isFlat && <InputField label="몇 kg까지" aria-label={`${name}몇 kg까지`} unit="kg" value={band.maxKg} onChange={(event) => setBand(index, { maxKg: event.target.value })} />}
                  <InputField label="가격" aria-label={`${name}가격`} unit="원" value={band.price} onChange={(event) => setBand(index, { price: event.target.value })} />
                  {isGrooming && <InputField label="걸리는 시간" aria-label={`${name}걸리는 시간`} unit="분" value={band.minutes} onChange={(event) => setBand(index, { minutes: event.target.value })} />}
                </div>
              </li>
            );
          })}
        </ul>
        {!isFlat && (
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" className={plainButton} onClick={() => onChange({ bands: [...bands, EMPTY_BAND] })}>+ 체중 구간 추가</button>
            <p className="text-xs text-(--sub)">
              {last.maxKg.trim() ? `${last.maxKg}kg이 넘으면 예약을 받지 않아요.` : "마지막 구간의 체중을 비우면 체중 제한이 없어요."}
            </p>
          </div>
        )}
      </div>
    </Card>
  );
}
