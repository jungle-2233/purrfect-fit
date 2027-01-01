// 들판에서 지금 벌어지는 놀이들. 누가 무엇을 하고 노는지는 서버가 정하고, 여기서는 그 놀이를 강아지들에게 나눠 준다.
// 사용자가 자기 강아지를 움직이면 그 강아지는 놀이에서 빠지고, 혼자 남은 상대도 놀이를 그만둔다.
import { mix } from "../animated/acts.js";
import { bodyOf } from "./player.js";
import { KINDS } from "./scenes.js";

const AVERAGE = { front: 0.3, back: 0.13, reach: 0.3, scale: 1, quick: 1.5 }; // 아직 3D를 불러오지 못한 강아지의 몸
const CHASE = 0.7; // 공을 쫓을 때 카메라가 던진 자리에서 내 강아지 쪽으로 옮겨 가는 정도
const DRIFT = 2.2; // 카메라가 놀이의 가운데로 옮겨 가는 빠르기

/**
 * @param me 내 강아지 { dog, motion, player }
 * @param findFriend (id) => 친구 강아지(friend.js). 아직 없으면 undefined
 */
export function createGames({ me, findFriend }) {
  const games = new Map(); // 놀이의 번호 → { play, ids, mates, t }
  const eye = { x: 0, z: 0, k: 0 }; // 카메라가 볼 자리와, 내 강아지 대신 그 자리를 보는 정도
  const dogOf = (id) => (id === null ? me : id === undefined ? undefined : findFriend(id));

  function join(game, i) {
    const one = game.mates[i];
    if (one) one.player.join({ play: game.play, i, mates: game.mates, t: game.t });
  }
  function end(game) {
    games.delete(game.play.id);
    for (const mate of game.mates) if (mate?.player.game?.play === game.play) mate.player.join(null);
  }

  return {
    /** @param next { id, kind, x, z, yaw, hand, dogs: [참가 번호. 내 강아지는 null, 함께할 수 없으면 undefined], ago 시작한 지 지난 시간(초) } */
    start({ dogs: ids, ago = 0, ...next }) {
      if (!(ago < KINDS[next.kind]?.seconds)) return; // 이미 끝났다. 서버가 새 버전이면 모르는 놀이일 수도 있다
      for (const id of ids) if (id !== undefined) this.quit(id);
      const mates = ids.map((id) => dogOf(id) ?? null), dogs = mates.map((mate) => (mate ? bodyOf(mate.dog) : AVERAGE));
      const unit = dogs.reduce((sum, { scale }) => sum + scale, 0) / dogs.length;
      const game = { play: { ...next, dogs, unit, gone: ids.map((id) => id === undefined) }, ids: [...ids], mates, t: ago };
      games.set(next.id, game);
      mates.forEach((_, i) => join(game, i));
      const left = ids.indexOf(undefined);
      if (left >= 0) this.drop(game, left);
    },
    /** 3D를 이제 불러온 친구가 하고 있어야 할 놀이에 들어간다 */
    arrive(friend) {
      for (const game of games.values()) {
        const i = game.ids.indexOf(friend.info.id);
        if (i < 0) continue;
        game.mates[i] = friend;
        join(game, i);
      }
    },
    /** 그 강아지가 놀이에서 빠진다. 사용자가 움직였거나 나갔을 때 */
    quit(id) {
      for (const game of games.values()) {
        const i = game.ids.indexOf(id);
        if (i >= 0) this.drop(game, i);
      }
    },
    drop(game, i) {
      const gone = game.mates[i];
      game.ids[i] = undefined;
      game.play.gone[i] = true;
      game.mates[i] = null;
      if (gone?.player.game?.play === game.play) gone.player.join(null);
      if (game.ids.filter((id) => id !== undefined).length < Math.min(2, game.ids.length)) end(game);
    },
    /** 지금 벌어지는 그 종류의 놀이. 없으면 undefined */
    find: (kind) => [...games.values()].find(({ play }) => play.kind === kind),
    tick(seconds) {
      for (const game of games.values()) {
        game.t += seconds;
        if (game.t >= KINDS[game.play.kind].seconds) end(game);
      }
    },
    /** 카메라가 따라갈 자리. 내 강아지가 노는 동안에는 놀이의 가운데를 봐서 화면이 강아지를 따라 흔들리지 않게 한다 */
    focus(at, seconds) {
      const mine = [...games.values()].find(({ ids }) => ids.includes(null));
      if (mine) {
        const k = eye.k > 0.02 ? 1 - Math.exp(-seconds * DRIFT) : 1;
        const near = mine.play.kind === "ball" ? CHASE : 0; // 공을 쫓아 멀리 가면 카메라도 따라간다
        eye.x += (mix(mine.play.x, at.x, near) - eye.x) * k;
        eye.z += (mix(mine.play.z, at.z, near) - eye.z) * k;
      }
      eye.k += ((mine ? 0.85 : 0) - eye.k) * (1 - Math.exp(-seconds * DRIFT));
      return { x: at.x + (eye.x - at.x) * eye.k, z: at.z + (eye.z - at.z) * eye.k };
    },
  };
}
