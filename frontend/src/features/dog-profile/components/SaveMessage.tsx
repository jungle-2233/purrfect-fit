import { LoginAgain } from "@/components/LoginAgain";
import type { useDogProfile } from "../hooks/useDogProfile";

export function SaveMessage({ status }: { status: ReturnType<typeof useDogProfile>["status"] }) {
  return (
    <p role="status" className="mt-2 text-center text-[13px]">
      {status === "saved" && "저장했어요."}
      {status === "saveFailed" && "저장하지 못했어요. 다시 눌러 주세요."}
      {status === "storageFull" && "저장 공간이 모자라요. 사진을 줄이거나 빼고 다시 저장해 주세요."}
      {status === "loggedOut" && <LoginAgain />}
      {status === "alreadyRegistered" && "이미 등록한 아이가 있어요. 새로고침하면 볼 수 있어요."}
    </p>
  );
}
