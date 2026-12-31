# 산책 모임 (담당: yeooonee)

> ❓ **"✅"가 붙은 부분, DB 코드에 있는 것, [팀 결정](decisions.md)에서 정한 것을 빼고 모두 제안입니다.** AI는 제안으로 개발하기 전에 사용자에게 확인받습니다. 방법은 [README](README.md)에 있습니다.

서울숲에서 함께 산책할 강아지를 만나는 모임입니다. 기능 설명은 [#555](https://github.com/jungle-2233/purrfect-fit/issues/555)에 있습니다. API 코드는 `backend/app/walks/`에 있습니다. 화면(`frontend/src/features/walk/`)은 이 API를 씁니다. 차단과 신고는 API와 화면이 아직 없습니다.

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
| 만남 위치 | 정해 둔 2곳에서 고른다. `walks.meeting_spot`은 `visitor_center`(방문자센터 앞), `horse_statue`(군마상 앞)이다. 서울숲에서 쓸 수 있다고 가정한다 |
| 시간이 겹치는 모임 둘에 참가할 수 있나 | 막는다. 열 때와 신청할 때 모두 확인한다 |
| 모임장의 강아지도 자기 모임 조건에 맞아야 하나 | 체중과 성향 모두 맞아야 한다 |
| 참가를 취소하면 모임장에게 알리나 | 알리되 까닭은 적지 않는다 |
| 신고를 언제까지, 누가 할 수 있나 | 모임이 끝나거나 취소된 뒤 30일까지. 중간에 참가를 취소한 사람도 할 수 있다 |
| 산책 모임에서 차단한 사람과 펜팔 중이면 | 개개팅에서 차단한 것처럼 펜팔도 끝낸다. 상대에게 까닭은 알리지 않는다 |
| 나중에 참가한 사람도 앞의 공지를 볼 수 있나 | 모두 본다 |
| 참가자가 아직 없을 때도 공지를 보낼 수 있나 | 보낼 수 있다. 알림은 가지 않고, 나중에 참가한 사람이 본다 |
| 보낸 공지를 고치거나 지울 수 있나 | 할 수 없다. 바로잡을 때는 새로 보낸다 |
| 한 모임에 공지를 몇 개까지 보낼 수 있나 | 20개. 같은 `noticeId`로 다시 보낸 것은 세지 않는다 |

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
| 공지 보내기 (모임장) | `POST /api/walks/{walkId}/notices` | `noticeId`, `body`(앞뒤 빈칸을 지우고 1~200자) |

- `isAdult`는 열거나 신청할 때마다 꼭 `true`로 보냅니다.
- `walkId`와 `noticeId`는 화면이 만든 UUID입니다. 답을 못 받아 다시 보내도 한 번만 저장되고 지금 상태를 돌려줍니다. 신청과 취소도 같습니다.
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
          { "name": "보리", "imageUrl": "https://…", "weightBandKg": 5, "walkGreeting": "friendly", "isHost": true }
        ],
        "notices": [{ "noticeId": "e41d…", "body": "5분 늦어요", "createdAt": "2027-01-02T13:50:00+09:00" }]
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
| `confirmed` | 만남 위치, 참가 강아지, 모임장 공지. 확정된 사람에게만 보내고, 아니면 `null` |
| `notices` | 새 공지부터. 없으면 빈 목록 |
| `imageUrl` | 정면 사진. 없으면 먼저 올린 사진, 하나도 없으면 `null` |

다른 보호자의 이름과 이메일, 다른 강아지의 정확한 몸무게와 입질 경험은 보내지 않습니다.

### 서버가 지킬 것

- **열기:** 시작은 지금보다 뒤이고, 한국 날짜로 7일 뒤까지입니다. 끝나지 않은 모임은 한 사람이 하나만 엽니다.
- **체중:** `up_to_5`와 `up_to_10`은 이하, `from_10`은 이상입니다. 몸무게가 없으면 `any` 모임만 열거나 신청할 수 있습니다.
- **성향:** `allowsReactive`가 `false`면 `walkBite`가 `yes`이거나 `walkGreeting`이 `reactive`인 강아지를 막습니다. `unknown`은 막지 않습니다.
- **조건을 보는 때:** 열거나 신청할 때만 봅니다. 확정된 뒤 체중이나 성향을 고쳐도 참가는 그대로입니다.
- **취소:** 참가와 모임 모두 시작 전까지입니다. 참가를 취소했다가 다시 신청할 수 있습니다.
- **공지:** 모임을 연 뒤부터 끝날 때까지 보냅니다. 보낸 순간의 참가자에게 알립니다. 차단한 뒤에도 같은 모임에 남아 있으면 공지와 알림을 받습니다.
- **차단:** 참가자 중 나를 차단했거나 내가 차단한 사람이 있으면 목록에서 빼고, 신청하면 없는 모임과 같은 404로 답합니다. 이미 함께 확정된 모임은 그대로 둡니다.
- **동시 요청:** 회원, 모임 순서로 줄을 잠급니다. 마지막 한 자리에는 한 사람만 확정됩니다.

### 종 알림

모임, 참가와 함께 저장합니다. 누르면 `/walk?view=field&walkId={walkId}`로 갑니다.

| 때 | 받는 사람 | 이벤트 키 | 문구 |
| --- | --- | --- | --- |
| 신청이 확정됨 | 모임장 | `walk_joined:{참가 번호}` | 보리 보호자가 산책 모임에 참가해요. |
| 참가를 취소함 | 모임장 | `walk_left:{참가 번호}` | 보리 보호자가 산책 모임 참가를 취소했어요. |
| 모임이 취소됨 | 참가자 | `walk_cancelled:{walkId}` | 1월 2일 산책 모임이 취소됐어요. |
| 공지를 보냄 | 참가자 | `walk_notice:{noticeId}` | 산책 모임에 새 공지가 있어요. |

공지 내용은 알림에 넣지 않습니다. 참가를 취소한 뒤에도 알림은 남기 때문입니다. 산책 화면을 켜 둔 채 알림을 누르면 화면이 상태를 다시 읽습니다.

### 오류

`{ "detail": "안내 문구" }`로 보냅니다. 409를 받으면 화면은 문구를 보여 주고 상태를 다시 가져옵니다.

| 번호 | 때 | 문구 |
| --- | --- | --- |
| 404 | 없는 모임, 차단 때문에 숨긴 모임, 참가한 적 없는 모임의 참가 취소, 모임장의 참가 취소, 모임장이 아닌 사람의 모임 취소와 공지 | 모임을 찾을 수 없어요. |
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
| 409 | 끝났거나 취소된 모임에 공지를 보냄 | 이미 끝났거나 취소된 모임이에요. |
| 409 | 공지가 이미 20개 있음 | 공지는 20개까지 보낼 수 있어요. |
| 409 | 다른 모임에서 쓴 `noticeId`로 공지를 보냄 | 공지를 보내지 못했어요. 다시 보내 주세요. |
| 422 | 나이 확인이나 값이 맞지 않음 | 기존 입력 오류와 같음 |

## 다음에 만들 API

차단과 신고입니다. 제안은 [#555 댓글](https://github.com/jungle-2233/purrfect-fit/issues/555#issuecomment-8242498567)에 있습니다. 그때 `confirmed`의 참가자별로 `memberId`를 더합니다.
