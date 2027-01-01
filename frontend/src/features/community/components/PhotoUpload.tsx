"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { AssetImage } from "@/components/AssetImage";
import { ErrorText } from "@/components/Card";
import { PawIcon } from "@/components/icons";
import { useConfirm } from "@/components/useConfirm";
import type { DogProfile } from "@/entities/pet/types";
import { PHOTO_GUIDE } from "@/lib/photo";
import { createPost } from "../api";
import { usePickPhotos } from "../hooks/usePickPhotos";
import { useProductTag } from "../hooks/useProductTag";
import { useSubmit } from "../hooks/useSubmit";
import { CONTENT_MAX, moveItem, petFacts, PHOTO_MAX, suggestHashtags, WRITE_PATH } from "../text";
import { HashtagField } from "./HashtagField";
import { AskFirst } from "./MyDogGate";
import { markPosted } from "./MyPosts";
import { PhotoFileButton } from "./PhotoFileButton";
import { PhotoOrder } from "./PhotoOrder";
import { mainButton } from "./styles";
import { TagPanel } from "./TagPanel";
import { TagRow } from "./TagRow";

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
  const [postId] = useState(() => crypto.randomUUID()); // 다시 눌러도 같은 글이 두 번 올라가지 않는다
  const [photos, setPhotos] = useState<string[]>([]);
  const [picked, setPicked] = useState("");
  const [content, setContent] = useState("");
  const [hashtags, setHashtags] = useState<string[]>([]);
  const { tag, look, pick: pickTag } = useProductTag();
  const { purchase } = tag;
  const tagButton = useRef<HTMLButtonElement>(null);
  const [isTagging, setIsTagging] = useState(false);
  const { isReading, error: photoError, read, clearError } = usePickPhotos();
  const { isSaving, error, submit } = useSubmit();
  const { confirm, dialog: confirmDialog } = useConfirm();
  const isBusy = isReading || isSaving;
  const shown = photos.includes(picked) ? picked : photos[0];
  const facts = petFacts(dog);
  const hasDraft = photos.length > 0 || content.trim() !== "" || hashtags.length > 0 || purchase !== null;

  function changePhotos(next: string[]) {
    setPhotos(next);
    void look(next[0]);
  }

  function closeTags() {
    setIsTagging(false);
    requestAnimationFrame(() => tagButton.current?.focus()); // 오른쪽 칸이 다시 보인 뒤에 초점을 돌려준다
  }

  /** 고른 사진으로 목록을 새로 만든다. 같은 사진은 한 번만 넣는다. */
  async function pick(files: File[], limit: number, place: (added: string[]) => string[]) {
    const added = await read(files, limit);
    if (added.length === 0) return;
    changePhotos([...new Set(place(added))]);
    setPicked(added[0]);
  }
  const addPhotos = (files: File[]) => pick(files, PHOTO_MAX - photos.length, (added) => [...photos, ...added]);

  async function close() {
    if (isSaving) return;
    if (hasDraft && !(await confirm("쓰던 글을 그만 쓸까요?", "그만 쓰기", { detail: "고른 사진과 쓴 글이 사라져요.", cancelLabel: "계속 쓰기" }))) return;
    onClose();
  }

  async function upload() {
    if (!(await submit(async () => void await createPost(postId, dog.petId, { photos, content, hashtags, purchase }), "글을 올리지 못했어요. 잠시 뒤에 다시 눌러 주세요."))) return;
    markPosted();
    router.replace("/community/photos/mine"); // 뒤로 가도 다 쓴 글쓰기 창이 나오지 않게 한다
  }

  return (
    <Frame title={isTagging ? "상품 태그" : "새 글 쓰기"} onClose={isTagging ? closeTags : close} onBack={isTagging ? closeTags : undefined} onDropPhotos={(files) => { if (!isBusy) void addPhotos(files); }}
      action={!isTagging && <button type="button" disabled={isBusy || photos.length === 0} onClick={() => void upload()} className={mainButton}>{isSaving ? "올리는 중" : "올리기"}</button>}>
      <div className="px-6 py-2 empty:hidden">
        <ErrorText id="community-post-error">{error ?? photoError}</ErrorText>
      </div>
      <fieldset disabled={isBusy} className="flex min-h-0 min-w-0 flex-1 flex-col lg:flex-row">
        <div onDragStart={(event) => event.preventDefault()} className="relative aspect-square max-h-[52dvh] w-full shrink-0 bg-surface lg:aspect-auto lg:max-h-none lg:w-[60.4%]">
          {photos.length === 0 ? (
            <div className="absolute inset-4 flex flex-col items-center justify-center gap-3 rounded-[20px] border-2 border-dashed border-brand/30 px-4 text-center lg:inset-6">
              <span className="hidden size-[84px] place-items-center rounded-full bg-surface-muted text-brand lg:grid"><Icon d="M6 4h12a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3zM9 10h.01M6 20l8-8 7 6" className="size-[38px]" /></span>
              <p className="text-[18px] font-bold tracking-[-0.02em] break-keep lg:text-[21px]">{dog.name}의 사진을 넣어 주세요</p>
              <PhotoFileButton multiple onPick={(files) => void addPhotos(files)} className={mainButton}>{isReading ? "사진을 여는 중" : "사진 선택"}</PhotoFileButton>
              <p className="text-[13px] break-keep text-foreground-muted"><span className="hidden lg:inline">여기로 끌어다 놓아도 돼요. </span>{PHOTO_MAX}장까지 · {PHOTO_GUIDE}</p>
              {!hasDraft && <Link href="/community/photos/mine" className="flex min-h-11 items-center px-2 text-[14px] font-bold text-brand underline underline-offset-4">내가 올린 글 보기</Link>}
            </div>
          ) : <>
              <AssetImage src={shown} alt={`${dog.name} 사진 ${photos.length}장 중 ${photos.indexOf(shown) + 1}번째`} className="absolute inset-0 size-full object-cover" />
              <div className="absolute inset-x-4 bottom-4 flex justify-between gap-2">
                <div className="flex gap-2">
                  <PhotoFileButton onPick={(files) => void pick(files, 1, ([next]) => photos.map((photo) => (photo === shown ? next : photo)))} className={photoButton}>
                    {isReading ? "사진을 여는 중" : "사진 바꾸기"}
                  </PhotoFileButton>
                  <button type="button" aria-label="이 사진 빼기" onClick={() => { changePhotos(photos.filter((photo) => photo !== shown)); clearError(); }} className={`cursor-pointer ${photoButton}`}>빼기</button>
                </div>
                {photos.length < PHOTO_MAX && <PhotoFileButton multiple onPick={(files) => void addPhotos(files)} className={photoButton}><Icon d={PLUS} className="size-[18px]" />사진 추가</PhotoFileButton>}
              </div>
          </>}
        </div>
        {isTagging && <TagPanel current={purchase} onPick={(next) => { pickTag(next); closeTags(); }} />}
        <div hidden={isTagging} className="min-w-0 flex-1 pb-6 lg:overflow-y-auto">
          <div className="flex items-center gap-3 px-6 pt-5">
            <span className="grid size-11 shrink-0 place-items-center overflow-hidden rounded-full bg-brand-soft">
              {dog.photoUrl ? <AssetImage src={dog.photoUrl} alt="" className="size-full object-cover" /> : <PawIcon className="w-6 text-brand" />}
            </span>
            <div className="min-w-0 leading-[1.35]"><b className="block truncate text-[16px]">{dog.name}</b>{facts && <span className="text-[13px] text-foreground-muted">{facts}</span>}</div>
          </div>
          <textarea aria-label="글" maxLength={CONTENT_MAX} value={content} onChange={(event) => setContent(event.target.value)} placeholder={`${dog.name}의 오늘을 남겨 보세요`}
            className="block h-[120px] w-full resize-none bg-transparent px-6 py-[18px] text-[17px] leading-[1.55] -outline-offset-2 placeholder:text-foreground-muted lg:h-[170px]" />
          <div className="px-6 pt-1 pb-[18px]">
            <p className="flex flex-wrap items-center gap-x-2"><b className="text-[14px]">올린 사진</b><span className="text-[13px] text-foreground-muted">{photos.length > 0 ? "끌어서 순서를 바꿀 수 있어요" : "맨 앞 사진이 대표 사진이 돼요"}</span></p>
            <PhotoOrder photos={photos} shown={shown} onShow={setPicked} onMove={(from, to) => setPhotos(moveItem(photos, from, to))}>
              {photos.length < PHOTO_MAX && (
                <PhotoFileButton multiple label="사진 더 올리기" onPick={(files) => void addPhotos(files)}
                  className="flex aspect-square flex-col items-center justify-center gap-0.5 rounded-[14px] border-[1.5px] border-dashed border-brand/25 bg-surface/40 text-[12px] font-bold text-brand hover:bg-surface">
                  <Icon d={PLUS} className="size-5" />추가
                </PhotoFileButton>
              )}
            </PhotoOrder>
          </div>
          <TagRow tag={tag} buttonRef={tagButton} icon={<Icon d="M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9zM8 8h.01" />} arrow={<Icon d="M9 6l6 6-6 6" className="size-5" />}
            onOpen={() => setIsTagging(true)} onRemove={() => { pickTag(null); tagButton.current?.focus(); }} />
          <HashtagField tags={hashtags} suggested={suggestHashtags(dog, content, purchase, hashtags)} onChange={setHashtags} />
          <p className="px-6 pt-4 text-[13px] break-keep text-foreground-muted">올릴 때의 견종과 체중이 글에 함께 남아요.</p>
        </div>
      </fieldset>
      {confirmDialog}
    </Frame>
  );
}

