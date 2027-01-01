// 산책 모임의 들판: 내 강아지와 친구 강아지들을 한 화면에 그린다. 카메라와 조종은 view.js, 친구가 처음 서는 자리는 wander.js, 털 수는 strands.js가 정한다.
import * as THREE from "three";
import { LEVELS } from "../animated/dog.js";
import { keepSmooth } from "../animated/quality.js";
import { createDresser } from "./dresser.js";
import { bringFriend, topOf } from "./friend.js";
import { createGames } from "./games.js";
import { createPlayer } from "./player.js";
import { createToybox } from "./toybox.js";
import { createLimit, strandsFor, widthFor } from "./strands.js";
import { createView, LENS } from "./view.js";
import { pickSpot, pushApart } from "./wander.js";
import { createWeather } from "./weather.js";

const COME_WITHIN = 6; // 놀러 오는 친구가 화면 밖에서 이보다 멀리 있으면(m, 보통 강아지) 이만큼 떨어진 데서부터 뛰어온다
const SEEN = 0.86; // 화면 끝(1)보다 이만큼 안쪽이면 잘 보이는 자리로 친다
const NEAR = 0.6; // 카메라에서 내 강아지까지의 이만큼보다 앞에 서면 내 강아지를 가린다
const COME_FROM = 3.4; // 처음 뛰어 들어올 때 떨어진 거리(m, 보통 강아지)
const BODY = 0.7; // 화면 밖인지 볼 때 더하는 몸의 길이
const LOOK_EVERY = 0.5; // 들판을 가리는 칸이 어디 있는지 다시 보는 간격(초)
const ASIDE = { x: 0.06, y: 0.05 }; // 가리는 칸에서 이만큼(화면의 비율)은 떨어져 서야 몸이 보인다
const SMALL = { from: 240, to: 280 }; // 이보다(px) 작게 보이면 티가 안 나는 만큼 셈을 줄이고(dog.js의 setSmall), 더 커지면 되돌린다
const MORE = [140000, 210000, 300000, LEVELS.at(-1).strands]; // 털을 더 심을 때는 이만큼씩. 화면에서 티가 나는 만큼만 심어 메모리와 화면이 멈추는 시간을 줄인다
// 여러 마리를 그릴 때 이 기기가 올라갈 수 있는 단계. 한 마리만 그리는 화면과 따로 잰다
const device = { highest: LEVELS.length - 1 };

/**
 * @param parts { renderer, scene, camera, element, dog, play, land, redraw, signal, options }
 * @param options { spot 처음 서는 자리 { x, z }, onFrame(places) 그릴 때마다 머리 위 자리를 알려 주는 함수, covers() 들판을 가리는 칸들 [{ left, right, top, bottom }](화면의 비율, 0~1) }
 */
