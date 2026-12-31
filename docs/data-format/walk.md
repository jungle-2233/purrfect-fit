# 산책 모임 (담당: yeooonee)

> ❓ **"✅"가 붙은 부분, DB 코드에 있는 것, [팀 결정](decisions.md)에서 정한 것을 빼고 모두 제안입니다.** AI는 제안으로 개발하기 전에 사용자에게 확인받습니다. 방법은 [README](README.md)에 있습니다.

서울숲에서 함께 산책할 강아지를 만나는 모임입니다. 기능 설명은 [#555](https://github.com/jungle-2233/purrfect-fit/issues/555)에 있습니다. API는 아직 만들지 않았고, 화면(`frontend/src/features/walk/`)은 예시 데이터로 움직입니다.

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
| 만남 위치 | 정해 둔 2곳에서 고른다. 장소와 코드(`walks.meeting_spot`)는 서울숲에 확인한 뒤 정한다 |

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

## API를 만들 때 지킬 것 (제안)

- 신청과 모임 취소는 `walks`의 그 줄을 잠그고 처리합니다. 마지막 한 자리에 동시에 신청해도 한 사람만 확정되어야 합니다.
- 끝나지 않은 모임은 한 사람이 하나만 열고, 시작은 7일 뒤까지입니다. DB가 막지 못하므로 회원의 줄을 잠그고 검사합니다.
- 정확한 위치, 강아지 이름과 사진, 공지는 확정된 참가자에게만 보냅니다. 산책 성향은 보호자 본인에게만 보내고, 다른 사람에게는 모임 안의 요약만 보냅니다.
- 신고는 모임이 끝난 뒤 30일까지 받습니다. 그 뒤에는 모임 기록이 없습니다.
