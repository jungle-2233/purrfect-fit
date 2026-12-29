// 만든 옷을 브라우저(IndexedDB)에 두었다가 꺼내 쓴다. 화면을 옮기거나 다음에 다시 들어와도 같은 옷을 또 만들지 않는다.
// 못 읽거나 못 쓰면(저장 공간이 모자라거나 비공개 창일 때) 없는 것으로 보고, 옷은 늘 하던 대로 새로 만든다.

const NAME = "dog-clothes";

/** IndexedDB의 부탁이나 묶음(transaction)이 끝나기를 기다린다 */
const settle = (request) =>
  new Promise((done, fail) => {
    request.onsuccess = request.oncomplete = () => done(request.result);
    request.onerror = request.onabort = () => fail(request.error);
  });

function open() {
  const request = indexedDB.open(NAME, 1);
  request.onupgradeneeded = () => {
    request.result.createObjectStore("clothes"); // 이름 → 옷
    request.result.createObjectStore("used"); // 이름 → 마지막으로 쓴 때
  };
  return settle(request);
}

/**
 * @param version 옷을 만드는 코드가 바뀌면 달라지는 값. 옛 코드로 만든 옷은 이름이 달라 꺼내지 않고, 오래되면 버려진다
 */
export function openShelf(version) {
  const news = new BroadcastChannel(NAME); // 다른 화면에서 만들던 옷이 다 되면 알려 준다
  const opening = open();
  let saving = Promise.resolve();
  opening.catch(() => {}); // 못 열면 아래의 take와 put이 저마다 넘어간다
  const start = async (stores, mode) => (await opening).transaction(stores, mode);

  async function save(name, made, most) {
    const work = await start(["clothes", "used"], "readwrite"),
      [clothes, used] = ["clothes", "used"].map((store) => work.objectStore(store));
    clothes.put(made, name);
    used.put(Date.now(), name);
    const [names, times] = await Promise.all([settle(used.getAllKeys()), settle(used.getAll())]),
      old = names.map((key, i) => [times[i], key]).sort(([a], [b]) => b - a).slice(most);
    for (const [, key] of old) for (const store of [clothes, used]) store.delete(key);
    await settle(work);
    news.postMessage(name);
  }

  return {
    version,
    /** 이 이름으로 둔 옷. 없으면 undefined */
    async take(name) {
      try {
        const found = await settle((await start("clothes", "readonly")).objectStore("clothes").get(name));
        if (found) (await start("used", "readwrite")).objectStore("used").put(Date.now(), name);
        return found;
      } catch {
        return undefined;
      }
    },
    /** 이 이름으로 둔 옷이 있는지. 꺼내지는 않는다 */
    async has(name) {
      try {
        return (await settle((await start("clothes", "readonly")).objectStore("clothes").count(name))) > 0;
      } catch {
        return false;
      }
    },
    /** 옷을 둔다. most벌이 넘으면 오래 안 쓴 것부터 버린다 */
    put(name, made, most) {
      saving = Promise.all([saving, save(name, made, most).catch(() => {})]);
    },
    /** 두던 옷을 다 두었을 때 */
    saved: () => saving,
    /** 다른 화면이나 다른 일꾼이 옷을 두었을 때 그 이름을 알려 준다 */
    onPut(tell) {
      news.onmessage = ({ data }) => tell(data);
    },
  };
}
