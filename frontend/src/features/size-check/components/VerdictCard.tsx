import type { useDogMeasures } from "../hooks/useDogMeasures";
import type { Measures, Verdict } from "../types";
import { verdictText } from "../verdictText";
import { MeasureForm } from "./MeasureForm";

type Props = {
  verdict: Verdict;
  measures: Measures & { name: string };
  dog: ReturnType<typeof useDogMeasures>;
};

const TITLE_ID = "size-verdict";

// 입력칸이 사라지면 초점을 잃으므로 결과 제목으로 옮긴다. 화면 읽기 프로그램도 결과를 읽게 된다.
function focusTitle() {
  document.getElementById(TITLE_ID)?.focus();
}

export function VerdictCard({ verdict, measures, dog }: Props) {
  const isUnknownDog = verdict.status === "unknownDog";
  const isFormOpen = dog.formMode === "all" || (isUnknownDog && dog.formMode === "missing");
  const { badge, title, body } = verdictText(verdict, measures, dog.formMode);
  const isFit = verdict.status === "fit" && dog.formMode !== "all";

  // 입력칸이 여러 개면 옆자리가 좁아 소수점이 잘리므로 글 아래에 놓는다.
  const isStacked = isFormOpen && dog.formParts.length > 1;

  async function save() {
    const saved = await dog.save();
    if (saved) focusTitle();
  }

  return (
    <section
      aria-labelledby={TITLE_ID}
      className={`flex min-h-[108px] flex-col justify-between gap-4 rounded-2xl border px-5 py-3.5 ${isStacked ? "" : "@lg:flex-row"} ${
        isFit ? "border-(--chip) bg-(--notice)" : "border-[#8c6456] bg-white"
      }`}
    >
      <div className="min-w-0">
        <div className="flex items-center gap-3">
          <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-bold text-white ${isFit ? "bg-(--brand)" : "bg-(--sub)"}`}>
            {badge}
          </span>
          <h2 id={TITLE_ID} tabIndex={-1} className="text-lg leading-7 font-bold text-(--brand) outline-none">
            {title}
          </h2>
        </div>
        <p className="mt-1.5 text-[13px] leading-[21px] whitespace-pre-line">{body}</p>
      </div>

      {isFormOpen ? (
        <MeasureForm
          dog={dog}
          onSave={() => void save()}
          onClose={() => {
            dog.closeForm();
            focusTitle();
          }}
        />
      ) : isUnknownDog ? (
        <button
          type="button"
          onClick={() => dog.openForm("missing")}
          className="h-[38px] shrink-0 cursor-pointer self-start rounded-[10px] border border-(--brand) bg-white px-4 text-sm font-bold text-(--brand) @lg:self-center"
        >
          치수 넣기
        </button>
      ) : (
        <div className="shrink-0 text-xs @lg:text-right">
          {dog.message && <p className="mb-1 text-(--sub)">{dog.message.text}</p>}
          {verdict.status !== "unknownProduct" && (
            <button type="button" onClick={() => dog.openForm("all")} className="cursor-pointer font-bold text-(--brand)">
              치수 고치기 ›
            </button>
          )}
        </div>
      )}
    </section>
  );
}
