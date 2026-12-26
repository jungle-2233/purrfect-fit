/** 저장하다가 로그인이 필요할 때. 새 탭에서 로그인해야 적던 내용이 남는다. */
export function LoginAgain() {
  return (
    <>
      로그인이 필요해요.{" "}
      <a href="/login" target="_blank" className="underline">새 탭에서 로그인</a>
      한 뒤 이 탭으로 돌아와서 다시 저장해 주세요. 적은 내용은 그대로 있어요.
    </>
  );
}
