import { AssetImage } from "@/components/AssetImage";
import type { PhotoPost } from "../types";

/** 저장한 사진을 세 칸씩 모아 본다. 누르면 그 글이 열린다. */
export function SavedGrid({ posts, onOpen }: { posts: PhotoPost[]; onOpen: (postId: string) => void }) {
  return (
    <ul className="grid grid-cols-3 gap-1">
      {posts.map(({ postId, petName, imageUrls }) => (
        <li key={postId}>
          <button type="button" aria-label={`${petName}의 글 열기`} onClick={() => onOpen(postId)} className="relative block aspect-square w-full cursor-pointer overflow-hidden rounded-lg bg-surface hover:opacity-90">
            <AssetImage src={imageUrls[0]} alt="" className="size-full object-cover" />
            {imageUrls.length > 1 && (
              <svg viewBox="0 0 24 24" className="absolute top-2 right-2 size-5 text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.6)]" fill="currentColor" aria-hidden><path d="M4 8h10a2 2 0 0 1 2 2v10H6a2 2 0 0 1-2-2zM8 4h10a2 2 0 0 1 2 2v10h-2V8a2 2 0 0 0-2-2H8z" /></svg>
            )}
          </button>
        </li>
      ))}
    </ul>
  );
}
