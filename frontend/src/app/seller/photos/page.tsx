import { redirect } from "next/navigation";

/** 사진은 가게 정보 화면으로 옮겼다. 전에 저장해 둔 주소도 열리게 한다. */
export default function SellerPhotosRoute() {
  redirect("/seller/place");
}
