// 들판에 함께 있는 친구 강아지 한 마리. 보호자가 움직이는 친구는 그 자리를 따라가고, 보호자가 없는 친구는 서버가 정한 자리로 거닌다. 어느 쪽이든 모두의 화면에서 같은 자리에 있다. 놀이가 시작되면 둘 다 놀이를 따른다(player.js).
import { breathe, loadDog } from "../animated/dog.js";
import { createRunner } from "../animated/running.js";
import { createPlayer } from "./player.js";

const DASH = 0.5; // 달리는 힘. 내 강아지(play.js)와 같다
const FIRST = 1; // 처음 그리는 단계(dog.js의 LEVELS). 처음 받은 털 7만 올이 다 보인다
const LOST = 6; // 알려 준 자리가 이보다 멀면(m, 보통 강아지) 뛰어가지 않고 바로 옮긴다
const CATCH_UP = 0.9; // 달리는 중에 알려 준 자리로 맞춰 가는 빠르기
const turnTo = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

/** 머리 꼭대기가 있는 자리. 이름표와 말풍선을 여기에 단다. rise = 쓴 모자가 솟은 높이(m) */
export function topOf(motion, out, rise = 0) {
  const { now: n, rest, scale } = motion, o = motion.names.indexOf("head") * 12, { x, z } = rest.head, y = rest.head.y + 0.1 * scale + rise;
  return out.set(n[o] * x + n[o + 1] * y + n[o + 2] * z + n[o + 3], n[o + 4] * x + n[o + 5] * y + n[o + 6] * z + n[o + 7], n[o + 8] * x + n[o + 9] * y + n[o + 10] * z + n[o + 11]);
}

/**
 * @param info { id, url dog.bin이 있는 폴더, weightKg, isShy }. 옷은 party.js가 입힌다(dresser.js)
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
  const { motion } = dog, runner = createRunner(() => motion);
  Object.assign(motion, { panting: true, roams: true, dash: DASH });
  Object.assign(motion.at, from);
  motion.time = index * 3.7 + 1.3; // 숨쉬기, 눈 깜박임, 꼬리 흔들기가 똑같이 맞물리지 않게
  motion.wag = index * 0.4;
  const player = createPlayer(dog, runner.go);
  let step = null; // 접속한 친구가 마지막으로 알려 준 자리 { x, z, yaw, fast }
  let goal = null; // 보호자가 없을 때 갈 자리 { x, z, fast, act 가서 할 몸짓(없으면 null) }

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
    const { at, scale } = motion, far = Math.hypot(goal.x - at.x, goal.z - at.z);
    if (far > LOST * scale) Object.assign(at, { x: goal.x, z: goal.z });
    motion.dash = Math.min(1, DASH + Math.max(0, far / scale - 0.9) * 0.5);
    if (goal.act && far < 0.3 * scale) {
      motion.play(goal.act);
      goal.act = null;
    }
    if (!motion.acting) runner.go(goal.x, goal.z, dt, { fast: goal.fast && far > 0.4 * scale, stop: 0.06 });
  }

  /** 놀던 자리에서 다시 시작한다. 놀기 전의 자리로 돌아가지 않게 */
  function rest() {
    const { x, z, yaw } = motion.at;
    if (step) step = { x, z, yaw, fast: false };
    else goal = { x, z, fast: false, act: null };
  }

  /** motion.js가 매 장면 자세를 정하기 전에 부른다 */
  motion.extra = (P, dt) => {
    if (!motion.acting) {
      const { at } = motion;
      motion.facing = turnTo(at.yaw, Math.atan2(camera.position.x - at.x, camera.position.z - at.z)); // 몸짓을 하며 얼굴을 돌릴 때는 보는 사람 쪽으로
      motion.toward = motion.facing < 0 ? -1 : 1;
    }
    const wasPlaying = player.game !== null, isPlaying = player.step(P, dt);
    if (wasPlaying && !isPlaying) rest();
    if (!isPlaying && player.isUp) {
      if (step) follow(dt);
      else if (goal) wander(dt);
    }
    runner.settle();
  };

  scene.add(dog.group);
  return {
    info,
    dog,
    motion,
    player,
    /** 접속한 친구의 자리를 알려 준다. null이면 보호자가 나간 것이다. 다음 소식이 올 때까지 그 자리에 있는다 */
    lead(next) {
      if (next && !next.auto && motion.acting && (next.fast || Math.hypot(next.x - motion.at.x, next.z - motion.at.z) > 0.3)) motion.acting = null;
      step = next;
      if (!step) rest();
    },
    get isLed() { return step !== null; },
    /** 보호자가 없는 동안 갈 자리 { x, z, act }. 멀면 뛰어간다 */
    stroll({ x, z, act = null }) { goal = { x, z, act, fast: Math.hypot(x - motion.at.x, z - motion.at.z) > 1.3 * motion.scale }; },
    dispose() {
      dog.group.removeFromParent();
      dog.dispose();
    },
  };
}
