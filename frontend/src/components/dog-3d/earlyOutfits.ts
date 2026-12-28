import type { DogLook } from "@/entities/pet/dogLook";
import type { DogSize } from "./AnimatedDogViewer";
import type { DogOutfit } from "./clothItem";
import { hireWorker } from "./clothes/hire";

/** 3D 강아지가 없는 화면에서 옷을 미리 만드는 데 필요한 것 */
export type EarlyPlan = {
  /** 화면에 나올 강아지. 앞의 것을 못 받으면 다음 것을 쓴다. */
  dogs: { baseUrl: string; look: DogLook | null }[];
  size: DogSize;
  /** 앞에 있는 것부터 만든다. */
  outfits: DogOutfit[];
};

const ENOUGH = 4; // CPU 코어가 이보다 적은 기기에서는 다른 화면이 느려질 수 있다

let worker: Worker | null = null;
let turn = 0;
let dogName = ""; // 일꾼이 맡은 강아지
let planned: string[] = []; // 일꾼에게 맡긴 옷
let hasLeft = false; // 3D 강아지가 나오는 화면으로 넘어간 뒤인지
const made = new Set<string>(); // 이 탭에서 이미 만들어 둔 옷

/** 손가락으로 쓰는 기기(휴대폰, 태블릿)인지 */
export const isTouchDevice = () => window.matchMedia("(pointer: coarse)").matches;

/** 이 기기에서 미리 만들어도 되는지. 만든 옷을 브라우저에 두지 않는 개발 서버에서는 만들지 않는다. */
export function canMakeEarly(): boolean {
  const { connection } = navigator as Navigator & { connection?: { saveData?: boolean } };
  return (
    process.env.NODE_ENV === "production" &&
    navigator.hardwareConcurrency >= ENOUGH &&
    !connection?.saveData &&
    "indexedDB" in window &&
    "BroadcastChannel" in window
  );
}

function stop() {
  worker?.terminate();
  worker = null;
}

function start(): Worker {
  const next = hireWorker();
  next.onmessage = ({ data }: MessageEvent<{ finished: number; isFirst: boolean }>) => {
    if (data.finished !== turn) return; // 그사이 더 맡겼다
    if (data.isFirst) for (const name of planned) made.add(name); // 앞의 강아지를 못 받았으면 다음 화면에서 다시 해 본다
    stop();
  };
  next.onerror = stop;
  planned = [];
  return next;
}

/**
 * 3D 강아지가 뜨기 전에 화면과 따로 도는 일꾼이 옷을 만들어 브라우저에 둔다. 강아지가 뜨면 꺼내서 바로 입는다.
 * @param isLeaving 3D 강아지가 나오는 화면으로 넘어갔는지. 그러면 만들던 옷과 outfits만 마저 만들고, 새로 시작하지는 않는다.
 */
export function makeEarly({ dogs, size, outfits }: EarlyPlan, isLeaving = false) {
  const name = JSON.stringify([dogs, size]);
  if (name !== dogName) {
    stop();
    dogName = name;
  }
  const nameOf = ({ item, sizeLabel }: DogOutfit) => JSON.stringify([name, item.productId, item.color, sizeLabel]);
  const wanted = outfits.filter((outfit) => !made.has(nameOf(outfit)));
  if (isLeaving ? !worker || hasLeft : !worker && !wanted.length) return; // 넘어간 뒤에 고른 옷은 그 화면이 만든다
  hasLeft = isLeaving;
  worker ??= start();
  planned = isLeaving ? [] : [...planned, ...wanted.map(nameOf)];
  turn += 1;
  worker.postMessage({ type: "early", turn, dogs, size, outfits: wanted, isTouch: isTouchDevice(), isLeaving });
}
