"use client";

import { useState } from "react";

type Props = {
  id: string;
  itemLabel: string;
  placeholder: string;
  items: string[];
  onChange: (items: string[]) => void;
  dark?: boolean;
  stacked?: boolean;
};

export function ChipList({ id, itemLabel, placeholder, items, onChange, dark, stacked }: Props) {
  const [isAdding, setIsAdding] = useState(false);
  const [text, setText] = useState("");

  function add() {
    const item = text.trim();
    if (item && !items.includes(item)) onChange([...items, item]);
    setText("");
    setIsAdding(false);
  }

  return (
    <ul className={`flex gap-2 ${stacked ? "flex-col items-start" : "flex-wrap"}`}>
      {items.map((item) => (
        <li
          key={item}
          className={`flex min-h-[30px] max-w-full items-center rounded-2xl pl-3.5 text-[13px] font-bold ${
            dark ? "bg-(--brand) text-white" : "bg-(--chip) text-(--brand)"
          }`}
        >
          <span className="min-w-0 py-1 break-words">{item}</span>
          <button
            type="button"
            aria-label={`${item} 지우기`}
            onClick={() => onChange(items.filter((other) => other !== item))}
            className="h-[30px] shrink-0 cursor-pointer rounded-full pr-3 pl-2"
          >
            ×
          </button>
        </li>
      ))}
      <li>
        {isAdding ? (
          <input
            id={id}
            autoFocus
            aria-label={`${itemLabel} 추가`}
            placeholder={placeholder}
            value={text}
            maxLength={100}
            onChange={(event) => setText(event.target.value)}
            onBlur={add} // 입력하다 바로 저장을 눌러도 빠지지 않게 한다.
            onKeyDown={(event) => {
              // 한글을 조합하는 중의 Enter는 무시한다.
              if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
              event.preventDefault();
              add();
            }}
            className="h-[30px] w-56 max-w-full rounded-full border border-(--brand) bg-white px-3.5 text-[13px] placeholder:text-(--sub)"
          />
        ) : (
          <button
            id={id}
            type="button"
            aria-label={`${itemLabel} 추가`}
            onClick={() => setIsAdding(true)}
            className="h-[30px] cursor-pointer rounded-full border border-(--line) bg-white px-3.5 text-[13px] font-bold text-(--sub)"
          >
            + 추가
          </button>
        )}
      </li>
    </ul>
  );
}
