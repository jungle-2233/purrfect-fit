"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useLayoutEffect, useRef, useState, type ChangeEvent, type ReactNode } from "react";
import { AssetImage } from "@/components/AssetImage";
import { ErrorText } from "@/components/Card";
import { PawIcon } from "@/components/icons";
import { useConfirm } from "@/components/useConfirm";
import type { DogProfile } from "@/entities/pet/types";
import { PHOTO_GUIDE } from "@/lib/photo";
import { createPost } from "../api";
import { usePickPhotos } from "../hooks/usePickPhotos";
import { useSubmit } from "../hooks/useSubmit";
import { CONTENT_MAX, moveItem, petFacts, PHOTO_MAX, suggestHashtags, WRITE_PATH } from "../text";
import type { Purchase } from "../types";
import { HashtagField } from "./HashtagField";
import { AskFirst } from "./MyDogGate";
import { markPosted } from "./MyPosts";
import { PhotoFileButton } from "./PhotoFileButton";
import { PhotoOrder } from "./PhotoOrder";
import { mainButton, softButton } from "./styles";
import { TagDialog } from "./TagDialog";

const Icon = ({ d, className = "size-[22px]" }: { d: string; className?: string }) => (
  <svg viewBox="0 0 24 24" className={`shrink-0 ${className}`} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>
);
const PLUS = "M12 5v14M5 12h14";
const photoButton = "inline-flex min-h-[46px] items-center gap-2 rounded-full bg-white/95 px-[18px] text-[14px] font-bold text-brand shadow-pawfit-sm hover:bg-white";

type Props = { dog: DogProfile | null; needsLogin: boolean; onClose: () => void };

/** 커뮤니티 홈 위에 뜨는 새 글 쓰기 창 */
export function PhotoUpload({ dog, needsLogin, onClose }: Props) {
  if (needsLogin) return <Frame onClose={onClose}><AskFirst title="먼저 로그인해 주세요." href={`/login?next=${encodeURIComponent(WRITE_PATH)}`} label="로그인하기" /></Frame>;
  if (!dog) return <Frame onClose={onClose}><AskFirst title="먼저 강아지를 등록해 주세요." href="/dog-profile" label="강아지 등록하기" /></Frame>;
  return <UploadForm dog={dog} onClose={onClose} />;
}

