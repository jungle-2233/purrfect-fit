"use client";

import { useEffect, useRef, useState } from "react";
import { ErrorText } from "@/components/Card";
import { breedName } from "@/entities/pet/breeds";
import type { DogProfile } from "@/entities/pet/types";
import { ApiError } from "@/lib/apiClient";
import { questionsFor } from "../productInfo";
import type { Purchase } from "../types";
import { ProductLine } from "./ProductLine";
import { ReviewPhotoPicker } from "./ReviewPhotoPicker";

type Props = {
  purchase: Pick<Purchase, "productId" | "name" | "option" | "questions">;
  /** 새로 쓸 때는 이 아이의 후기로 남는다. 고칠 때는 처음 쓴 아이가 바뀌지 않아 이름만 쓴다. */
  dog: DogProfile | null;
  /** 고칠 후기에 이미 저장된 값. 없으면 새로 쓰는 것이다. */
  initial?: { answers: Record<string, string>; rating: number | null; text: string; imageUrls: string[] };
  onClose: () => void;
  /** answers는 속성 이름과 답 코드다. 예: { size: "just_right" }. photos는 창에 남은 사진이다. 새로 고른 사진은 data URL이고, 고칠 때는 저장된 사진 주소가 섞여 있다. */
  onSubmit: (answers: Record<string, string>, rating: number, text: string, photos: string[]) => Promise<void>;
};

const RATINGS = [1, 2, 3, 4, 5];
const choice = "flex min-h-12 cursor-pointer items-center justify-center rounded-[10px] border border-(--line) px-2 text-center text-sm font-bold hover:border-(--brand) has-checked:border-(--brand) has-checked:bg-(--brand) has-checked:text-white has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-(--brand)";

const MAX_TEXT = 500;
const button = "h-12 cursor-pointer rounded-[14px] px-7 text-sm font-bold disabled:cursor-not-allowed disabled:opacity-40";

