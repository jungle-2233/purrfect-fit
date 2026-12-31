// 들판에 함께 있는 친구 강아지 한 마리. 접속한 친구는 서버가 알려 준 자리로 따라가고, 접속하지 않은 친구는 스스로 다닌다(wander.js).
import { breathe, loadDog } from "../animated/dog.js";
import { createRunner } from "../animated/running.js";
import { createWanderer } from "./wander.js";

const DASH = 0.5; // 달리는 힘. 내 강아지(play.js)와 같다
const FIRST = 1; // 처음 그리는 단계(dog.js의 LEVELS). 처음 받은 털 7만 올이 다 보인다
const LOST = 6; // 알려 준 자리가 이보다 멀면(m, 보통 강아지) 뛰어가지 않고 바로 옮긴다
const CATCH_UP = 0.9; // 달리는 중에 알려 준 자리로 맞춰 가는 빠르기
const turnTo = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

/** 머리 꼭대기가 있는 자리. 이름표와 말풍선을 여기에 단다 */
export function topOf(motion, out) {
  const { now: n, rest, scale } = motion, o = motion.names.indexOf("head") * 12, { x, z } = rest.head, y = rest.head.y + 0.1 * scale;
  return out.set(n[o] * x + n[o + 1] * y + n[o + 2] * z + n[o + 3], n[o + 4] * x + n[o + 5] * y + n[o + 6] * z + n[o + 7], n[o + 8] * x + n[o + 9] * y + n[o + 10] * z + n[o + 11]);
}

/**
 * @param info { id, url dog.bin이 있는 폴더, weightKg, isShy }
 * @param index 몇 번째 친구인지
 * @param from 처음 나타나는 자리 { x, z, yaw }
 */
export async function bringFriend({ renderer, scene, camera, signal }, info, index, from) {
  const dog = await loadDog(renderer, info.url, signal, FIRST, false, true);
  if (signal.aborted) {
    dog.dispose();
    return null;
  }
  await breathe();
  dog.setFit({ weightKg: info.weightKg });
  await breathe();
  dog.setLook(null);
  dog.setSmall(true); // 멀리서 뛰어온다. 가까워지면 party.js가 되돌린다
  dog.setDisc(99); // 그림자를 그릴 땅
  await dog.warmBody(camera, scene).catch(() => {}); // 못 하면 처음 그릴 때 준비한다
  if (signal.aborted) {
    dog.dispose();
    return null;
  }
  const { motion } = dog, runner = createRunner(() => motion), wanderer = createWanderer({ index, isShy: info.isShy });
  Object.assign(motion, { panting: true, roams: true, dash: DASH });
  Object.assign(motion.at, from);
  motion.time = index * 3.7 + 1.3; // 숨쉬기, 눈 깜박임, 꼬리 흔들기가 똑같이 맞물리지 않게
  motion.wag = index * 0.4;
  let step = null; // 접속한 친구가 마지막으로 알려 준 자리 { x, z, yaw, fast }
  let world = null; // 이번 장면의 다른 강아지들

  function follow(dt) {
    const { at, scale } = motion, far = Math.hypot(step.x - at.x, step.z - at.z);
    if (far > LOST * scale) Object.assign(at, { x: step.x, z: step.z, yaw: step.yaw });
    motion.dash = Math.min(1, Math.max(0, DASH + (far / scale - 0.35) * 0.9)); // 뒤처지면 힘껏, 앞서면 살살
    if (step.fast) {
      // 소식이 오는 사이에도 멈칫거리지 않게, 알려 준 자리보다 앞을 보고 달린다
      const ahead = 0.8 * scale;
      runner.go(step.x + Math.sin(step.yaw) * ahead, step.z + Math.cos(step.yaw) * ahead, dt, { fast: true });
      const k = 1 - Math.exp(-dt * CATCH_UP);
      at.x += (step.x - at.x) * k;
      at.z += (step.z - at.z) * k;
    } else runner.go(step.x, step.z, dt, { fast: far > 0.6 * scale, stop: 0.04, yaw: step.yaw });
  }

  function wander(dt) {
    const { at, scale } = motion, next = wanderer.think(dt, { ...world, me: at, isBusy: Boolean(motion.acting) });
    motion.dash = Math.min(1, DASH + Math.max(0, Math.hypot(next.x - at.x, next.z - at.z) / scale - 0.9) * 0.5);
    if (next.act) motion.play(next.act);
    if (!motion.acting) runner.go(next.x, next.z, dt, { fast: next.fast, stop: 0.06, yaw: next.yaw });
  }

  /** motion.js가 매 장면 자세를 정하기 전에 부른다 */
  motion.extra = (P, dt) => {
    if (!motion.acting) {
      const { at } = motion;
      motion.facing = turnTo(at.yaw, Math.atan2(camera.position.x - at.x, camera.position.z - at.z)); // 몸짓을 하며 얼굴을 돌릴 때는 보는 사람 쪽으로
      motion.toward = motion.facing < 0 ? -1 : 1;
    }
    if (step) follow(dt);
    else if (world) wander(dt);
    runner.settle();
  };

  scene.add(dog.group);
  return {
    info,
    dog,
    motion,
    /** 접속한 친구의 자리를 알려 준다. null이면 다시 스스로 다닌다 */
    lead(next) {
      if (next && motion.acting && (next.fast || Math.hypot(next.x - motion.at.x, next.z - motion.at.z) > 0.3)) motion.acting = null;
      step = next;
    },
    get isLed() { return step !== null; },
    send: wanderer.send,
    /** 이번 장면에서 볼 다른 강아지들 { leader, others, unit, eye, wide, roomAt }(wander.js의 think) */
    see(next) { world = next; },
    dispose() {
      dog.group.removeFromParent();
      dog.dispose();
    },
  };
}
