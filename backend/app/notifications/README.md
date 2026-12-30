# 공통 알림 연동

원본을 저장하는 서비스가 같은 SQLAlchemy 세션을 전달합니다. 두 함수는 commit과 rollback을 호출하지 않습니다. 원본 ID가 DB 저장 시 생성되면 먼저 db.flush()를 호출하세요.

## 편지 발송 시

```python
from app.notifications.service import create_notification

create_notification(
    db,
    user_id=recipient_id,
    event_key=f"penpal_letter:{letter_id}",
    type="penpal_letter",
    message="새 편지가 왔어요.",
    link=letter_path,
)
```

새 알림을 만들면 True, 같은 수신자와 이벤트 키가 이미 있으면 False입니다. 재시도할 때 같은 키를 사용하세요. link에는 권한을 확인하는 앱 내부 경로를 넘기거나 생략합니다. 개개팅 종료 유형은 penpal_ended, 이벤트 키는 penpal_ended:<매칭ID>입니다. 매칭 ID는 penpals.id입니다. 매칭당 한 번만 종료되며 같은 상대와 재연결하면 새 ID를 사용합니다.

## 받은 편지 열람 시

수신 권한을 확인하고 원문의 최초 읽음 시각을 저장하는 트랜잭션 안에서 호출합니다.

```python
from app.notifications.service import mark_notification_read_by_event

mark_notification_read_by_event(
    db, user_id=current_user_id, event_key=f"penpal_letter:{letter_id}"
)
```

처음 읽었으면 True, 알림이 없거나 이미 읽었으면 False입니다. 호출자가 원본과 알림을 함께 commit하고 오류 시 함께 rollback합니다.

## 종 알림 API

- GET /api/notifications?page=1 은 로그인한 사용자의 알림을 최신순으로 페이지당 최대 50개 반환합니다. 응답의 page와 hasMore로 앞뒤 페이지를 탐색합니다. unreadCount는 현재 페이지와 관계없이 본인의 모든 미확인 알림을 셉니다. 각 항목에는 id, type, message, link, readAt, createdAt이 있습니다.
- PATCH /api/notifications/{notification_id}/read 는 본인 알림 하나만 읽음 처리하고 해당 항목을 반환합니다. 최초 읽음 시각을 유지하며 편지 원문에는 영향을 주지 않습니다. 없는 알림과 다른 계정의 알림은 모두 404입니다.
