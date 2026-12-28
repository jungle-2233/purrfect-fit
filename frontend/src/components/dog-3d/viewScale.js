// 3D 화면 안에서 그림을 줄이는 비율. 강아지를 돌려도 둥근 받침이 잘리지 않게 둘레를 비워 둔다.
// animated/dog-stage.js와 EmptyFloor.tsx가 함께 써서, 불러오는 동안의 빈 받침과 3D 받침이 같은 자리에 온다.

/** 칸 높이 기준. 0.86보다 크면 위에서 볼 때 받침 아래쪽이 잘린다. */
export const VIEW_SCALE = 0.86;

/** 칸 폭 기준. 휴대폰처럼 폭이 좁은 칸에서 쓴다. 0.94보다 크면 위에서 볼 때 받침 양옆이 잘린다. */
export const VIEW_SIDE_SCALE = 0.92;
