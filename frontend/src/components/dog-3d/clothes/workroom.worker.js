// 화면과 따로 도는 일꾼. 옷 만드는 방(workroom.js)을 연다.
import { createWorkroom } from "./workroom.js";

const BUSY = 40; // 이만큼(ms) 일하고 새 부탁이 왔는지 본다

const receive = createWorkroom((made) => self.postMessage(made), BUSY);
self.onmessage = ({ data }) => receive(data);
