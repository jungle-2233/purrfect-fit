import { redirect } from "next/navigation";

// "자유" 화면이 생기기 전까지 질문을 첫 화면으로 쓴다.
export default function CommunityPage() {
  redirect("/community/questions");
}
