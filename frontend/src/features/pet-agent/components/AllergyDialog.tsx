import { useId, useLayoutEffect, useRef } from "react";
import { AllergyFields } from "@/components/AllergyFields";
import { ErrorText } from "@/components/Card";
import { useAllergyForm } from "../hooks/useAllergyForm";

/** 대화 화면을 떠나지 않고 알레르기만 등록하는 창 */
export function AllergyDialog({ petName, onClose }: { petName: string; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const title = useId();
  const { status, setStatus, allergies, changeAllergies, error, saveError, saving, save } = useAllergyForm(onClose);

  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby={title}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      // AllergyFields가 쓰는 색은 ShopLayout 안에만 있어 여기서 팀 공통 색으로 맞춘다.
      className="m-auto max-h-[92dvh] w-[min(440px,92vw)] overflow-y-auto rounded-[26px] bg-white text-foreground shadow-2xl backdrop:bg-[#2a211e]/40 [--danger:var(--color-danger)] [--field:var(--surface)] [--line:var(--surface-border)] [--sub:var(--foreground-muted)]"
    >
      <form
        noValidate
        className="p-6 break-keep"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          <h2 id={title} className="text-[20px] leading-[1.4] font-bold tracking-[-0.02em]">{petName}의 알레르기를 알려 주세요</h2>
          <button type="button" aria-label="닫기" onClick={onClose}
            className="-mt-2 -mr-2 grid size-11 shrink-0 place-items-center rounded-full text-2xl leading-none text-foreground-muted hover:bg-surface-muted">×</button>
        </div>
        <AllergyFields status={status} allergies={allergies} error={error} onStatusChange={setStatus} onAllergiesChange={changeAllergies} />
        <button type="submit" disabled={status === "unknown" || saving}
          className="mt-4 mb-2 h-[52px] w-full rounded-full bg-brand text-[15px] font-bold text-white transition hover:bg-brand-hover disabled:opacity-60">
          {saving ? "저장하는 중" : "저장하기"}
        </button>
        <ErrorText id="allergy-save-error">{saveError}</ErrorText>
        <p className="text-xs text-foreground-muted">아이 프로필에도 저장돼요.</p>
      </form>
    </dialog>
  );
}
