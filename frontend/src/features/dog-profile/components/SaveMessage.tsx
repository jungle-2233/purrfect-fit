import { LoginAgain } from "@/components/LoginAgain";
import type { useDogProfile } from "../hooks/useDogProfile";

type SaveMessageProps = Pick<ReturnType<typeof useDogProfile>, "status" | "photoError">;

export function SaveMessage({ status, photoError }: SaveMessageProps) {
  return (
    <p role="status" className="mt-2 text-center text-[13px]">
      {status !== "saving" && photoError && <span className="block">{photoError}</span>}
      {status === "saved" && "저장했어요."}
      {status === "saveFailed" && "저장하지 못했어요. 다시 눌러 주세요."}
      {status === "loggedOut" && <LoginAgain />}
      {status === "alreadyRegistered" && "이미 등록한 아이가 있어요. 새로고침하면 볼 수 있어요."}
    </p>
  );
}
