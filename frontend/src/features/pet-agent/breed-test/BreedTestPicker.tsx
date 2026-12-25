import { BREED_DOGS } from "./breedDogs";

interface BreedTestPickerProps {
  breedId: string;
  onPick: (breedId: string) => void;
}

/**
 * 3D 강아지를 품종별로 눌러 보는 테스트용 칸. 확인이 끝나면 지운다.
 * 넓은 화면에서는 강아지 왼쪽 빈 공간에, 좁은 화면에서는 강아지 위에 한 줄로 놓는다.
 */
export function BreedTestPicker({ breedId, onPick }: BreedTestPickerProps) {
  return (
    <div
      role="group"
      aria-label="테스트용 강아지 고르기"
      className="mt-3 w-0 min-w-full xl:min-w-0 xl:absolute xl:inset-y-0 xl:right-full xl:mr-4 xl:mt-0 xl:w-[88px] xl:overflow-y-auto min-[100rem]:w-[176px] min-[116.25rem]:w-[320px]"
    >
      <p className="mb-1 text-[11px] font-bold text-foreground-muted">테스트용</p>
      <div className="flex gap-1 overflow-x-auto pb-1 xl:grid xl:grid-cols-1 xl:overflow-x-visible min-[100rem]:grid-cols-2 min-[116.25rem]:grid-cols-4">
        {BREED_DOGS.map(({ id, name, coat, hairs }) => (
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
            <span className="block text-[10px] font-medium leading-tight text-foreground-muted">
              최대 {hairs}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
