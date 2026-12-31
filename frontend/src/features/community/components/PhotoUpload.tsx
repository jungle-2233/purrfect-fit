"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { ErrorText } from "@/components/Card";
import type { DogProfile } from "@/entities/pet/types";
import { PHOTO_GUIDE, PHOTO_TYPES } from "@/lib/photo";
import { createPost } from "../api";
import { usePickPhotos } from "../hooks/usePickPhotos";
import { useSubmit } from "../hooks/useSubmit";
import { CONTENT_MAX, petFacts, PHOTO_MAX } from "../text";
import type { Purchase } from "../types";
import { AskFirst, MyDogGate } from "./MyDogGate";
import { markPosted } from "./MyPosts";
import { PhotoSlides } from "./PhotoSlides";
import { fieldStyle, mainButton, pageTitle, softButton } from "./styles";
import { TagDialog } from "./TagDialog";

/** 사진을 고르고 글을 써서 올리는 화면 */
export function PhotoUpload() {
  return (
    <MyDogGate next="/community/photos/new">
      {(dog) => dog ? <UploadForm dog={dog} /> : <AskFirst title="먼저 강아지를 등록해 주세요." href="/dog-profile" label="강아지 등록하기" />}
    </MyDogGate>
  );
}

function UploadForm({ dog }: { dog: DogProfile }) {
  const router = useRouter();
  const [photos, setPhotos] = useState<string[]>([]);
  const [content, setContent] = useState("");
  const [purchase, setPurchase] = useState<Purchase | null>(null);
  const [isTagging, setIsTagging] = useState(false);
  const { isReading, error: photoError, pick } = usePickPhotos(setPhotos);
  const { isSaving, error, submit } = useSubmit();
  const facts = petFacts(dog);

  const photoButton = (style: string, label: string) => (
    <label className={`${style} has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-brand`}>
      {isReading ? "사진을 여는 중" : label}
      <input type="file" accept={PHOTO_TYPES.join(",")} multiple disabled={isReading || isSaving} onChange={pick} className="sr-only" />
    </label>
  );

  async function upload() {
    if (!(await submit(() => createPost(dog, { photos, content, purchase })))) return;
    markPosted();
    router.replace("/community/photos/mine"); // 뒤로 가도 다 쓴 글쓰기 화면이 나오지 않게 한다
  }

  if (photos.length === 0) {
    return (
      <Page title={`${dog.name}의 사진을 골라 주세요`}>
        <div className="flex flex-col items-center gap-3 rounded-[20px] border-2 border-dashed border-brand/30 px-4 py-16 text-center">
          {photoButton(mainButton, "사진 선택")}
          <p className="text-[13px] break-keep text-foreground-muted">{PHOTO_MAX}장까지 · {PHOTO_GUIDE}<br />태그 없이도 글을 올릴 수 있어요.</p>
          <ErrorText id="community-photo-error">{photoError}</ErrorText>
        </div>
      </Page>
    );
  }

  return (
    <Page title="사진 올리기">
      <div className="grid gap-6 md:grid-cols-[300px_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-2.5">
          <PhotoSlides key={photos[0]} imageUrls={photos} petName={dog.name} />
          {photoButton(`w-full ${softButton}`, "사진 바꾸기")}
          <ErrorText id="community-photo-error">{photoError}</ErrorText>
        </div>
        <form className="flex min-w-0 flex-col gap-3" onSubmit={(event) => { event.preventDefault(); void upload(); }}>
          <textarea aria-label="글" rows={4} maxLength={CONTENT_MAX} value={content} onChange={(event) => setContent(event.target.value)}
            placeholder={`${dog.name}의 오늘을 들려주세요. 안 써도 돼요.`} className={`resize-none ${fieldStyle}`} />
          {facts && (
            <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-[13px] break-keep text-foreground-muted">
              <span className="rounded-full bg-surface-muted px-3 py-1 text-[12px] font-bold text-brand">{facts}</span>
              올릴 때의 견종·체중이 글에 남아요.
            </p>
          )}
          <button type="button" disabled={isSaving} onClick={() => setIsTagging(true)} className={softButton}>
            {purchase ? <><span className="truncate">{purchase.product.name}</span><span className="shrink-0">&nbsp;태그됨 · 바꾸기</span></> : "+ 산 상품 태그하기 (선택)"}
          </button>
          <button type="submit" disabled={isSaving || isReading} className={mainButton}>{isSaving ? "올리는 중" : "올리기"}</button>
          <ErrorText id="community-post-error">{error}</ErrorText>
        </form>
      </div>
      {isTagging && <TagDialog current={purchase} onClose={() => setIsTagging(false)} onPick={(next) => { setPurchase(next); setIsTagging(false); }} />}
    </Page>
  );
}

function Page({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-[772px] pt-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className={pageTitle}>{title}</h1>
        <Link href="/community/photos/mine" className="flex min-h-11 shrink-0 items-center text-[14px] font-bold text-brand underline underline-offset-4">내 글</Link>
      </div>
      <section aria-label={title} className="mt-3 rounded-[22px] bg-white p-4 sm:p-6">{children}</section>
    </div>
  );
}
