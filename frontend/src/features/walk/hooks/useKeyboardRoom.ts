import { useEffect } from "react";

const BAR = 60; // 글을 쓰는 동안 화면 아래에 붙는 채팅 칸이 차지하는 높이(px). 들판은 그 위까지만 그린다

/**
 * 휴대폰에서 글을 쓰는 동안, 키보드에 가리지 않고 보이는 자리에 들판과 채팅 칸을 맞춘다. 자리는 CSS 값(--field-top, --field-height, --chat-bottom)으로 적고, 그동안 html에 data-typing을 붙인다.
 * 다 쓰면 지우고, 키보드 때문에 밀린 화면을 되돌린다. 키보드를 닫은 뒤에도 보이는 자리를 잘못 알려 주는 아이폰(iOS 26)이 있어서 쓰는 동안에만 따른다.
 */
export function useKeyboardRoom(isTyping: boolean) {
  useEffect(() => {
    const seen = window.visualViewport;
    if (!isTyping || !seen || !window.matchMedia("(pointer: coarse)").matches) return;
    const { dataset, style } = document.documentElement;
    const scrolled = window.scrollY;
    const names = ["--field-top", "--field-height", "--chat-bottom"];
    const follow = () => {
      if (seen.scale > 1.01) return; // 두 손가락으로 키워 보는 중
      const { offsetTop, height } = seen;
      [offsetTop, height - BAR, offsetTop + height].forEach((px, i) => style.setProperty(names[i], `${px}px`));
    };
    follow();
    dataset.typing = "";
    seen.addEventListener("resize", follow);
    seen.addEventListener("scroll", follow);
    return () => {
      seen.removeEventListener("resize", follow);
      seen.removeEventListener("scroll", follow);
      delete dataset.typing;
      for (const name of names) style.removeProperty(name);
      window.scrollTo(0, scrolled);
    };
  }, [isTyping]);
}
