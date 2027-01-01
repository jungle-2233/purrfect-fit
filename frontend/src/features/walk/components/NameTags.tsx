import type { Ref } from "react";
import type { FieldPlace } from "@/components/dog-3d/AnimatedDogViewer";
import { AssetImage } from "@/components/AssetImage";
import type { ClothItem } from "@/components/dog-3d/clothItem";
import { PawIcon } from "@/components/icons";
import { useProducts } from "@/entities/product/useProducts";
import type { Line } from "../hooks/useWalkLive";
import { createTagLayout } from "../tagLayout";

const ME = "me";

export type Tag = {
  /** 내 강아지는 null */
  id: string | null;
  name: string;
  imageUrl: string | null;
  /** 이름 아래에 적는 것 */
  note: string | null;
  isOnline: boolean;
  /** 이 강아지가 마지막으로 한 말 */
  line: Line | undefined;
  /** 입고 있는 옷. 안 입었으면 null */
  cloth: ClothItem | null;
};

/** 강아지의 이름표와 말풍선. 자리는 createTagMover가 그릴 때마다 옮긴다. 옷을 입은 강아지의 이름표를 누르면 어떤 상품인지 보여 준다. */
export function NameTags({ ref, tags, onShowOutfit }: { ref: Ref<HTMLUListElement>; tags: Tag[]; onShowOutfit: (id: string | null) => void }) {
  return (
    <ul ref={ref} aria-label="함께 걷는 강아지" className="pointer-events-none fixed inset-x-0 top-(--field-top,0px) z-0 h-(--field-height,100%) overflow-hidden">
      {tags.map(({ id, name, imageUrl, note, isOnline, line, cloth }) => (
        <li key={id ?? ME} data-tag={id ?? ME} className="absolute top-0 left-0 flex flex-col items-center gap-1.5 opacity-0">
          {line && (
            <p key={line.id} aria-hidden onAnimationEnd={({ currentTarget }) => { currentTarget.hidden = true; }} style={{ animationDuration: `${4 + line.text.length * 0.06}s` }}
              className="max-w-[240px] animate-[speech_4s_both] rounded-2xl bg-white px-3.5 py-2 text-[15px] font-semibold leading-[1.4] shadow-lg wrap-anywhere max-lg:max-w-[180px]">
              {line.text}
            </p>
          )}
          <Label tag={{ id, name, imageUrl, note, isOnline, cloth, line }} onShowOutfit={onShowOutfit} />
        </li>
      ))}
    </ul>
  );
}

function Label({ tag: { id, name, imageUrl, note, isOnline, cloth }, onShowOutfit }: { tag: Tag; onShowOutfit: (id: string | null) => void }) {
  const look = `flex items-center gap-1.5 rounded-full py-1 pl-1 text-left text-[13px] leading-[1.25] whitespace-nowrap ${id === null ? "bg-brand text-white in-data-typing:hidden" : "bg-white/90"}`;
  const inside = (
    <>
      <span aria-hidden className="relative grid size-8 shrink-0 place-items-center rounded-full bg-brand-soft text-brand">
        {imageUrl ? <AssetImage src={imageUrl} alt="" className="absolute inset-0 size-full rounded-full object-cover" /> : <PawIcon className="w-4" />}
        {isOnline && <span className="absolute -right-0.5 -bottom-0.5 size-3 rounded-full border-2 border-white bg-safe" />}
      </span>
      <span>
        <strong className="block">{name}</strong>
        {note && <span className="text-[12px] text-foreground-muted">{note}</span>}
        {isOnline && id !== null && <span className="sr-only">지금 들어와 있어요</span>}
      </span>
    </>
  );
  if (!cloth) return <span className={`${look} pr-3`}>{inside}</span>;
  return (
    <button type="button" className={`${look} pointer-events-auto min-h-11 pr-1 shadow-md transition-shadow hover:shadow-lg`}
      onClick={({ currentTarget, detail }) => {
        if (detail) currentTarget.blur(); // 마우스로 눌렀으면 창을 닫은 뒤에 치는 엔터가 다시 이 단추를 누르지 않게
        onShowOutfit(id);
      }}>
      {inside}
      <ClothPicture productId={cloth.productId} />
      <span className="sr-only">입은 옷 보기</span>
    </button>
  );
}

function ClothPicture({ productId }: { productId: string }) {
  const { products: [product] } = useProducts([productId]);
  return (
    <span aria-hidden className="ml-1 size-9 overflow-hidden rounded-full bg-surface-muted">
      {product && <AssetImage src={product.imageUrl} alt="" className="size-full object-cover" />}
    </span>
  );
}

/** 이름표를 강아지의 머리 위로 옮기는 함수를 만든다. 1초에 수십 번 불려서 React를 거치지 않는다. */
export function createTagMover() {
  const layOut = createTagLayout();
  return (list: HTMLElement, places: FieldPlace[]) => {
    const elements = [...(list.children as Iterable<HTMLElement>)];
    const shown = elements.flatMap((element) => {
      const place = places.find(({ id }) => (id ?? ME) === element.dataset.tag);
      element.style.opacity = place ? "1" : "0"; // 3D를 아직 못 불러온 강아지
      element.style.visibility = place ? "" : "hidden"; // 안 보이는 이름표는 눌리지도 않게
      return place ? { element, place, width: element.offsetWidth, height: element.offsetHeight } : [];
    });
    const spots = layOut(shown, { width: list.clientWidth, height: list.clientHeight });
    for (const { element, place } of shown) {
      const { x, y } = spots.get(place.id)!;
      element.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
      element.style.zIndex = String(1000 - Math.round(place.far * 20)); // 가까운 강아지의 이름표가 위에
    }
  };
}
