# 산책 모임 (담당: yeooonee)

> ❓ **"✅"가 붙은 부분, DB 코드에 있는 것, [팀 결정](decisions.md)에서 정한 것을 빼고 모두 제안입니다.** AI는 제안으로 개발하기 전에 사용자에게 확인받습니다. 방법은 [README](README.md)에 있습니다.

서울숲에서 함께 산책할 강아지를 만나는 모임입니다. 기능 설명은 [#555](https://github.com/jungle-2233/purrfect-fit/issues/555)에 있습니다. API 코드는 `backend/app/walks/`에 있습니다. 화면(`frontend/src/features/walk/`)은 이 API를 씁니다. 공지, 차단, 신고는 API와 화면이 아직 없습니다.

## ✅ DB에 있는 값

표는 `backend/app/walks/models.py`, 산책 성향은 `backend/app/pets/models.py`에 있습니다.

| 칸 | 값 |
| --- | --- |
| `pets.walk_greeting` | `friendly` 잘 어울림 / `shy` 낯가림 / `reactive` 짖거나 달려듦 / `unknown` 모름 |
| `pets.walk_bite` | 사람이나 개를 문 적: `no` / `yes` / `unknown` |
| `pets.walk_pace`, `walks.pace` | `slow` / `normal` / `fast` |
| `pets.walk_minutes`, `walks.minutes` | `20` / `40` / `60` / `90`(1시간 넘게) |
| `walks.capacity` | 모임장의 강아지를 포함해 2~5 |
| `walks.weight_limit` | `any` 상관없음 / `up_to_5` 5kg 이하 / `up_to_10` 10kg 이하 / `from_10` 10kg 이상 |
| `walk_notices.body` | 1~200자 |
| `walk_reports.status` | `received` 접수 / `handled` 처리함 |
| `walk_reports.evidence` | 신고할 때의 모임. `{ walk_id, starts_at, meeting_spot, notices: [{ body, created_at }] }` |

- 성향 네 칸은 한 번에 채웁니다. 모두 `null`이면 아직 입력하지 않은 것이고, 보호자가 "모르겠어요"를 고른 것은 `unknown`입니다.
- 모임장도 `walk_members`에 한 줄로 넣습니다. 남은 자리는 `capacity`에서 취소하지 않은 줄 수를 뺀 값입니다.
- 취소한 참가는 지우지 않고 `cancelled_at`을 적습니다. 다시 신청하면 새 줄을 만듭니다.
- 차단은 개개팅과 같은 `user_blocks`, 알림은 `notifications`를 씁니다.

## ✅ 정한 것 (2026-12-31, yeooonee)

| 질문 | 결정 |
| --- | --- |
| 만 19세 이상 확인 | 모임을 열거나 신청할 때마다 받아 `walk_members.adult_confirmed_at`에 적는다 |
| 끝났거나 취소된 모임, 참가, 공지 | 30일 뒤에 지운다 |
| 처리한 신고 | 처리한 뒤 90일에 지운다 |
| 모임 기록이 있는 강아지와 회원 | 바로 지울 수 없다 |
| 차단한 사람이 있는 모임 | 서로의 목록에서 숨긴다 |
| 확정된 뒤 차단하면 | 차단한 사람에게만 취소할지 묻고, 상대에게는 까닭을 알리지 않는다 |
| 만남 위치 | 정해 둔 2곳에서 고른다. 장소와 코드(`walks.meeting_spot`)는 서울숲에 확인한 뒤 정한다. 지금 API의 `visitor_center`(방문자센터 앞), `horse_statue`(군마상 앞)는 임시 값이다 |
| 시간이 겹치는 모임 둘에 참가할 수 있나 | 막는다. 열 때와 신청할 때 모두 확인한다 |
| 모임장의 강아지도 자기 모임 조건에 맞아야 하나 | 체중과 성향 모두 맞아야 한다 |
| 참가를 취소하면 모임장에게 알리나 | 알리되 까닭은 적지 않는다 |
| 신고를 언제까지, 누가 할 수 있나 | 모임이 끝나거나 취소된 뒤 30일까지. 중간에 참가를 취소한 사람도 할 수 있다 |
| 산책 모임에서 차단한 사람과 펜팔 중이면 | 개개팅에서 차단한 것처럼 펜팔도 끝낸다. 상대에게 까닭은 알리지 않는다 |

### 신고 이유

이유는 정했고, 코드 이름은 제안입니다. 개개팅처럼 `other`는 `other: 적은 글`로 저장합니다.

| `reason` | 화면 문구 |
| --- | --- |
| `abuse` | 욕설이나 비방 |
| `sexual` | 성적인 내용 |
| `contact` | 원하지 않는 연락처나 만남 요구 |
| `spam` | 광고나 사기 |
| `danger` | 강아지가 다치거나 위험했어요 |
| `false_temper` | 성향을 다르게 적었어요 |
| `other` | 그 밖의 이유 |

## ✅ API 약속

yeooonee가 2026-12-31에 정했습니다. 모두 로그인이 필요하고, `petId`는 본인 강아지가 아니면 404입니다. 모든 요청은 아래 "상태 전체"를 돌려줍니다.

| 하는 일 | 주소 | 보내는 값 |
| --- | --- | --- |
| 모임 보기 | `GET /api/walks?petId=` | 없음 |
| 산책 성향 저장 | `PUT /api/walks/temper` | `petId`, `walkGreeting`, `walkBite`, `walkPace`, `walkMinutes` |
| 모임 열기 | `POST /api/walks` | `walkId`, `petId`, `isAdult`, `startsAt`, `meetingSpot`, `pace`, `minutes`, `capacity`, `weightLimit`, `allowsReactive` |
| 신청 | `POST /api/walks/{walkId}/join` | `petId`, `isAdult` |
| 참가 취소 | `POST /api/walks/{walkId}/leave` | 없음 |
| 모임 취소 (모임장) | `POST /api/walks/{walkId}/cancel` | 없음 |

- `isAdult`는 열거나 신청할 때마다 꼭 `true`로 보냅니다.
- `walkId`는 화면이 만든 UUID입니다. 답을 못 받아 다시 보내도 한 번만 저장되고 지금 상태를 돌려줍니다. 신청과 취소도 같습니다.
- `startsAt`은 시간대가 있는 ISO 8601입니다.

### 상태 전체

```json
{
  "temper": { "walkGreeting": "shy", "walkBite": "no", "walkPace": "slow", "walkMinutes": 40 },
  "walks": [
    {
      "walkId": "5a71…",
      "status": "open",
      "role": "guest",
      "startsAt": "2027-01-02T14:00:00+09:00",
      "pace": "slow",
      "minutes": 40,
      "capacity": 5,
      "weightLimit": "up_to_10",
      "allowsReactive": false,
      "dogs": [{ "weightBandKg": 5, "walkGreeting": "friendly" }],
      "confirmed": {
        "meetingSpot": "visitor_center",
        "members": [
          {
            "memberId": "c92e…", "name": "보리", "imageUrl": "https://…", "weightBandKg": 5,
            "walkGreeting": "friendly", "isHost": true, "customModelId": "3f1a…"
          }
        ]
      }
    }
  ]
}
```

| 필드 | 뜻 |
| --- | --- |
| `temper` | `petId` 강아지의 성향. 아직 입력하지 않았으면 `null`. 참가 취소와 모임 취소는 참가한 강아지의 성향 |
| `walks` | 시작이 빠른 것부터. 아직 시작하지 않은 모임과, 내가 확정된 모임 |
| `status` | `open` 끝나기 전 / `ended` 끝남 / `cancelled` 모임장이 취소함. 뒤의 둘은 확정됐던 사람에게만 30일 동안 보냄 |
| `role` | `host` / `guest` / 참가하지 않았으면 `null` |
| `dogs` | 내 강아지를 뺀 참가 강아지. 남은 자리는 `capacity`에서 이 수와 내 강아지를 뺀 값 |
| `weightBandKg` | 소수점을 버린 몸무게. 등록하지 않았으면 `null` |
| `confirmed` | 만남 위치와 참가 강아지. 확정된 사람에게만 보내고, 아니면 `null` |
| `imageUrl` | 정면 사진. 없으면 먼저 올린 사진, 하나도 없으면 `null` |
| `memberId` | (제안) 참가 번호. 아래 "들판의 실시간 연결"에서 누구인지 알아볼 때 씀. 참가를 취소하고 다시 신청하면 바뀜 |
| `customModelId` | (제안) 사진으로 만든 3D의 번호. 끝나지 않은 모임에 내가 참가 중일 때만 보내고, 아니거나 3D가 없으면 `null` |

다른 보호자의 이름과 이메일, 다른 강아지의 정확한 몸무게와 입질 경험은 보내지 않습니다.

### 서버가 지킬 것

- **열기:** 시작은 지금보다 뒤이고, 한국 날짜로 7일 뒤까지입니다. 끝나지 않은 모임은 한 사람이 하나만 엽니다.
- **체중:** `up_to_5`와 `up_to_10`은 이하, `from_10`은 이상입니다. 몸무게가 없으면 `any` 모임만 열거나 신청할 수 있습니다.
- **성향:** `allowsReactive`가 `false`면 `walkBite`가 `yes`이거나 `walkGreeting`이 `reactive`인 강아지를 막습니다. `unknown`은 막지 않습니다.
- **조건을 보는 때:** 열거나 신청할 때만 봅니다. 확정된 뒤 체중이나 성향을 고쳐도 참가는 그대로입니다.
- **취소:** 참가와 모임 모두 시작 전까지입니다. 참가를 취소했다가 다시 신청할 수 있습니다.
- **차단:** 참가자 중 나를 차단했거나 내가 차단한 사람이 있으면 목록에서 빼고, 신청하면 없는 모임과 같은 404로 답합니다. 이미 함께 확정된 모임은 그대로 둡니다.
- **동시 요청:** 회원, 모임 순서로 줄을 잠급니다. 마지막 한 자리에는 한 사람만 확정됩니다.

### 종 알림

모임, 참가와 함께 저장합니다. 누르면 `/walk?view=field&walkId={walkId}`로 갑니다.

| 때 | 받는 사람 | 이벤트 키 | 문구 |
| --- | --- | --- | --- |
| 신청이 확정됨 | 모임장 | `walk_joined:{참가 번호}` | 보리 보호자가 산책 모임에 참가해요. |
| 참가를 취소함 | 모임장 | `walk_left:{참가 번호}` | 보리 보호자가 산책 모임 참가를 취소했어요. |
| 모임이 취소됨 | 참가자 | `walk_cancelled:{walkId}` | 1월 2일 산책 모임이 취소됐어요. |

### 오류

`{ "detail": "안내 문구" }`로 보냅니다. 409를 받으면 화면은 문구를 보여 주고 상태를 다시 가져옵니다.

| 번호 | 때 | 문구 |
| --- | --- | --- |
| 404 | 없는 모임, 차단 때문에 숨긴 모임, 참가한 적 없는 모임의 참가 취소, 모임장의 참가 취소, 모임장이 아닌 사람의 모임 취소 | 모임을 찾을 수 없어요. |
| 404 | 없는 강아지, 남의 강아지 | 강아지를 찾을 수 없습니다. |
| 409 | 성향을 입력하지 않음 | 산책 성향을 먼저 알려 주세요. |
| 409 | 끝나지 않은 내 모임이 있음 | 끝나지 않은 모임이 있어요. |
| 409 | 시작 시각이 지났거나 7일을 넘김 | 시작 시간을 다시 골라 주세요. |
| 409 | 참가하는 다른 모임과 시간이 겹침 | 같은 시간에 참가하는 모임이 있어요. |
| 409 | 자리가 없음 | 자리가 다 찼어요. |
| 409 | 체중 조건이 있는데 몸무게를 등록하지 않음 | 몸무게를 먼저 등록해 주세요. |
| 409 | 체중이나 성향이 조건에 맞지 않음 | 우리 아이와 조건이 맞지 않는 모임이에요. |
| 409 | 이미 시작했거나 취소된 모임 | 이미 시작했거나 취소된 모임이에요. |
| 409 | 다른 사람이 쓴 `walkId`로 모임을 엶 | 모임을 열지 못했어요. 다시 열어 주세요. |
| 422 | 나이 확인이나 값이 맞지 않음 | 기존 입력 오류와 같음 |

## 들판의 실시간 연결

> ❓ 제안입니다(2026-12-31, hoon2005). yeooonee가 확인하면 ✅를 붙입니다.

확정된 모임의 들판(`/walk?view=field&walkId=`)을 열어 둔 참가자끼리 강아지의 자리와 채팅을 주고받습니다. 들어와 있지 않은 참가자의 강아지는 보는 사람의 화면에서 스스로 돌아다니므로 화면마다 다르게 움직입니다. 코드는 `backend/app/walks/live.py`, `frontend/src/features/walk/live.ts`에 있습니다.

주소는 `WebSocket /api/walks/{walkId}/live`이고 로그인 쿠키로 확인합니다. 한 사람은 한 창에서만 연결됩니다.

| 보내는 쪽 | `type` | 함께 보내는 값 | 뜻 |
| --- | --- | --- | --- |
| 화면 | `move` | `x`, `z`, `yaw`, `fast` | 내 강아지의 자리(m), 보는 쪽(라디안), 뛰는 중인지. 움직일 때만 0.12초마다 |
| 화면 | `say` | `text` | 채팅. 1~100자 |
| 서버 | `here` | `me`, `members: [{ memberId, step }]` | 연결됨. 내 참가 번호와, 먼저 와 있는 참가자. `step`은 마지막 `move`의 네 값이고 아직 없으면 `null` |
| 서버 | `came`, `left` | `memberId` | 참가자가 들어옴, 나감 |
| 서버 | `move` | `memberId`, `x`, `z`, `yaw`, `fast` | 다른 참가자의 강아지가 움직임 |
| 서버 | `said` | `memberId`, `text` | 채팅. 보낸 사람에게도 보냄 |
| 서버 | `refused` | `reason: "too_fast"` | 채팅을 너무 빨리 보내 전하지 않음 |

| 닫는 번호 | 때 | 화면이 하는 일 |
| --- | --- | --- |
| 4401 | 로그인하지 않았거나 풀림 | 로그인을 새로 받고 다시 연결 |
| 4404 | 없거나 끝나거나 취소된 모임, 참가자가 아님 | 모임을 다시 받고 멈춤 |
| 4409 | 같은 사람이 다른 창에서 엶 | 안내하고 멈춤 |
| 그 밖 | 인터넷이나 서버가 끊김 | 1초부터 15초까지 점점 더 쉬었다가 다시 연결 |

- **저장하지 않습니다.** 자리와 채팅은 서버 메모리에만 있고, 늦게 들어온 사람은 지난 채팅을 볼 수 없습니다. 그래서 채팅은 신고할 때 증거로 남지 않습니다.
- **참가 확인:** 연결할 때, 채팅을 보낼 때마다, 움직이는 동안 1분마다 다시 확인합니다.
- **차단:** 확정된 뒤 차단한 사이에는 서로의 채팅을 전하지 않습니다. 까닭은 알리지 않습니다.
- **너무 많이 보내면:** 채팅은 5번까지 몰아 보낼 수 있고 그 뒤로는 약 1.4초에 한 번, 자리는 1초에 15번까지만 전합니다.
- **서버 한 대일 때만 됩니다.** 서버를 여러 대나 여러 프로세스로 늘리면 서로 보이지 않으므로, 그때는 서버끼리 소식을 나누게 고칩니다.

## 다음에 만들 API

공지, 차단, 신고입니다. 제안은 [#555 댓글](https://github.com/jungle-2233/purrfect-fit/issues/555#issuecomment-8242498567)에 있습니다. 그때 `confirmed`에 `notices`를 더합니다. 참가자별 `memberId`는 위에서 먼저 넣었습니다.
