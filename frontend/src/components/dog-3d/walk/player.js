// 놀이(scenes.js)에서 강아지 한 마리가 맡은 일을 한다: 갈 곳으로 가고, 상대를 보고, 자세(romp.js)를 만든다. 내 강아지와 친구 강아지가 함께 쓴다.
import * as THREE from "three";
import { RUN_DUTY, runReach, runTime } from "../animated/running.js";
import { createRomp } from "./romp.js";
import { partOf } from "./scenes.js";

const DASH = 0.5; // 달리는 힘. 내 강아지(play.js)와 같다
const HIP = 0.217; // 보통 강아지의 엉덩관절 높이(m). motion.js와 같다
const CATCH_UP = 2.2; // 달리는 중에 있어야 할 자리로 맞춰 가는 빠르기
const TOUCH = [0.25, 0.115]; // 가운데에서 가슴까지, 가운데에서 옆구리까지(m). 둘을 더한 만큼 다가가면 몸이 닿는다
const FAR = 0.7; // 있어야 할 자리에서 이보다 멀면(m) 그리로 곧장 달려간다

/** 놀이의 자리를 정하는 데 쓰는 몸의 크기(scenes.js의 dogs) */
export function bodyOf({ motion, mouth }) {
  const legs = motion.rest.thighL.y / motion.scale / HIP;
  return { front: mouth.z, back: -motion.rest.tail0.z, reach: motion.reachZ, scale: motion.scale, quick: ((2 * runReach(DASH)) / (RUN_DUTY * runTime(legs, DASH))) * legs * motion.scale };
}

/**
 * @param dog loadDog가 준 강아지
 * @param go 강아지를 바닥 위의 한 점으로 데려가는 함수(running.js)
 */
export function createPlayer(dog, go) {
  const { motion } = dog, romp = createRomp(dog), at = new THREE.Vector3();
  let game = null; // 하고 있는 놀이 { play(scenes.js), i, mates(함께 노는 강아지들. 나간 자리는 null), t }
  let told = null; // 이번 놀이에서 이미 시작한 몸짓
  motion.eases = true;

  function halt() {
    if (motion.action === "walk") motion.action = null;
    motion.wantRun = false;
  }
  /** 바라볼 자리: 상대의 코, 배, 꼬리 밑 */
  function seen({ dog: k, part, ball }) {
    if (ball) return game.play.ball ?? null;
    const mate = game.mates[k];
    if (!mate) return null;
    const { rest } = mate.motion;
    if (part === "nose") return mate.player.point("jaw", mate.dog.mouth, at);
    if (part === "belly") return mate.player.point("chest", rest.chest, at);
    mate.player.point("tail0", rest.tail0, at);
    at.y -= 0.06 * mate.motion.scale;
    return at;
  }
  function move(part, dt) {
    const me = motion.at, u = motion.scale;
    motion.dash = DASH;
    if (!romp.isUp) return halt();
    if (part.beside) {
      // 누운 상대의 옆구리로 다가가 마주 본다
      const mate = game.mates[part.beside.dog]?.motion;
      if (!mate) return halt();
      const { x, z, yaw } = mate.at, far = part.beside.side * (TOUCH[0] * u + TOUCH[1] * mate.scale), ahead = part.beside.ahead * mate.scale;
      part = { ...part, x: x + Math.cos(yaw) * far + Math.sin(yaw) * ahead, z: z - Math.sin(yaw) * far + Math.cos(yaw) * ahead, yaw: yaw - part.beside.side * Math.PI / 2 };
    }
    const other = part.facing === undefined ? null : game.mates[part.facing]?.motion.at;
    const yaw = other ? Math.atan2(other.x - me.x, other.z - me.z) : part.yaw;
    if (part.isBracing) {
      // 발을 떼지 않고 끌려가거나 끌고 간다
      halt();
      const k = Math.min(1, dt * 8);
      me.x += (part.x - me.x) * k;
      me.z += (part.z - me.z) * k;
      me.yaw += Math.atan2(Math.sin(part.yaw - me.yaw), Math.cos(part.yaw - me.yaw)) * k;
      return;
    }
    if (part.x === undefined) {
      if (yaw != null) go(me.x, me.z, dt, { stop: 1, yaw });
      else halt();
      return;
    }
    const far = Math.hypot(part.x - me.x, part.z - me.z);
    if (part.next && far < FAR * u) {
      // 달리는 동안에는 늘 조금 앞을 보고 가서 멈칫거리지 않는다
      const dx = part.next.x - part.x, dz = part.next.z - part.z, d = Math.hypot(dx, dz) || 1, ahead = Math.max(0.8 * u, d);
      motion.dash = Math.min(1, DASH + far / u);
      go(part.x + (dx / d) * ahead, part.z + (dz / d) * ahead, dt, { fast: true });
      const k = 1 - Math.exp(-dt * CATCH_UP);
      me.x += (part.x - me.x) * k;
      me.z += (part.z - me.z) * k;
      return;
    }
    motion.dash = Math.min(1, DASH + Math.max(0, far / u - 0.8) * 0.3); // 멀리서 올수록 힘껏 달려온다
    go(part.x, part.z, dt, { fast: part.fast && far > 0.25 * u, stop: part.isMoving ? 0.01 : part.isLoose ? 0.16 : 0.03, yaw });
  }

  return {
    point: romp.onBone,
    /** 놀이를 시작한다. null이면 그만두고 하던 자세를 푼다 */
    join(next) { game = next; told = null; },
    get game() { return game; },
    /** 놀던 자세를 다 풀고 일어나 발을 뗄 수 있는지 */
    get isUp() { return romp.isUp; },
    /** 땅에서 차지하는 자리의 배율. 일어서면 좁아져서 서로 앞발이 닿는다 */
    get room() { return 1 - 0.5 * romp.rear; },
    /** 매 장면 자세를 만들 때. 놀고 있으면 true */
    step(P, dt) {
      if (game) game.t += dt;
      const part = game && partOf(game.play, game.i, game.t);
      if (!part) {
        game = null;
        motion.wantBow = motion.holding = false;
        romp.pose(P, dt, null);
        return false;
      }
      if (part.act && told !== part.act && romp.isUp) {
        told = part.act;
        motion.play(part.act);
      }
      if (!motion.acting) move(part, dt);
      motion.holding = Boolean(part.isHolding);
      motion.wantBow = Boolean(part.isGrabbing) && (part.isGiving || part.x === undefined || Math.hypot(part.x - motion.at.x, part.z - motion.at.z) < 0.12 * motion.scale); // 다 가서 숙인다
      romp.pose(P, dt, part.want, part.look && !motion.wantBow ? seen(part.look) : null, game.play.id);
      return true;
    },
  };
}
