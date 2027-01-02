import { useRouter } from "next/navigation";
import { useMockSession } from "@/entities/session/useMockSession";

/** 로그아웃하고 다른 사람이 가게 정보를 보지 못하게 로그인 화면으로 나간다. */
export function useSellerLogout() {
  const { logout } = useMockSession();
  const router = useRouter();
  return () => {
    logout();
    router.push("/login?type=seller");
  };
}
