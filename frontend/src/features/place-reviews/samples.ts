import type { Entry, Kind } from "./types";
export type { Entry, Kind } from "./types";

export const places = {
  grooming: {
    label: "미용", name: "포근살롱 성수점", service: "목욕 + 전체 미용", tags: ["소형견 전문", "1:1 미용"],
    visit: "2026.12.28  14:00 – 16:00", price: "55,000원", hint: "원하는 스타일로 잘라 주셨나요? 미용을 마친 아이의 모습도 들려주세요.",
  },
  hotel: {
    label: "호텔", name: "오후의 펫스테이", service: "스탠다드룸 · 2박", tags: ["개별 객실", "24시간 상주"],
    visit: "2026.12.23 – 12.25", price: "90,000원", hint: "객실은 깨끗했나요? 머무는 동안 아이가 어떻게 지냈는지 들려주세요.",
  },
};

export const samples: Entry[] = [
  { kind: "grooming", name: "모찌", date: "2026.12.26", service: "목욕 + 전체 미용", rating: 5,
    body: "귀는 길게 남기고 얼굴만 동그랗게 부탁드렸는데 사진으로 보여드린 모습 그대로예요. 발 만지는 걸 싫어하는 모찌가 편하게 기다려 줬대요." },
  { kind: "hotel", name: "두부", date: "2026.12.24", service: "스탠다드룸 · 1박", rating: 5,
    body: "처음 집을 떠나 자는 날이라 걱정했어요. 저녁에 보내주신 사진 속 두부가 이불에 배를 보이고 누워 있어서 마음이 놓였어요." },
  { kind: "grooming", name: "보리", date: "2026.12.21", service: "부분 미용", rating: 4,
    body: "눈가와 발바닥만 깔끔하게 정리했어요. 주차할 곳이 좁아서 다음에는 걸어가려고요." },
  { kind: "hotel", name: "밤이", date: "2026.12.20", service: "테라스룸 · 3박", rating: 5,
    body: "낯을 가리는 편인데 다른 친구들과 시간을 나눠 산책해 주셨어요. 밥 먹은 양도 매일 알려주셨습니다." },
  { kind: "grooming", name: "콩이", date: "2026.12.12", service: "목욕 + 위생 미용", rating: 5, mine: true,
    body: "피부가 예민한 콩이에게 맞는 샴푸를 먼저 물어봐 주셨어요. 집에서 빗질하는 방법도 배웠습니다." },
  { kind: "hotel", name: "콩이", date: "2026.12.05", service: "스탠다드룸 · 1박", rating: 4, mine: true,
    body: "평소 쓰던 담요를 깔아 주셔서 바로 적응했어요. 퇴실할 때 산책 기록까지 챙겨 주셔서 좋았어요." },
  { kind: "grooming", name: "호두", date: "2026.11.30", service: "가위컷", rating: 5,
    body: "엉킨 부분을 먼저 보여 주시고 최대한 길이를 살려 주셨어요. 산책할 때마다 어디서 미용했냐고 물어보세요." },
  { kind: "hotel", name: "구름", date: "2026.11.28", service: "테라스룸 · 2박", rating: 5,
    body: "밤에도 사람이 계시고 객실이 조용해요. 챙겨 간 약도 정해진 시간에 먹여 주셨어요." },
];

export const url = (kind: Kind, view = "detail") => "/preview/place-reviews?place=" + kind + "&view=" + view;
export const storageKey = (kind: Kind) => "place-review-preview-v1-" + kind;
export function readReview(kind: Kind): Entry | undefined {
  return parseReview(kind, localStorage.getItem(storageKey(kind)));
}

function parseReview(kind: Kind, raw: string | null): Entry | undefined {
  if (raw === null) return;
  const item = JSON.parse(raw);
  if (item?.kind === kind && typeof item.body === "string" && item.body.trim()
      && typeof item.date === "string" && /^\d{4}\.\d{2}\.\d{2}$/.test(item.date)
      && Number.isInteger(item.rating) && item.rating >= 1 && item.rating <= 5) {
    return { kind, service: places[kind].service, name: "콩이", mine: true, date: item.date, body: item.body, rating: item.rating };
  }
  throw new Error("잘못된 미리보기 후기");
}
export function average(rows: Entry[]) {
  return rows.length ? (rows.reduce((sum, row) => sum + row.rating, 0) / rows.length).toFixed(1) : null;
}

// 저장소 접근 실패와 손상된 값은 구분한다. 다른 탭에서 복구한 값도 보존한다.
export function clearInvalidReviews(kinds: Kind[]) {
  for (const kind of kinds) {
    const key = storageKey(kind);
    const raw = localStorage.getItem(key);
    try {
      parseReview(kind, raw);
    } catch {
      localStorage.removeItem(key);
    }
  }
}

export function loadPreview() {
  const saved: Entry[] = [];
  const failed: Kind[] = [];
  for (const kind of ["grooming", "hotel"] as const) {
    try {
      const entry = readReview(kind);
      if (entry) saved.push(entry);
    } catch {
      failed.push(kind);
    }
  }
  return { saved, failed };
}

export function previewRows(saved: Entry[], kind: Kind, screen: string, filter: string, sort: string) {
  const rows = (screen === "empty" ? [] : [...saved, ...samples])
    .filter(row => screen === "mine"
      ? row.mine && (filter === "all" || filter === row.kind)
      : row.kind === kind)
    .sort((a, b) => {
      const diff = sort === "high" ? b.rating - a.rating : sort === "low" ? a.rating - b.rating : 0;
      return diff || b.date.localeCompare(a.date);
    })
    .map(row => ({
      ...row,
      key: saved.includes(row) ? "saved-" + row.kind : "example-" + samples.indexOf(row),
      placeName: places[row.kind].name,
      href: url(row.kind),
    }));
  const counts = [5, 4, 3, 2, 1].map(stars => rows.filter(r => r.rating === stars).length);
  return { rows, score: average(rows), counts };
}
