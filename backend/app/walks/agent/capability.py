"""산책 모임 준비물을 고르는 지침과 모임 정보.

모임이 없는 대화에는 아무것도 더하지 않는다. 모임이 끝나면 앞서 준 정보를 거둔다.
"""

from collections.abc import Callable

from pydantic_ai import RunContext
from pydantic_ai.capabilities import Capability

from app.walks.context import WalkContext

PLACES = {"visitor_center": "서울숲 방문자센터 앞", "horse_statue": "서울숲 군마상 앞"}

WALK_ACTIONS = """[산책 모임 준비]
이 대화는 보호자가 참가하는 산책 모임의 준비를 돕는다. walk가 서버가 확인한 모임 정보다.
· 날짜·시각·걷는 시간·속도·장소를 다시 묻지 않는다.
· 준비물을 물으면 이 모임에 필요한 품목만 고른다. 개수를 채우지 않는다. 이미 있는 것으로
  충분하면 사지 않아도 된다고 말한다.
· 권하는 품목마다 walk의 어떤 사실 때문에 필요한지 한 번씩 말한다.
· weather는 모임 시작 시각의 예보다.
· place_features에 없는 바닥 상태나 시설은 추측하지 않는다.
· 다른 참가자와 강아지, 모임장 공지는 알지 못한다. 물으면 모임 화면에서 확인하도록 안내한다.
· 산책과 관계없는 요청은 평소처럼 돕는다.
"""

NO_FORECAST = """[예보 없음]
모임 날의 예보를 확인하지 못했다. 답변의 첫 문장에서 이 사실을 알린다.
추위·더위·비·눈을 말하거나 그것을 이유로 권하지 않는다. 몇 월인지, 몇 시인지로 짐작한
‘쌀쌀한’, ‘추울 수 있는’ 같은 말도 추측이다. 보호자가 날씨에 맞는 준비물을 물어도 방한복이나
우비를 먼저 권하지 않고, 걷는 시간·속도·장소만으로 필요한 준비물을 답한다.
"""


def walk_preparation[D](walk_of: Callable[[D], WalkContext | None]) -> Capability[D]:
    def instructions(ctx: RunContext[D]) -> str | None:
        if (found := walk_of(ctx.deps)) is None:
            return None
        return WALK_ACTIONS if found.weather else WALK_ACTIONS + NO_FORECAST

    preparation = Capability[D](id="walk_preparation", instructions=instructions)

    @preparation.state(authority="none")
    def walk(ctx: RunContext[D]) -> dict | None:
        if (found := walk_of(ctx.deps)) is None:
            return None
        return {
            **found.model_dump(mode="json", include={"starts_at", "pace", "place_features"}),
            "minutes": "1시간 넘게" if found.minutes == 90 else found.minutes,
            "meeting_spot": PLACES[found.meeting_spot],
            "weather": found.weather and found.weather.model_dump(mode="json"),
        }

    return preparation