function UploadForm({ dog, onClose }: { dog: DogProfile; onClose: () => void }) {
  const router = useRouter();
  const [photos, setPhotos] = useState<string[]>([]);
  const [picked, setPicked] = useState("");
  const [isWriting, setIsWriting] = useState(false);
  const [content, setContent] = useState("");
  const [hashtags, setHashtags] = useState<string[]>([]);
  const [purchase, setPurchase] = useState<Purchase | null>(null);
  const [isTagging, setIsTagging] = useState(false);
  const { isReading, error: photoError, read } = usePickPhotos();
  const { isSaving, error, submit } = useSubmit();
  const { confirm, dialog: confirmDialog } = useConfirm();
  const isBusy = isReading || isSaving;
  const shown = photos.includes(picked) ? picked : photos[0];
  const facts = petFacts(dog);

  /** 고른 사진으로 목록을 새로 만든다. 같은 사진은 한 번만 넣는다. */
  async function pick(event: ChangeEvent<HTMLInputElement>, limit: number, place: (added: string[]) => string[]) {
    const added = await read(event, limit);
    if (added.length === 0) return;
    setPhotos([...new Set(place(added))]);
    setPicked(added[0]);
    setIsWriting(true);
  }
  const addPhotos = (event: ChangeEvent<HTMLInputElement>) => pick(event, PHOTO_MAX - photos.length, (added) => [...photos, ...added]);

  async function close() {
    if (isSaving) return;
    if (photos.length > 0 && !(await confirm("쓰던 글을 그만 쓸까요?", "그만 쓰기", { detail: "고른 사진과 쓴 글이 사라져요.", cancelLabel: "계속 쓰기" }))) return;
    onClose();
  }

  async function upload() {
    if (!(await submit(() => createPost(dog, { photos, content, hashtags, purchase })))) return;
    markPosted();
    router.replace("/community/photos/mine"); // 뒤로 가도 다 쓴 글쓰기 창이 나오지 않게 한다
  }

  if (!isWriting) {
    return (
      <Frame onClose={close} action={<Link href="/community/photos/mine" className="flex min-h-11 items-center px-2 text-[14px] font-bold text-brand underline underline-offset-4">내 글</Link>}>
        <fieldset disabled={isBusy} className="m-4 flex flex-1 flex-col items-center justify-center gap-3 rounded-[20px] border-2 border-dashed border-brand/30 px-4 py-16 text-center lg:m-6">
          <p className="text-[21px] font-bold tracking-[-0.02em] break-keep">{dog.name}의 사진을 골라 주세요</p>
          <PhotoFileButton multiple onPick={(event) => void pick(event, PHOTO_MAX, (added) => added)} className={mainButton}>{isReading ? "사진을 여는 중" : "사진 선택"}</PhotoFileButton>
          {photos.length > 0 && <button type="button" onClick={() => setIsWriting(true)} className={softButton}>고른 사진으로 계속 쓰기</button>}
          <p className="text-[13px] break-keep text-foreground-muted">{PHOTO_MAX}장까지 · {PHOTO_GUIDE}<br />태그 없이도 글을 올릴 수 있어요.</p>
          <ErrorText id="community-photo-error">{photoError}</ErrorText>
        </fieldset>
        {confirmDialog}
      </Frame>
    );
  }

  return (
    <Frame onClose={close} onBack={() => !isBusy && setIsWriting(false)}
      action={<button type="button" disabled={isBusy} onClick={() => void upload()} className={mainButton}>{isSaving ? "올리는 중" : "올리기"}</button>}>
      <div className="px-6 py-2 empty:hidden">
        <ErrorText id="community-post-error">{error ?? photoError}</ErrorText>
      </div>
      <fieldset disabled={isBusy} className="flex min-h-0 min-w-0 flex-1 flex-col lg:flex-row">
        <div className="relative aspect-square max-h-[52dvh] w-full shrink-0 bg-surface lg:aspect-auto lg:max-h-none lg:w-[60.4%]">
          <AssetImage src={shown} alt={`${dog.name} 사진 ${photos.length}장 중 ${photos.indexOf(shown) + 1}번째`} className="absolute inset-0 size-full object-cover" />
          <div className="absolute inset-x-4 bottom-4 flex justify-between gap-2">
            <PhotoFileButton onPick={(event) => void pick(event, 1, ([next]) => photos.map((photo) => (photo === shown ? next : photo)))} className={photoButton}>
              {isReading ? "사진을 여는 중" : "사진 바꾸기"}
            </PhotoFileButton>
            {photos.length < PHOTO_MAX && <PhotoFileButton multiple onPick={(event) => void addPhotos(event)} className={photoButton}><Icon d={PLUS} className="size-[18px]" />사진 추가</PhotoFileButton>}
          </div>
        </div>
        <div className="min-w-0 flex-1 pb-6 lg:overflow-y-auto">
          <div className="flex items-center gap-3 px-6 pt-5">
            <span className="grid size-11 shrink-0 place-items-center overflow-hidden rounded-full bg-brand-soft">
              {dog.photoUrl ? <AssetImage src={dog.photoUrl} alt="" className="size-full object-cover" /> : <PawIcon className="w-6 text-brand" />}
            </span>
            <div className="min-w-0 leading-[1.35]"><b className="block truncate text-[16px]">{dog.name}</b>{facts && <span className="text-[13px] text-foreground-muted">{facts}</span>}</div>
          </div>
          <textarea aria-label="글" maxLength={CONTENT_MAX} value={content} onChange={(event) => setContent(event.target.value)} placeholder={`${dog.name}의 오늘을 남겨 보세요`}
            className="block h-[120px] w-full resize-none bg-transparent px-6 py-[18px] text-[17px] leading-[1.55] -outline-offset-2 placeholder:text-foreground-muted lg:h-[170px]" />
          <div className="px-6 pt-1 pb-[18px]">
            <p className="flex flex-wrap items-center gap-x-2"><b className="text-[14px]">올린 사진</b><span className="text-[13px] text-foreground-muted">끌어서 순서를 바꿀 수 있어요</span></p>
            <PhotoOrder photos={photos} shown={shown} onShow={setPicked} onMove={(from, to) => setPhotos(moveItem(photos, from, to))}>
              {photos.length < PHOTO_MAX && (
                <PhotoFileButton multiple label="사진 더 올리기" onPick={(event) => void addPhotos(event)}
                  className="flex aspect-square flex-col items-center justify-center gap-0.5 rounded-[14px] border-[1.5px] border-dashed border-brand/25 bg-surface/40 text-[12px] font-bold text-brand hover:bg-surface">
                  <Icon d={PLUS} className="size-5" />추가
                </PhotoFileButton>
              )}
            </PhotoOrder>
          </div>
          <button type="button" onClick={() => setIsTagging(true)} className="flex min-h-[72px] w-full cursor-pointer items-center gap-3 border-y border-surface-border px-6 py-3 text-left -outline-offset-2 hover:bg-surface/50">
            <span className="text-brand"><Icon d="M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9zM8 8h.01" /></span>
            <span className="min-w-0 flex-1 leading-[1.4]">
              <b className="block truncate text-[15px]">{purchase?.product.name ?? "산 상품 태그"}</b>
              <span className="text-[13px] break-keep text-foreground-muted">{purchase ? "태그했어요 · 눌러서 바꾸기" : "선택 · 배송 완료된 상품만 고를 수 있어요"}</span>
            </span>
            <Icon d="M9 6l6 6-6 6" className="size-5" />
          </button>
          <HashtagField tags={hashtags} suggested={suggestHashtags(dog, content, purchase, hashtags)} onChange={setHashtags} />
          <p className="px-6 pt-4 text-[13px] break-keep text-foreground-muted">올릴 때의 견종과 체중이 글에 함께 남아요.</p>
        </div>
      </fieldset>
      {isTagging && <TagDialog current={purchase} onClose={() => setIsTagging(false)} onPick={(next) => { setPurchase(next); setIsTagging(false); }} />}
      {confirmDialog}
    </Frame>
  );
}