/** 창의 틀. 휴대폰에서는 화면을 꽉 채운다. */
function Frame({ title: name = "새 글 쓰기", onClose, onBack, onDropPhotos, action, children }: { title?: string; onClose: () => void; onBack?: () => void; onDropPhotos?: (files: File[]) => void; action?: ReactNode; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const title = useId();

  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return (
    // 사진 고르기를 취소해도 cancel이 여기까지 올라와서, 창에서 난 것만 닫기로 본다
    <dialog ref={ref} aria-labelledby={title} onCancel={(event) => { if (event.target !== event.currentTarget) return; event.preventDefault(); if (event.cancelable) onClose(); }}
      // Esc를 잇달아 누르면 브라우저가 막을 수 없게 닫는다. 그때는 창을 다시 띄우고 닫을지 묻는다.
      onClose={({ target, currentTarget }) => { if (target !== currentTarget || currentTarget.open || !currentTarget.isConnected) return; currentTarget.showModal(); onClose(); }}
      // 창 어디에 놓아도 사진으로 받는다. 막지 않으면 브라우저가 그 사진을 열어 쓰던 글이 사라진다.
      onDragOver={(event) => { if (event.dataTransfer.types.includes("Files")) event.preventDefault(); }}
      onDrop={(event) => { if (!event.dataTransfer.types.includes("Files")) return; event.preventDefault(); onDropPhotos?.(Array.from(event.dataTransfer.files)); }}
      className="h-dvh max-h-none w-screen max-w-none flex-col overflow-hidden bg-white text-foreground backdrop:bg-[#2a1f1c]/60 open:flex lg:m-auto lg:h-[min(760px,calc(100dvh-32px))] lg:w-[min(1160px,calc(100vw-32px))] lg:rounded-3xl">
      <div className="grid h-[60px] shrink-0 grid-cols-[1fr_auto_1fr] items-center border-b border-surface-border px-3">
        <button type="button" aria-label={onBack ? "글 쓰기로 돌아가기" : "닫기"} onClick={onBack ?? onClose} className="grid size-11 cursor-pointer place-items-center rounded-full text-brand hover:bg-surface">
          <Icon d={onBack ? "M20 12H4M10 6l-6 6 6 6" : "M6 6l12 12M18 6L6 18"} />
        </button>
        <h2 id={title} className="text-[18px] font-bold">{name}</h2>
        <div className="justify-self-end">{action}</div>
      </div>
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto lg:overflow-hidden">{children}</div>
    </dialog>
  );
}
