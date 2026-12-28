import type { ClothItem } from "@/components/dog-3d/clothItem";
import { clothUrl } from "./api";
import type { FitNote } from "../clothFit";

interface DressTestPickerProps {
  clothes: ClothItem[];
  /** 입고 있는 옷. 벗었으면 null */
  worn: ClothItem | null;
  sizeLabel: string;
  /** 추천 사이즈와 고른 사이즈의 여유. 강아지 치수를 아직 모르면 null */
  fit: FitNote | null;
  /** 우리 강아지가 아니라 품종 평균 치수로 비교했는지 */
  isBreedAverage: boolean;
  error: string | null;
  onToggle: (item: ClothItem) => void;
  onPickSize: (sizeLabel: string) => void;
}

/** 3D 강아지에게 옷을 갈아입혀 보는 테스트용 칸. 확인이 끝나면 지운다. */
export function DressTestPicker({
  clothes,
  worn,
  sizeLabel,
  fit,
  isBreedAverage,
  error,
  onToggle,
  onPickSize,
}: DressTestPickerProps) {
  return (
    <div role="group" aria-label="테스트용 옷 고르기" className="w-0 min-w-full">
      <p className="mb-1 text-[11px] font-bold text-foreground-muted">테스트용 옷</p>
      <div className="flex gap-1 overflow-x-auto pb-1 xl:grid xl:max-h-[300px] xl:grid-cols-1 xl:overflow-y-auto xl:overflow-x-hidden min-[100rem]:grid-cols-2 min-[116.25rem]:grid-cols-4">
        {clothes.map((item) => {
          const picked = worn?.productId === item.productId;
          return (
            <button
              key={item.productId}
              type="button"
              aria-pressed={picked}
              onClick={() => onToggle(item)}
              className={`w-[78px] shrink-0 rounded-[12px] border-2 px-0.5 pb-1 pt-1 text-center transition ${
                picked ? "border-brand bg-brand-soft" : "border-transparent hover:bg-surface-muted"
              }`}
            >
              <img
                src={`${clothUrl(item.productId)}thumb.webp`}
                alt=""
                width={56}
                height={56}
                className="mx-auto size-[56px] object-contain"
              />
              <span className="mt-1 line-clamp-2 break-keep text-[11px] font-bold leading-tight text-foreground">
                {item.name}
              </span>
            </button>
          );
        })}
      </div>
      {worn && (
        <div role="group" aria-label="옷 사이즈 고르기" className="mt-1 flex flex-wrap gap-1">
          {worn.sizes.map((size) => (
            <button
              key={size.sizeLabel}
              type="button"
              aria-pressed={size.sizeLabel === sizeLabel}
              onClick={() => onPickSize(size.sizeLabel)}
              className={`min-h-[24px] break-keep rounded-full px-2 text-[11px] font-bold leading-tight transition ${
                size.sizeLabel === sizeLabel
                  ? "bg-brand text-white"
                  : "bg-surface-muted text-foreground-muted hover:text-brand"
              }`}
            >
              {size.sizeLabel}
              {fit?.pick?.sizeLabel === size.sizeLabel && (
                <span className="text-[10px]"> {fit.pick.fits ? "추천" : "가장 가까움"}</span>
              )}
            </button>
          ))}
        </div>
      )}
      {worn && fit && (
        <div role="status" className="mt-1 break-keep text-[11px] font-medium leading-snug text-foreground-muted">
          {fit.slack && <p className="font-bold text-foreground">{fit.slack}</p>}
          {fit.reasons.map((reason) => (
            <p key={reason}>{reason}</p>
          ))}
          {isBreedAverage && <p>품종 평균 치수 기준</p>}
        </div>
      )}
      {error && (
        <p role="status" className="mt-1 break-keep text-[11px] font-medium text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
