import { redirect } from "next/navigation";
import { CONSULT_PATH } from "@/features/community/text";

/** 예전 주소. 상담은 커뮤니티 홈에서 시작한다. */
export default function NewConsultPage() {
  redirect(CONSULT_PATH);
}
