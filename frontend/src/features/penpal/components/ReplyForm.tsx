import { LETTER_MAX } from "../text";

interface ReplyFormProps {
  body: string;
  isSending: boolean;
  onChange: (body: string) => void;
  onSend: () => void;
}

/** 답장 입력칸. 글이 길어지면 아래로 늘어난다. */
export function ReplyForm({ body, isSending, onChange, onSend }: ReplyFormProps) {
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onSend();
      }}
      className="flex min-h-[52px] w-full items-end gap-2 rounded-[26px] bg-surface py-1 pr-1 pl-5 shadow-[0_18px_40px_rgba(42,33,30,0.12)] focus-within:ring-2 focus-within:ring-brand"
    >
      <textarea
        aria-label="답장"
        value={body}
        rows={1}
        maxLength={LETTER_MAX}
        readOnly={isSending}
        onChange={(event) => onChange(event.target.value)}
        placeholder="답장을 써 보세요"
        className="field-sizing-content max-h-[140px] min-w-0 flex-1 resize-none bg-transparent py-2.5 text-[16px] leading-[1.5] outline-none placeholder:text-foreground-muted"
      />
      {body && <span className="shrink-0 py-3 text-[13px] text-foreground-muted">{body.length}/{LETTER_MAX}</span>}
      <button
        type="submit"
        aria-label="답장 보내기"
        disabled={isSending || !body.trim()}
        className="grid size-11 shrink-0 place-items-center rounded-full bg-brand transition hover:bg-brand-hover disabled:opacity-60"
      >
        <img src="/figma-1223/icon-arrow-up.svg" alt="" width={18} height={18} />
      </button>
    </form>
  );
}
