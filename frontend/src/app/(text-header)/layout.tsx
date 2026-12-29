import { ShopHeader } from "@/components/ShopHeader";

/** 배경이 비치는 헤더를 쓰는 화면은 이 폴더에 둔다. 폴더 이름은 주소에 나오지 않는다. */
export default function TextHeaderLayout({ children }: LayoutProps<"/">) {
  return (
    <>
      <ShopHeader isText />
      {children}
    </>
  );
}
