import Link from "next/link";
import { AssetImage } from "@/components/AssetImage";
import { PetFace } from "@/components/HeaderPet";
import type { DogProfile } from "@/entities/pet/types";
import { petFacts } from "../text";
import type { PhotoPost } from "../types";
import { cardStyle, softButton } from "./styles";

type Props = { dog: DogProfile; posts: PhotoPost[]; isSavedOnly: boolean; onToggleSaved: () => void };

/** 피드 오른쪽 칸: 내 아이, 저장한 사진, 비슷한 아이들이 입은 옷 */
export function PhotoAside({ dog, posts, isSavedOnly, onToggleSaved }: Props) {
  const worn = posts.filter(({ isSimilar }) => isSimilar)
    .flatMap((post) => post.products.filter(({ isActive }) => isActive).map((product) => ({ post, product })));
  return (
    <aside aria-label="내 아이와 옷" className="flex flex-col gap-6 lg:w-[300px] lg:shrink-0">
      <section aria-label="내 아이" className={cardStyle}>
        <div className="mb-4 flex items-center gap-3">
          <span className="scale-125 p-1"><PetFace photo={dog.photoUrl} /></span>
          <div className="min-w-0">
            <p className="truncate text-[17px] font-bold">{dog.name}</p>
            <p className="text-[14px] text-foreground-muted">{petFacts(dog)}</p>
          </div>
        </div>
        <button type="button" onClick={onToggleSaved} className={`w-full ${softButton}`}>{isSavedOnly ? "모든 사진 보기" : "저장한 사진 보기"}</button>
      </section>
      {worn.length > 0 && (
        <section aria-label="비슷한 아이들이 입은 옷" className={cardStyle}>
          <h2 className="mb-1 text-[17px] font-bold">비슷한 아이들이 입은 옷</h2>
          <ul>
            {worn.map(({ post, product }) => (
              <li key={`${post.postId}-${product.productId}`}>
                <Link href={`/products/${product.productId}`} className="flex items-center gap-3 rounded-xl py-2.5 hover:bg-surface">
                  <AssetImage src={product.imageUrl} alt="" className="size-16 shrink-0 rounded-xl bg-surface object-cover" />
                  <span className="min-w-0">
                    <span className="line-clamp-2 text-[15px] font-bold">{product.name}</span>
                    <span className="block text-[13px] text-foreground-muted">{[post.petName, post.weightKg !== null && `${post.weightKg}kg`].filter(Boolean).join(" · ")}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </aside>
  );
}
