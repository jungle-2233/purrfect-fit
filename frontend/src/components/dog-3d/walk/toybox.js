// 들판에서 강아지끼리 노는 데 쓰는 공과 터그 줄. 놀이가 시작되면 나타나고, 다 놀면 작아지며 사라진다.
// 모양과 물리는 toys.js, 언제 던지고 무는지는 scenes.js가 정한다.
import * as THREE from "three";
import { makeBall, makeHearts, makeRope, ROPE_BITES } from "../animated/toys.js";
import { topOf } from "./friend.js";
import { ballAt, carrierOf, TUG } from "./scenes.js";

const STAY = 2.5; // 다 논 뒤 장난감이 놓여 있는 시간(초)
const SHRINK = 0.35; // 나타나고 사라지는 데 걸리는 시간(초)
const BALL = 0.029; // 공의 반지름(m, 보통 강아지)
const CLOSE = 0.2; // 공이 입에서 이만큼 안에 있어야 문다(m, 보통 강아지)
const SNAP = 0.2; // 줄이 입으로 끌려오는 시간(초)
const AWAY = { x: 1e4, z: 1e4 }; // 안 나와 있는 장난감의 자리

/** @param games createGames가 준 것 */
export function createToybox({ scene, camera, games }) {
  const ball = makeBall(), rope = makeRope(), hearts = makeHearts(), lip = new THREE.Vector3(), roll = new THREE.Quaternion(), axis = new THREE.Vector3();
  const group = new THREE.Group();
  group.add(ball.mesh, ball.shade, rope.group);
  scene.add(group, hearts.group);
  for (const part of [ball.mesh, ball.shade, rope.group]) part.visible = false;
  let thrown = null, gone = 0; // 공을 쓰는 놀이와, 그때까지 공이 나아간 거리
  let pulled = null; // 줄을 쓰는 놀이
  const left = { ball: 0, rope: 0 }; // 장난감이 사라질 때까지 남은 시간
  const shown = { ball: 0, rope: 0 }; // 나타난 정도(0~1)
  const bites = [null, null]; // 줄을 문 두 강아지 { mate, snap }
  let heartNo = 0;

  function mouthOf({ dog, motion, player }, ahead, down) {
    const { scale } = motion, p = lip.copy(dog.mouth);
    p.z += ahead * scale;
    p.y -= down * scale;
    return player.point("jaw", p, new THREE.Vector3());
  }
  /** 머리 위로 하트를 띄운다 */
  function love({ motion }, count) {
    for (let i = 0; i < count; i++) {
      const at = topOf(motion, new THREE.Vector3()), n = heartNo++, u = motion.scale;
      axis.set(1, 0, 0).applyQuaternion(camera.quaternion);
      hearts.pop(at.addScaledVector(axis, (((n * 0.618) % 1) - 0.5) * 0.22 * u).setY(at.y - 0.04 * u + 0.05 * i * u), (0.013 + 0.006 * ((n * 0.71) % 1)) * u, n);
    }
  }
  function fade(name, isUsed, dt) {
    left[name] = isUsed ? STAY : Math.max(0, left[name] - dt);
    shown[name] = Math.min(1, Math.max(0, shown[name] + (left[name] > SHRINK ? dt : -dt) / SHRINK));
    return shown[name] > 0;
  }

  function tickBall(dt) {
    const game = games.find("ball"), play = game?.play;
    if (play && thrown?.play.id !== play.id) {
      thrown = game;
      gone = 0;
      ball.size(BALL * play.unit);
      ball.held = ball.resting = false;
      shown.ball = 0;
    }
    const isSeen = fade("ball", Boolean(game), dt);
    ball.mesh.visible = ball.shade.visible = isSeen;
    if (!isSeen) return;
    const { play: { heldAt }, mates } = thrown, carrier = mates[carrierOf(thrown.play)], u = thrown.play.unit;
    if (play && heldAt === undefined) {
      const next = ballAt(play, Math.max(0, game.t), ball.r), far = next.gone - gone;
      gone = next.gone;
      ball.at.set(next.x, next.y, next.z);
      ball.mesh.quaternion.premultiply(roll.setFromAxisAngle(axis.set(Math.cos(play.yaw), 0, -Math.sin(play.yaw)), far / ball.r / 2));
      if (carrier?.motion.wantBow && carrier.motion.bow > 0.85 && mouthOf(carrier, 0, 0).distanceTo(ball.at) < CLOSE * u) {
        play.heldAt = game.t;
        ball.held = true;
        thrown.holder = carrier;
      }
    } else if (ball.held) {
      const holder = thrown.holder, isGiving = holder.motion.wantBow && holder.motion.bow > 0.95 && thrown.t > heldAt + 1;
      if (isGiving || holder.player.game?.play !== thrown.play) {
        // 내려놓는다. 놀다가 빠졌으면 그 자리에 떨어뜨린다
        ball.held = ball.resting = false;
        ball.v.set(0, 0, 0);
        if (isGiving) love(holder, 4);
      } else ball.at.copy(mouthOf(holder, 0.017, 0.004));
    } else ball.fly(dt, u);
    if (play) play.ball = ball.at;
    ball.mesh.scale.setScalar(ball.r * Math.max(0.01, shown.ball));
    ball.draw();
    ball.shade.material.opacity *= shown.ball;
  }

  function tickRope(dt) {
    const game = games.find("tug"), play = game?.play;
    if (play && pulled?.play.id !== play.id) {
      pulled = game;
      bites[0] = bites[1] = null;
      rope.pins.clear();
      rope.size(play.unit);
      rope.lay(play.x, play.z, Math.PI / 2 - play.yaw);
      rope.drop(0.25 * play.unit);
      shown.rope = 0;
    }
    const isSeen = fade("rope", Boolean(game), dt);
    rope.group.visible = isSeen;
    if (!isSeen) return;
    const { t, mates } = pulled, u = pulled.play.unit;
    rope.solid = [];
    [0, 1].forEach((i) => {
      const mate = mates[i], isWinner = (pulled.play.hand > 0) === (i === 0), node = ROPE_BITES[i];
      if (!bites[i] && play && mate?.motion.wantBow && mate.motion.bow > 0.85 && t > TUG.bite && t < TUG.letGo - 1) {
        bites[i] = { mate, snap: 0 };
        play.bitten = bites.map(Boolean);
      }
      const bite = bites[i];
      if (!bite?.mate) return;
      const isOver = bite.mate.player.game?.play !== pulled.play || (isWinner ? t > TUG.putDown && bite.mate.motion.bow > 0.9 : t > TUG.letGo);
      if (isOver) {
        rope.pins.delete(node);
        bites[i] = { mate: null }; // 이번 놀이에서는 다시 물지 않는다
        if (isWinner && t > TUG.putDown) love(mate, 3);
        return;
      }
      bite.snap = Math.min(1, bite.snap + dt / SNAP);
      const to = mouthOf(bite.mate, -0.01, -0.002);
      rope.pins.set(node, bite.snap < 1 ? rope.p[node].clone().lerp(to, bite.snap * bite.snap) : to);
      rope.solid.push([mouthOf(bite.mate, -0.034, -0.004), 0.021 * u]);
    });
    rope.move(dt, u);
    rope.draw();
    const k = Math.max(0.01, shown.rope), { x, z } = rope.p[9]; // 줄의 가운데를 향해 작아진다
    rope.group.scale.setScalar(k);
    rope.group.position.set(x * (1 - k), 0, z * (1 - k));
  }

  return {
    group,
    /** 강아지들의 자세가 정해진 뒤에 */
    update(dt) {
      if (dt <= 0) return;
      tickBall(dt);
      tickRope(dt);
      hearts.move(dt, camera);
    },
    /** 풀을 눕힐 자리 넷(field.js) */
    get spots() { return [ball.mesh.visible ? ball.at : AWAY, ...[2, 9, 17].map((i) => (rope.group.visible ? rope.p[i] : AWAY))]; },
    dispose() {
      group.removeFromParent();
      hearts.group.removeFromParent();
      ball.dispose();
      rope.dispose();
      hearts.dispose();
    },
  };
}