/** 창의 틀. 휴대폰에서는 화면을 꽉 채운다. */
function Frame({ onClose, onBack, action, children }: { onClose: () => void; onBack?: () => void; action?: ReactNode; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const title = useId();

  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return (
    // 사진 고르기를 취소해도 cancel이 여기까지 올라와서, 창에서 난 것만 닫기로 본다
    <dialog ref={ref} aria-labelledby={title} onCancel={(event) => { if (event.target !== event.currentTarget) return; event.preventDefault(); onClose(); }}
      className="h-dvh max-h-none w-screen max-w-none flex-col overflow-hidden bg-white text-foreground backdrop:bg-[#2a1f1c]/60 open:flex lg:m-auto lg:h-[min(760px,calc(100dvh-32px))] lg:w-[min(1160px,calc(100vw-32px))] lg:rounded-3xl">
      <div className="grid h-[60px] shrink-0 grid-cols-[1fr_auto_1fr] items-center border-b border-surface-border px-3">
        <button type="button" aria-label={onBack ? "사진 고르기로 돌아가기" : "닫기"} onClick={onBack ?? onClose} className="grid size-11 cursor-pointer place-items-center rounded-full text-brand hover:bg-surface">
          <Icon d={onBack ? "M20 12H4M10 6l-6 6 6 6" : "M6 6l12 12M18 6L6 18"} />
        </button>
        <h2 id={title} className="text-[18px] font-bold">새 글 쓰기</h2>
        <div className="justify-self-end">{action}</div>
      </div>
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto lg:overflow-hidden">{children}</div>
    </dialog>
  );
}
