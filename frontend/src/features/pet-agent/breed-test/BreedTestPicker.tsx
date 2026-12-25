import { BREED_DOGS } from "./breedDogs";

interface BreedTestPickerProps {
  breedId: string;
  /** 이 기기에서 지금 그리는 털 수. 강아지가 뜨기 전에는 0 */
  strands: number;
  onPick: (breedId: string) => void;
}

/** 3D 강아지를 품종별로 눌러 보는 테스트용 칸. 확인이 끝나면 지운다. */
export function BreedTestPicker({ breedId, strands, onPick }: BreedTestPickerProps) {
  return (
    <div role="group" aria-label="테스트용 강아지 고르기" className="w-0 min-w-full">
      <p className="mb-1 break-keep text-[11px] font-bold leading-tight text-foreground-muted">
        테스트용 강아지
        {strands > 0 && <span className="font-medium"> (지금 털 {Math.round(strands / 10000)}만 올, 최대 42만 올)</span>}
      </p>
      <div className="flex gap-1 overflow-x-auto pb-1 xl:grid xl:grid-cols-1 xl:overflow-x-visible min-[100rem]:grid-cols-2 min-[116.25rem]:grid-cols-4">
        {BREED_DOGS.map(({ id, name, coat, size }) => (
          <button
            key={id}
            type="button"
            aria-pressed={breedId === id}
            onClick={() => onPick(id)}
            className={`w-[78px] shrink-0 rounded-[12px] border-2 px-0.5 pb-1 pt-1 text-center transition ${
              breedId === id ? "border-brand bg-brand-soft" : "border-transparent hover:bg-surface-muted"
            }`}
          >
            <img
              src={`/breed-test/${id}/face.webp`}
              alt=""
              width={56}
              height={56}
              className="mx-auto size-[56px] rounded-[12px]"
            />
            <span className="mt-1 block text-[12px] font-bold leading-tight text-foreground">{name}</span>
            <span className="block whitespace-nowrap text-[10px] font-medium leading-tight text-foreground-muted">
              {coat}
            </span>
            <span className="block whitespace-nowrap text-[10px] font-medium leading-tight text-foreground-muted">
              {size}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
