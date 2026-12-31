import { AssetImage } from "@/components/AssetImage";
import { petFacts } from "../text";
import type { PhotoPost } from "../types";

/** 친구 바로가기. 누르면 피드의 그 글로 내려간다. */
export function PhotoLinks({ posts, onPick }: { posts: PhotoPost[]; onPick: (postId: string) => void }) {
  return (
    <ul aria-label="친구 바로가기" className="mx-auto grid w-full max-w-[760px] gap-3 md:grid-cols-3">
      {posts.map((post) => (
        <li key={post.postId} className="min-w-0">
          <button type="button" onClick={() => onPick(post.postId)} className="flex h-full w-full cursor-pointer items-center gap-3 rounded-[18px] bg-white p-2.5 text-left transition hover:bg-surface">
            <AssetImage src={post.imageUrls[0]} alt="" className="size-16 shrink-0 rounded-[14px] bg-surface object-cover" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[15px] font-bold">{post.petName}</span>
              <span className="block truncate text-[12px] text-foreground-muted">{petFacts(post)}</span>
              {post.products[0] && <span className="mt-1 block w-fit max-w-full truncate rounded-full bg-surface-muted px-2.5 py-0.5 text-[12px] font-bold text-brand">{post.products[0].name}</span>}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}
