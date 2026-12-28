// 화면과 따로 도는 일꾼. 옷 만드는 방(workroom.js)을 연다.
import { openShelf } from "./shelf.js";
import { createWorkroom } from "./workroom.js";

const BUSY = 40; // 이만큼(ms) 일하고 새 부탁이 왔는지 본다

// 배포한 사이트에서는 일꾼의 주소에 코드에서 뽑은 이름이 들어 있어, 옷을 만드는 코드가 바뀌면 주소도 바뀐다.
// 개발 서버는 코드를 고쳐도 주소가 그대로라 옛 옷이 나올 수 있어서 옷을 두지 않는다.
const shelf = process.env.NODE_ENV === "production" ? openShelf(self.location.href) : null;

const receive = createWorkroom((made) => self.postMessage(made), BUSY, shelf);
self.onmessage = ({ data }) => receive(data);
