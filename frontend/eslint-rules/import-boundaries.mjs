import path from "node:path";

const SRC = path.resolve(import.meta.dirname, "../src");
const LAYERS = ["lib", "entities", "components", "features", "app"]; // 앞에 있는 층은 뒤에 있는 층을 가져다 쓸 수 없다

/** src/features/cart/hooks/a.ts → { layer: "features", feature: "cart" } */
function locate(file) {
  const [layer, name] = path.relative(SRC, file).split(path.sep);
  return { layer, feature: layer === "features" ? name : null };
}

const importBoundaries = {
  meta: { type: "problem", schema: [] },
  create(context) {
    const from = locate(context.filename);

    function check(node) {
      const source = node.source?.value;
      if (typeof source !== "string") return;
      const isAlias = source.startsWith("@/");
      if (!isAlias && !source.startsWith(".")) return; // 패키지

      const to = locate(isAlias ? path.join(SRC, source.slice(2)) : path.resolve(path.dirname(context.filename), source));
      if (!LAYERS.includes(from.layer) || !LAYERS.includes(to.layer)) return;

      let message;
      if (LAYERS.indexOf(to.layer) > LAYERS.indexOf(from.layer)) {
        message = `${from.layer}에서 ${to.layer}를 가져다 쓸 수 없다. app → features → components → entities → lib 순서만 된다.`;
      } else if (from.feature && to.feature && from.feature !== to.feature) {
        message = "기능끼리는 서로 가져다 쓰지 않는다. 함께 쓰는 데이터는 entities, 화면 요소는 components로 옮긴다.";
      } else if (!isAlias && (from.layer !== to.layer)) {
        message = "다른 폴더의 코드는 상대 경로 대신 @/로 가져온다.";
      }
      if (message) context.report({ node: node.source, message });
    }

    return {
      ImportDeclaration: check,
      ImportExpression: check,
      ExportNamedDeclaration: check,
      ExportAllDeclaration: check,
    };
  },
};

export default importBoundaries;
