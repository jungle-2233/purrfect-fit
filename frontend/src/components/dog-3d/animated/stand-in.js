/** 강아지가 다른 칸에 가 있는 동안 원래 칸을 채워 둘 그림. canvas를 그린 바로 뒤에 불러야 한다. 나중에는 그림이 비어 있을 수 있다. */
export function standInFor(canvas) {
  const picture = document.createElement("canvas");
  picture.width = canvas.width;
  picture.height = canvas.height;
  picture.style.cssText = "display:block;width:100%;height:100%";
  picture.getContext("2d").drawImage(canvas, 0, 0);
  return picture;
}
