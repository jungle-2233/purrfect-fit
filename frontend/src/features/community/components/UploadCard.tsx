import Link from "next/link";
import { WRITE_PATH } from "../text";
import { mainButton, tagStyle } from "./styles";

/** 사진을 남겨 보라고 권하는 칸. 배송이 끝났는데 아직 사진을 안 올린 상품이 있으면 그 상품을 말한다. */
export function UploadCard({ dogName, productName }: { dogName: string; productName?: string }) {
  return (
    <div className="flex aspect-[215/280] w-[calc(50%-6px)] max-w-[215px] flex-none flex-col items-center justify-center gap-2.5 rounded-3xl border-2 border-dashed border-[#cdb8aa] bg-[#fffbf8] px-3 text-center xl:mt-[120px] xl:w-[215px] xl:rotate-3">
      {productName && <span className={tagStyle}>배송 완료</span>}
      <p className="text-[15px] leading-[1.4] font-bold break-keep sm:text-[17px]">
        {productName ? <><span className="line-clamp-2">{productName}</span>사진으로 남길까요?</> : <>{dogName}의 오늘을<br />사진으로 남길까요?</>}
      </p>
      <Link href={WRITE_PATH} scroll={false} className={mainButton}>사진 올리기</Link>
    </div>
  );
}
