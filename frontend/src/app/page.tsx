import { redirect } from "next/navigation";

/** 첫 화면은 콩이 에이전트다. 쇼핑몰 메인은 /shop에 있다. */
export default function Home() {
  redirect("/pet-agent");
}
