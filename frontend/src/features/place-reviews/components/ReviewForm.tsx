import { useState } from "react";

type Props = {
  petName?: string;
  hint: string;
  save: (score: number, text: string) => void;
  saving?: boolean;
};

export function ReviewForm({ petName, hint, save, saving = false }: Props) {
  const [rating, rate] = useState(0);
  const [text, edit] = useState("");
  return <form className="grid min-w-0 gap-6 [overflow-wrap:anywhere]" onSubmit={event => {
    event.preventDefault();
    if (!saving && rating && text.trim()) save(rating, text.trim());
  }}>
    <fieldset disabled={saving} className="min-w-0 text-center">
      <legend className="w-full text-xl font-bold">{petName && petName + " · "}이번 이용은 어떠셨나요?</legend>
      <div className="mt-4 flex justify-center">
        {[1,2,3,4,5].map(n => <label className="cursor-pointer" key={n}>
          <input className="peer sr-only" type="radio" name="rating" required aria-label={n+"점"}
            checked={rating === n} onChange={() => rate(n)}/>
          <span aria-hidden="true" className={`block w-10 sm:w-12 rounded-lg text-[42px] peer-focus-visible:ring-2 ${rating >= n ? "text-[#e99628]" : "text-[#ded6ce]"}`}>★</span>
        </label>)}
      </div>
      <p aria-live="polite" className="mt-2 text-sm text-foreground-muted">{["별점을 선택해 주세요","많이 아쉬워요","아쉬워요","보통이에요","좋아요","정말 만족해요"][rating]}</p>
    </fieldset>
    <label className="grid gap-3 font-bold">이용 후기
      <textarea disabled={saving} className="min-h-40 w-full resize-y rounded-2xl border border-surface-border bg-surface p-4 text-base font-normal leading-7 focus:outline-brand"
        placeholder={hint} maxLength={1000} required value={text} onChange={e=>edit(e.target.value)}/>
      <span className="text-right text-xs font-normal text-foreground-muted">{text.length} / 1,000자</span>
    </label>
    <button className="cursor-pointer rounded-2xl bg-brand py-4 font-bold text-white hover:bg-brand-hover disabled:cursor-not-allowed disabled:opacity-40"
      disabled={saving || !rating || !text.trim()}>{saving ? "등록 중…" : "후기 등록하기"}</button>
  </form>;
}
