import { AssetImage } from "@/components/AssetImage";
import type { DogProfile } from "@/entities/pet/types";
import { similarReasons } from "../text";
import type { PhotoPost } from "../types";
import { onPhoto } from "./styles";

/** 우리 아이 옆에 놓인 친구 사진. 누르면 아래 소식의 그 글로 내려간다. className에는 넓은 화면의 크기와 기울기를 적는다. */
export function FriendCard({ post, dog, className, onPick }: { post: PhotoPost; dog: DogProfile | null; className: string; onPick: () => void }) {
  const reason = similarReasons(dog, post)[0];
  const product = post.products[0]?.name;
  return (
    <button type="button" onClick={onPick}
      className={`relative aspect-[215/280] w-[calc(50%-6px)] max-w-[215px] flex-none cursor-pointer overflow-hidden rounded-3xl bg-surface-muted text-left shadow-[0_18px_36px_rgba(74,46,39,0.16)] transition hover:-translate-y-1 ${className}`}>
      <AssetImage src={post.imageUrls[0]} alt="" className="absolute inset-0 size-full object-cover" />
      {reason && <span className={`absolute top-2.5 left-2.5 rounded-[14px] px-3 py-1 text-[12px] font-bold ${onPhoto}`}>{reason}</span>}
      <span className={`absolute inset-x-2.5 bottom-2.5 rounded-2xl px-3 py-2 leading-[1.35] ${onPhoto}`}>
        <b className="block truncate text-[15px]">{post.petName}</b>
        {product && <span className="block truncate text-[12px] text-foreground-muted">{product}</span>}
      </span>
    </button>
  );
}
