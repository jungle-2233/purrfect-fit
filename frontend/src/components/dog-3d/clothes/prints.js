// 옷의 무늬 그림과 옷감의 결 그림. 받아 둔 그림은 다시 입을 때 그대로 쓴다.
import * as THREE from "three";

const MOST = 12; // 모아 두는 무늬 그림의 수. 오래 안 쓴 것부터 버린다

export function createPrints() {
  const loader = new THREE.TextureLoader();
  const cloths = new Map(); // 주소(? 앞) → 무늬 그림(Promise)
  const weaves = new Map(); // 결의 이름 → 결 그림

  async function load(url) {
    const texture = await loader.loadAsync(url);
    texture.wrapS = THREE.RepeatWrapping;
    texture.anisotropy = 8;
    return texture;
  }
  const free = (cloth) => cloth.then((texture) => texture.dispose()).catch(() => {});

  return {
    /** 무늬 그림을 받는다. S3의 주소는 물을 때마다 ? 뒤가 달라지지만 그 앞이 같으면 같은 그림이라, 받아 둔 것을 쓴다 */
    cloth(url) {
      const [name] = url.split("?"),
        cloth = cloths.get(name) ?? load(url);
      cloths.delete(name);
      cloths.set(name, cloth);
      cloth.catch(() => cloths.delete(name)); // 못 받았으면 다음에 다시 받는다
      if (cloths.size > MOST) {
        const [[old, first]] = cloths;
        cloths.delete(old);
        free(first);
      }
      return cloth;
    },
    /** 옷감의 결 그림. draw = () => { data, size } */
    weave(name, draw) {
      if (!weaves.has(name)) {
        const { data, size } = draw(),
          picture = new THREE.DataTexture(data, size, size);
        picture.wrapS = picture.wrapT = THREE.RepeatWrapping;
        picture.magFilter = THREE.LinearFilter;
        picture.minFilter = THREE.LinearMipmapLinearFilter;
        picture.generateMipmaps = true;
        picture.anisotropy = 8;
        picture.needsUpdate = true;
        weaves.set(name, picture);
      }
      return weaves.get(name);
    },
    dispose() {
      for (const cloth of cloths.values()) free(cloth);
      for (const weave of weaves.values()) weave.dispose();
    },
  };
}
