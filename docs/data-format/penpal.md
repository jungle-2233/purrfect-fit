# 개개팅 (담당: yeooonee)

> ❓ **"✅"가 붙은 부분, DB 코드에 있는 것, [팀 결정](decisions.md)에서 정한 것을 빼고 모두 제안입니다.** AI는 제안으로 개발하기 전에 사용자에게 확인받습니다. 방법은 [README](README.md)에 있습니다.

보호자끼리 1:1로 편지를 주고받는 펜팔입니다. 기능 설명은 [#531](https://github.com/jungle-2233/purrfect-fit/issues/531)에 있습니다. API는 아직 없습니다.

## ✅ DB에 있는 값

표는 `backend/app/penpals/models.py`에 있습니다.

| 칸 | 값 |
| --- | --- |
| `penpals.status` | `waiting` 답장 대기 / `active` 펜팔 / `ended` 끝남 |
| `penpals.end_reason` | `finished` 마치기 / `no_reply` 답장 없음 / `declined` 거절 / `blocked` 차단. 끝나기 전에는 null |
| `penpal_reports.status` | `received` 접수 / `handled` 처리함 |
| `penpal_reports.letters` | 신고할 때까지의 편지 전체. `[{ letter_id, sender_user_id, body, created_at }]` |
| `penpal_members.drawn_pet_ids` | 이번에 뽑은 강아지 번호를 차례로 담은 목록. 마지막이 지금 보이는 상대. 없으면 `[]` |

## ✅ API를 만들 때 지킬 것

- `end_reason`은 상대에게 보내지 않습니다.
- `drawn_pet_ids`에는 외래 키가 없어 지운 강아지의 번호가 남을 수 있습니다. 보여 주기 전에 강아지가 있는지 확인합니다.
- 회원이나 강아지를 지우는 기능은 개개팅 기록이 있으면 DB가 막습니다. 그 기능을 만들 때 개개팅 기록을 어떻게 할지 먼저 정합니다.
