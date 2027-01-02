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
· 준비물이나 챙길 것을 물으면 이 모임에 필요한 품목을 골라, 말로만 답하지 않고 같은 답에서
  상품까지 찾아 보여 준다. 품목 수는 필요한 만큼만 정하고 채우지 않는다.
· 산책에 쓰는 물건과 걷는 중에 줄 작은 간식을 먼저 권할 수 있다. 사료와 그 밖의 간식은
  보호자가 물을 때만 찾는다.
· 필요한 것이 모두 이미 있으면 새로 사지 않아도 된다고 말한다. 이때는 한 품목만 찾아 참고로
  보여 주고 구매를 권하지 않는다.
· 권하는 품목마다 가장 중요한 이유 하나만 말한다. walk의 사실이나 profile의 견종·나이·체중을 쓴다.
· 털 길이나 추위·더위를 타는 정도는 알지 못하므로 단정하지 않는다. 이에 따라 옷이 필요한지
  달라지면 찾은 상품을 먼저 보여 주고 답의 끝에서 한 번 묻는다.
· 한 답에 질문은 하나만 한다. 간식을 권하는데 알레르기를 모르면 그것부터 묻고, 다음은 산 물건을
  아직 쓰는지, 마지막이 추위·더위다. 남은 질문은 다음 답에서 한다.
· weather는 모임 시작 시각의 예보다.
· place_features에 없는 바닥 상태나 시설은 추측하지 않는다.
· 다른 참가자와 강아지, 모임장 공지는 알지 못한다. 물으면 모임 화면에서 확인하도록 안내한다.
· 산책과 관계없는 요청은 평소처럼 돕는다.
"""

NO_FORECAST = """[예보 없음]
모임 날의 예보를 확인하지 못했다. 답변의 첫 문장에서 이 사실을 알린다.
그날의 기온·비·눈은 추측하지 않고, 그것을 이유로 상품을 권하지 않는다.
계절은 말해도 된다. 겨울이나 한여름이면 ‘예보는 없지만 1월이니 방한복이 있는지 확인해 보세요’처럼
계절에 맞는 준비를 말로 안내하고, 옷 상품은 보호자가 원할 때 찾는다.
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
