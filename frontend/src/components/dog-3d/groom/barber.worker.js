// 화면과 따로 도는 미용 일꾼. 자르는 동안에도 강아지가 느려지지 않는다.
import { openChair } from "./chair.js";

const { port1, port2 } = new MessageChannel(); // setTimeout은 되풀이하면 4ms씩 쉰다
let wake = null;
port1.onmessage = () => wake();
const chair = openChair((made, lists) => self.postMessage(made, lists), () => new Promise((next) => { wake = next; port2.postMessage(0); }));
self.onmessage = ({ data }) => chair(data);
