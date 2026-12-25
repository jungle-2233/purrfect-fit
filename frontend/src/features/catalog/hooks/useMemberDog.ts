import { useDogProfile } from "@/entities/pet/useDogProfile";
import { useMockSession } from "@/entities/session/useMockSession";

/** 로그인했을 때만 아이 프로필을 준다. 로그인하지 않았으면 dog는 null이다. */
export function useMemberDog() {
  const { session } = useMockSession();
  const profile = useDogProfile();
  const loggedIn = session !== null;
  return { loggedIn, profile: loggedIn ? profile : { status: "ready" as const, dog: null } };
}