export function createParty({ renderer, scene, camera, element, dog, play, land, redraw, signal, options }) {
  const leaving = new AbortController(), stopped = AbortSignal.any([signal, leaving.signal]);
  const view = createView({ element, camera, onTap: play.runTo });
  const { motion } = dog, me = { dog, motion, limit: createLimit(dog), player: createPlayer(dog, play.go) }, point = new THREE.Vector3();
  const spot = options.spot ?? { x: 0, z: 0 };
  const weather = createWeather({ renderer, scene, camera, land, redraw });
  let friends = []; // 나와 있는 친구들
  let wanted = []; // 있어야 하는 친구들
  let bringing = null; // 데려오는 중인 일
  const dresser = createDresser({ outfitOf: (id) => wanted.find((one) => one.id === id)?.outfit ?? null, camera, scene, redraw, signal: stopped });
  const steps = new Map(); // 접속한 친구가 알려 준 마지막 자리. 3D를 불러오는 동안 온 것도 기억한다
  const strolls = new Map(); // 보호자가 없는 친구가 있는 자리. 서버가 정해서 모두의 화면에서 같다
  let height = 1; // 그림의 높이(px)
  let covers = [], looked = 0; // 들판을 가리는 칸들과, 마지막으로 본 뒤 지난 시간
  let tending = false; // 털을 더 심는 중인지

  const games = createGames({ me, findFriend: (id) => friends.find(({ info }) => info.id === id) });
  const toybox = createToybox({ scene, camera, games });
  /** 놀이와 조종을 잇는다. 사용자가 움직이면 놀이를 그만두고 일어난 다음 달린다 */
  function pastime(P, dt, isSteered) {
    if (isSteered) games.quit(null);
    return me.player.step(P, dt) || !me.player.isUp;
  }

  dog.skipBack(true);
  play.roam(true, land.mark, null, { heading: view.heading, spot, pastime });
  view.jump(spot.x - motion.scale, spot.z);

  const all = () => [me, ...friends];
  const othersOf = (one) => all().filter((other) => other !== one).map(({ motion: { at } }) => at);
  /** 강아지 하나가 화면에서 차지하는 길이(px) */
  function sizeOf({ dog: one, motion: { at } }) {
    const far = Math.max(0.3, -point.set(at.x, 0.2, at.z).applyMatrix4(camera.matrixWorldInverse).z);
    return (one.length * camera.projectionMatrix.elements[5] * height) / 2 / far;
  }
  /** 지금 단계와 화면에서의 크기에 알맞은 털 수 */
  const needsOf = (one, px = sizeOf(one)) => strandsFor(px, dog.level, one === me, one.dog.isSmall);
  /** 털이 모자란 만큼 올을 굵게 그리는 배율 */
  const wideOf = (one, px = sizeOf(one)) => widthFor(px, needsOf(one, px));
  /** 화면에서의 크기에 맞춰 털 수와 셈을 정한다 */
  function tune(one) {
    const px = sizeOf(one);
    if (px < SMALL.from) one.dog.setSmall(true);
    else if (px > SMALL.to) one.dog.setSmall(false);
    one.limit(needsOf(one, px));
  }
  /** 땅 위의 자리가 화면에서 others와 얼마나 떨어져 보이는지(화면 높이의 반 = 1). 화면 밖이거나, 칸에 가리거나, 카메라에 너무 가까우면 0보다 작다 */
  function roomAt({ x, z }, others) {
    const on = (at) => point.set(at.x, 0.15 * motion.scale, at.z).project(camera), { aspect } = camera;
    if (camera.position.distanceTo(point.set(x, 0, z)) < camera.position.distanceTo(point.clone().set(motion.at.x, 0, motion.at.z)) * NEAR) return -1;
    const seen = on({ x, z }).clone();
    if (seen.z > 1 || Math.abs(seen.x) > SEEN || Math.abs(seen.y) > SEEN) return -1;
    const left = seen.x / 2 + 0.5, top = 0.5 - seen.y / 2;
    if (covers.some((box) => left > box.left - ASIDE.x && left < box.right + ASIDE.x && top > box.top && top < box.bottom + ASIDE.y)) return -1;
    return others.reduce((room, other) => { on(other); return Math.min(room, Math.hypot((point.x - seen.x) * aspect, (point.y - seen.y) * 0.7)); }, 9);
  }
  /** 몸의 일부라도 화면에 들어오는지. 아니면 털을 그리지 않는다 */
  function isShown({ dog: one, motion: { at } }) {
    const far = -point.set(at.x, 0.2, at.z).applyMatrix4(camera.matrixWorldInverse).z, reach = one.length * BODY, { elements } = camera.projectionMatrix;
    return far > -reach && Math.abs(point.x) * elements[0] < far + reach * elements[0] * 1.5 && Math.abs(point.y) * elements[5] < far + reach * elements[5] * 1.5;
  }

  // 여러 마리의 털을 한 마리처럼 늘리고 줄인다(quality.js)
  const herd = {
    get level() { return dog.level; },
    loaded: LEVELS.at(-1).strands, // 털은 단계를 올린 뒤에 tend가 심는다
    setLevel(level, slowly) { for (const one of all()) one.dog.setLevel(Math.min(level, one === me ? level : LEVELS.findLastIndex(({ light }) => light)), slowly); },
  };
  const pace = keepSmooth(() => herd, { redraw, warm: (level) => dog.warm(level, camera, scene), signal: stopped, isCrowded: () => bringing !== null || dresser.isBusy, device });
  const quality = { reset: pace.reset, measure(ms, now) { if (!tending) pace.measure(ms, now); } }; // 털이 늘어난 다음에 잰다

  /** 지금 단계와 화면에서의 크기에 견줘 털이 모자란 강아지가 있으면 한 마리만 더 심는다 */
  async function tend() {
    if (tending || bringing) return;
    const one = all().find((some) => !some.isBare && needsOf(some) > some.dog.loaded);
    if (!one) return;
    tending = true;
    try {
      await one.dog.loadAll(stopped, MORE.find((strands) => strands >= needsOf(one)));
      one.limit = createLimit(one.dog);
    } catch {
      one.isBare = true; // 처음 받은 털로만 그린다
    }
    tending = false;
    quality.reset();
  }

  /** 왼쪽, 오른쪽에서 번갈아 뛰어 들어온다 */
  function doorOf(index) {
    const side = index % 2 ? 1 : -1, u = motion.scale, a = view.yaw + Math.PI + side * (1.05 + 0.25 * index);
    return { x: motion.at.x + Math.sin(a) * COME_FROM * u, z: motion.at.z + Math.cos(a) * COME_FROM * u, yaw: a + Math.PI };
  }
  const isWanted = ({ info }) => wanted.some(({ id, url }) => id === info.id && url === info.url);

  /** 있어야 하는 친구와 나와 있는 친구를 맞춘다. 화면이 멈추지 않게 한 마리씩 데려온다 */
  async function gather() {
    for (;;) {
      for (const gone of friends.filter((one) => !isWanted(one))) {
        games.quit(gone.info.id);
        gone.dispose();
      }
      // 데려오는 사이에 빠진 친구도 보낸다
      friends = friends.filter(isWanted);
      const next = wanted.find(({ id }) => !friends.some(({ info }) => info.id === id));
      if (!next || stopped.aborted) return;
      const index = wanted.indexOf(next);
      let friend = null;
      try {
        friend = await bringFriend({ renderer, scene, camera, signal: stopped }, next, index, doorOf(index));
      } catch (error) {
        if (stopped.aborted) return;
        console.error("친구 강아지를 불러오지 못했어요.", error);
        wanted = wanted.filter((one) => one !== next); // 이름표만 남는다
        continue;
      }
      if (!friend) return;
      friend.dog.group.visible = false; // 옷을 입는 동안
      await dresser.greet(friend);
      if (stopped.aborted) return friend.dispose();
      if (!isWanted(friend)) {
        friend.dispose();
        continue;
      }
      friend.limit = createLimit(friend.dog);
      friend.dog.skipBack(true);
      friend.dog.setLevel(Math.min(dog.level, LEVELS.findLastIndex(({ light }) => light)));
      friends.push(friend);
      dresser.check(() => friends); // 옷을 입는 사이에 갈아입었을 수 있다
      const step = steps.get(next.id), { at } = friend.motion;
      if (step) {
        Object.assign(at, { x: step.x, z: step.z, yaw: step.yaw });
        friend.lead(step);
      } else {
        // 서버에 아직 연결되지 않았으면 빈자리에 세워 두고, 소식이 오면 그 자리로 간다
        const goal = strolls.get(next.id) ?? pickSpot({ around: spot, others: othersOf(friend), unit: motion.scale, isShy: next.isShy, roomAt, random: Math.random }) ?? spot;
        if (Math.hypot(goal.x - at.x, goal.z - at.z) > COME_WITHIN * motion.scale) Object.assign(at, { x: goal.x, z: goal.z });
        friend.stroll(goal);
      }
      games.arrive(friend);
      quality.reset();
      redraw();
    }
  }

  return {
    fitLens() {
      camera.fov = LENS;
      camera.zoom = Math.min(1, 0.45 + camera.aspect * 0.42); // 세로로 긴 화면에서는 넓게 봐서 옆의 친구들도 들어오게
      camera.updateProjectionMatrix();
    },
    quality,
    /** 함께 있을 친구들 [{ id, url, weightKg, isShy, outfit }]. outfit은 갈아입었을 때만 새 객체를 넘긴다 */
    setFriends(next) {
      wanted = [...next];
      bringing ??= gather().finally(() => { bringing = null; });
      dresser.check(() => friends);
    },
    /** 지금 날씨 { sky, strength, isDay }. 모르면 null */
    setWeather: weather.set,
    /** 접속한 친구의 자리 { x, z, yaw, fast }를 알려 준다. null이면 보호자가 나간 것이다 */
    lead(id, step) {
      strolls.delete(id);
      if (step) steps.set(id, step);
      else steps.delete(id);
      if (!step?.auto) games.quit(id);
      friends.find(({ info }) => info.id === id)?.lead(step);
    },
    /** 보호자가 없는 친구가 거닐 자리 { x, z, act }를 알려 준다 */
    stroll(id, next) {
      strolls.set(id, next);
      friends.find(({ info }) => info.id === id)?.stroll(next);
    },
    /** 강아지끼리 노는 놀이를 시작한다. play는 서버가 정한 것이다(features/walk/live.ts의 Play). dogs에서 내 강아지는 null */
    play(next) {
      games.start({ ...next, dogs: next.dogs.map((id) => (id === null && !play.isStill ? undefined : id)) }); // 사용자가 막 움직이기 시작했으면 빠진다
      for (const id of next.dogs) strolls.delete(id);
      for (const { dog: one, info, motion: { at } } of friends) if (next.dogs.includes(info.id)) {
        const dx = at.x - next.x, dz = at.z - next.z, k = (COME_WITHIN * motion.scale) / (Math.hypot(dx, dz) || 1), near = { x: next.x + dx * k, z: next.z + dz * k };
        if (k < 1 && !isShown({ dog: one, motion: { at } }) && !isShown({ dog: one, motion: { at: near } })) Object.assign(at, near);
      }
    },
    /** 카메라가 보는 쪽(라디안). 공을 이쪽으로 던진다 */
    get ahead() { return Math.atan2(-Math.sin(view.yaw), -Math.cos(view.yaw)); },
    /** 내 강아지의 지금 자리. fast = 뛰는 중인지, auto = 사용자가 아니라 놀이 때문에 옮겨 갔는지. 노는 동안에는 모두 같은 놀이를 보므로 null */
    here: () => (me.player.game ? null : { x: motion.at.x, z: motion.at.z, yaw: motion.at.yaw, fast: motion.wantRun, auto: play.isStill }),
    /** 내 강아지와, 아직 소식이 없는 친구들을 spot 둘레로 옮긴다. 먼저 와 있는 친구들 곁에서 시작할 때 쓴다 */
    moveTo({ x, z }) {
      const dx = x - motion.at.x, dz = z - motion.at.z;
      play.shift(dx, dz);
      view.jump(view.at.x + dx, view.at.z + dz);
      for (const one of friends) if (!one.isLed && !strolls.has(one.info.id)) {
        one.motion.at.x += dx;
        one.motion.at.z += dz;
        one.stroll({ x: one.motion.at.x, z: one.motion.at.z });
      }
    },
    /** 그리기 직전에. dots = 그림의 높이(점의 수) */
    update(seconds, dots) {
      games.tick(seconds);
      height = dots;
      looked -= seconds;
      if (looked <= 0) {
        [covers, looked] = [options.covers?.() ?? [], LOOK_EVERY];
        tend();
      }
      const dogs = all(), unit = motion.scale;
      pushApart(dogs.map((one) => ({ at: one.motion.at, size: one.motion.scale * one.player.room, weight: one.player.game ? 0.5 : one.isLed ? 0 : 1 })));
      view.update(seconds, games.focus(motion.at, seconds), unit);
      tune(me);
      for (const one of friends) {
        one.dog.group.visible = isShown(one);
        if (!one.dog.group.visible) { one.motion.update(seconds); continue; }
        tune(one);
        one.dog.update(seconds, camera, dots / wideOf(one));
      }
      toybox.update(seconds);
      land.update(seconds, camera, motion.at, unit, toybox.spots, { yaw: view.yaw, dogs: friends.map(({ motion: { at, scale } }) => ({ x: at.x, z: at.z, size: scale })) });
      weather.update(seconds, dots, unit);
      options.onFrame?.(places());
    },
    /** 내 강아지의 털을 그릴 때 쓸 높이. 털이 모자라면 굵게 그린다 */
    dots: (dots) => dots / wideOf(me),
    dispose() {
      leaving.abort();
      view.dispose();
      weather.dispose();
      toybox.dispose();
      for (const one of friends) one.dispose();
      friends = wanted = [];
      dog.setMost(Infinity);
      dog.skipBack(false);
      dog.setSmall(false);
      options.onFrame?.([]);
    },
  };

  /** 강아지마다 머리 위가 화면의 어디인지. x, y는 화면의 왼쪽 위에서 잰 비율(0~1), 내 강아지는 id가 null이다 */
  function places() {
    return all().map((one) => {
      topOf(one.motion, point, one.dog.headwear.rise);
      const far = -point.applyMatrix4(camera.matrixWorldInverse).z;
      point.applyMatrix4(camera.projectionMatrix);
      return { id: one.info?.id ?? null, x: point.x / 2 + 0.5, y: 0.5 - point.y / 2, far, isBehind: far <= 0 };
    });
  }
}
