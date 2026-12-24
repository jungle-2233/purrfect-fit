"use client";

import { useEffect, useRef, useState } from "react";
import { ErrorText } from "@/components/Card";
import { findProduct, questionsFor } from "../productInfo";
import type { Purchase } from "../types";
import { ProductLine } from "./ProductLine";

type Props = {
  purchase: Purchase;
  dogName: string;
  onClose: () => void;
  onSubmit: (answers: string[], text: string) => Promise<void>;
};

const MAX_TEXT = 500;
const button = "h-12 cursor-pointer rounded-[14px] px-7 text-sm font-bold disabled:cursor-not-allowed disabled:opacity-40";

export function ReviewDialog({ purchase, dogName, onClose, onSubmit }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const product = findProduct(purchase.productId);
  const questions = product ? questionsFor(product) : [];
  const [answers, setAnswers] = useState<string[]>(() => questions.map(() => ""));
  const [step, setStep] = useState<1 | 2>(1);
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => ref.current?.showModal(), []);

  async function submit() {
    setIsSaving(true);
    setError("");
    try {
      await onSubmit(answers, text);
    } catch {
      setError("후기를 저장하지 못했어요. 다시 눌러 주세요.");
      setIsSaving(false);
    }
  }

  return (
    // 쓰던 내용이 사라지지 않게 바깥을 눌러서는 닫히지 않는다.
    <dialog ref={ref} aria-labelledby="review-title" onClose={onClose} className="m-auto max-h-[92dvh] w-[min(640px,94vw)] max-w-none overflow-y-auto rounded-[20px] bg-white p-6 text-[#2a211e] shadow-2xl backdrop:bg-[#2a211e]/40 backdrop:backdrop-blur-md sm:p-8">
      <div className="flex items-center justify-between border-b-2 border-(--brand) pb-3">
        <h2 id="review-title" className="text-xl font-bold">후기 쓰기 <span className="text-sm font-normal text-(--sub)">{step} / 2</span></h2>
        <button type="button" aria-label="후기 쓰기 닫기" onClick={() => ref.current?.close()} className="size-9 cursor-pointer rounded-full text-xl hover:bg-(--field)">✕</button>
      </div>

      <div className="border-b border-(--line) py-5">
        <ProductLine productId={purchase.productId} option={purchase.option} />
      </div>

      <p className="flex flex-wrap items-center justify-center gap-2 border-b border-(--line) py-6 text-[15px] font-bold">
        {dogName}에게
        {questions.map(({ title, blank }, index) => (
          <span key={title} className={`rounded-lg px-3 py-1.5 ${answers[index] ? "bg-(--chip) text-(--brand)" : "bg-(--field) text-(--sub)"}`}>
            {answers[index] || blank}
          </span>
        ))}
      </p>

      {step === 1 ? (
        <>
          {questions.map(({ title, choices }, index) => (
            <fieldset key={title} className="mt-6">
              <legend className="mb-3 text-base font-bold">{title}</legend>
              <div className="grid gap-2 sm:grid-cols-3">
                {choices.map((choice) => (
                  <label key={choice} className="flex min-h-12 cursor-pointer items-center justify-center rounded-[10px] border border-(--line) px-2 text-center text-sm font-bold hover:border-(--brand) has-checked:border-(--brand) has-checked:bg-(--brand) has-checked:text-white has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-(--brand)">
                    <input
                      type="radio"
                      name={title}
                      checked={answers[index] === choice}
                      onChange={() => setAnswers(answers.map((answer, i) => (i === index ? choice : answer)))}
                      className="sr-only"
                    />
                    {choice}
                  </label>
                ))}
              </div>
            </fieldset>
          ))}
          <div className="mt-8 flex justify-end">
            <button type="button" disabled={!questions.length || answers.includes("")} onClick={() => setStep(2)} className={`${button} bg-(--brand) text-white`}>다음</button>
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
          <ErrorText id="review-error">{error}</ErrorText>
          <div className="mt-5 flex justify-between">
            <button type="button" onClick={() => setStep(1)} className={`${button} border border-(--line)`}>이전</button>
            <button type="button" disabled={isSaving} onClick={submit} className={`${button} bg-(--brand) text-white`}>후기 등록하기</button>
          </div>
        </>
      )}
    </dialog>
  );
}