export function ReviewDialog({ purchase, dog, initial, onClose, onSubmit }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const questions = questionsFor(purchase.questions);
  // 질문 순서대로 고른 답 코드. 아직 안 골랐으면 빈 글자다.
  const [answers, setAnswers] = useState<string[]>(() => questions.map(({ name }) => initial?.answers[name] ?? ""));
  const [rating, setRating] = useState(initial?.rating ?? 0);
  // 어느 아이의 후기로 남는지 보호자가 확인하게 한다.
  const dogInfo = dog ? [breedName(dog.breed), dog.weightKg && `${dog.weightKg}kg`].filter(Boolean).join(", ") : "";
  const title = initial ? "후기 고치기" : "후기 쓰기";
  const [step, setStep] = useState<1 | 2>(1);
  const [text, setText] = useState(initial?.text ?? "");
  // 고칠 때는 저장된 사진 주소로 시작하고, 새로 고른 사진은 data URL로 더해진다.
  const [photos, setPhotos] = useState<string[]>(initial?.imageUrls ?? []);
  const [error, setError] = useState("");
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => ref.current?.showModal(), []);

  async function submit() {
    setIsSaving(true);
    setError("");
    try {
      await onSubmit(Object.fromEntries(questions.map(({ name }, index) => [name, answers[index]])), rating, text, photos);
    } catch (error) {
      // 다른 탭에서 이미 쓴 후기(409)는 다시 눌러도 저장되지 않아 서버가 준 이유를 보여 준다.
      setError(error instanceof ApiError && error.status === 409 ? error.message : "후기를 저장하지 못했어요. 다시 눌러 주세요.");
      setIsSaving(false);
    }
  }

  return (
    // 쓰던 내용이 사라지지 않게 바깥을 눌러서는 닫히지 않는다.
    <dialog ref={ref} aria-labelledby="review-title" onClose={onClose} className="m-auto max-h-[92dvh] w-[min(640px,94vw)] max-w-none overflow-y-auto rounded-[20px] bg-white p-6 text-[#2a211e] shadow-2xl backdrop:bg-[#2a211e]/40 backdrop:backdrop-blur-md sm:p-8">
      <div className="flex items-center justify-between border-b-2 border-(--brand) pb-3">
        <h2 id="review-title" className="text-xl font-bold">{title} <span className="text-sm font-normal text-(--sub)">{step} / 2</span></h2>
        <button type="button" aria-label={`${title} 닫기`} onClick={() => ref.current?.close()} className="size-9 cursor-pointer rounded-full text-xl hover:bg-(--field)">✕</button>
      </div>

      <div className="border-b border-(--line) py-5">
        <ProductLine productId={purchase.productId} name={purchase.name} option={purchase.option} />
        {dog && !initial && <p className="mt-3 text-[13px] text-(--sub)">{dog.name}{dogInfo && `(${dogInfo})`}의 후기예요.</p>}
      </div>

      <p className="flex flex-wrap items-center justify-center gap-2 border-b border-(--line) py-6 text-[15px] font-bold">
        {dog?.name ?? "우리 아이"}에게
        {questions.map(({ title, blank, choices }, index) => (
          <span key={title} className={`rounded-lg px-3 py-1.5 ${answers[index] ? "bg-(--chip) text-(--brand)" : "bg-(--field) text-(--sub)"}`}>
            {choices.find(({ code }) => code === answers[index])?.label ?? blank}
          </span>
        ))}
      </p>

      {step === 1 ? (
        <>
          {questions.map(({ title, choices }, index) => (
            <fieldset key={title} className="mt-6">
              <legend className="mb-3 text-base font-bold">{title}</legend>
              <div className="grid gap-2 sm:grid-cols-3">
                {choices.map(({ code, label }) => (
                  <label key={code} className={choice}>
                    <input
                      type="radio"
                      name={title}
                      checked={answers[index] === code}
                      onChange={() => setAnswers(answers.map((answer, i) => (i === index ? code : answer)))}
                      className="sr-only"
                    />
                    {label}
                  </label>
                ))}
              </div>
            </fieldset>
          ))}
          <fieldset className="mt-6">
            <legend className="mb-3 text-base font-bold">별점을 골라 주세요</legend>
            <div className="grid grid-cols-5 gap-2">
              {RATINGS.map((value) => (
                <label key={value} className={choice}>
                  <input type="radio" name="rating" checked={rating === value} onChange={() => setRating(value)} className="sr-only" />
                  <span aria-hidden="true">★ </span>
                  {value}점
                </label>
              ))}
            </div>
          </fieldset>
          <div className="mt-8 flex justify-end">
            <button type="button" disabled={!questions.length || answers.includes("") || !rating} onClick={() => setStep(2)} className={`${button} bg-(--brand) text-white`}>다음</button>
          </div>
        </>
      ) : (
        <>
          <label htmlFor="review-text" className="mt-6 mb-3 block text-base font-bold">
            더 남기고 싶은 말이 있나요? <span className="text-sm font-normal text-(--sub)">(안 써도 돼요)</span>
          </label>
          <textarea
            id="review-text"
            autoFocus
            rows={5}
            maxLength={MAX_TEXT}
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder="다른 보호자에게 도움이 될 이야기를 적어 주세요."
            className="w-full resize-none rounded-[10px] border border-(--line) bg-(--field) p-3.5 text-sm outline-(--brand) placeholder:text-(--sub)"
          />
          <p className="mb-2 text-right text-xs text-(--sub)">{text.length} / {MAX_TEXT}</p>
          {/* shortcut: 사진은 새로 쓸 때만 올린다. 고칠 때 더하거나 빼려면 사진 지우기 API가 필요하다 */}
          <ReviewPhotoPicker photos={photos} onChange={setPhotos} />
          <ErrorText id="review-error">{error}</ErrorText>
          <div className="mt-5 flex justify-between">
            <button type="button" onClick={() => setStep(1)} className={`${button} border border-(--line)`}>이전</button>
            <button type="button" disabled={isSaving} onClick={submit} className={`${button} bg-(--brand) text-white`}>{initial ? "고친 내용 저장하기" : "후기 등록하기"}</button>
          </div>
        </>
      )}
    </dialog>
  );
}
