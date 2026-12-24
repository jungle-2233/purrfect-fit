import { ErrorText } from "@/components/Card";
import { TextField } from "@/components/TextField";
import type { useDogMeasures } from "../hooks/useDogMeasures";

type Props = { dog: ReturnType<typeof useDogMeasures>; onClose: () => void; onSave: () => void };

export function MeasureForm({ dog, onClose, onSave }: Props) {
  const { formParts, inputs, errors, message, setInput, status } = dog;
  const isSingle = formParts.length === 1;
  const hasError = formParts.some(({ key }) => errors[key]);

  return (
    <form
      noValidate
      className={`relative w-full shrink-0 ${isSingle ? "@lg:w-auto" : ""}`}
      onSubmit={(event) => {
        event.preventDefault();
        onSave();
      }}
    >
      <div className="flex items-end gap-2">
        {formParts.map(({ key, label, fullLabel }) => (
          <div key={key} className={isSingle ? "flex-1 @lg:w-[140px] @lg:flex-none" : "flex-1"}>
            <TextField id={key} label={isSingle ? fullLabel : label} unit="cm" value={inputs[key]} error={errors[key]} onChange={(value) => setInput(key, value)} />
          </div>
        ))}
        <button
          type="submit"
          disabled={status === "saving"}
          className="h-[38px] shrink-0 cursor-pointer rounded-[10px] bg-(--brand) px-3 text-sm font-bold text-white disabled:opacity-60"
        >
          맞는지 보기
        </button>
      </div>
      <button type="button" onClick={onClose} className="absolute top-0 right-0 cursor-pointer text-xs font-bold text-(--brand)">
        {dog.formMode === "all" ? "취소" : "건너뛰기"}
      </button>
      <div className="mt-1.5">
        {formParts.map(({ key }) => (
          <ErrorText key={key} id={`${key}-error`}>{errors[key]}</ErrorText>
        ))}
        {message?.isError && <ErrorText id="save-error">{message.text}</ErrorText>}
        {!hasError && !message?.isError && (
          <p className="text-xs text-(--sub)">{message?.text ?? "프로필에도 저장돼요"}</p>
        )}
      </div>
    </form>
  );
}
