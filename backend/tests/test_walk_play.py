"""강아지끼리 노는 놀이를 정하는 규칙."""

from itertools import combinations
from math import dist
from random import Random
from uuid import UUID

import pytest

from app.walks.play import APART, IDLE, NEAR, SECONDS, Director

A, B, C, D, E = (UUID(int=number) for number in range(1, 6))
ALL = [A, B, C, D, E]


def field(online, seed=1):
    """online = {강아지: 자리}. 모두 0초에 멈췄다."""
    director = Director(random=Random(seed))  # noqa: S311
    for dog, spot in online.items():
        director.move(dog, spot, 0, is_auto=False)
    return director


def run(director, members, start, end, step=0.5):
    """start부터 end까지 흘려보내며 새로 시작한 놀이를 모은다."""
    started, now = [], start
    while now <= end:
        for play in director.tick(now, members):
            started.append((now, play, list(play.dogs)))
        playing = [dog for play in director.plays for dog in play.dogs]
        assert len(playing) == len(set(playing))  # 한 마리가 두 놀이를 하지 않는다
        for one, other in combinations(director.plays, 2):
            assert dist((one.x, one.z), (other.x, other.z)) >= APART - 0.001
        director.stroll(now, members)
        now += step
    return started


def test_still_dog_plays_with_friends_and_moving_dog_is_left_alone():
    for seed in range(20):
        director = field({A: (0, 0), B: (1, 1)}, seed)
        assert not [dogs for _, _, dogs in run(director, [A, B], 0, IDLE - 0.5)]
        now = IDLE
        for _ in range(60):  # B의 보호자는 계속 움직인다
            director.move(B, (1, 1), now, is_auto=False)
            for play in director.tick(now, [A, B, C]):
                assert B not in play.dogs
            now += 0.5
        assert director._last[A]  # 접속하지 않은 C와 놀았다


def test_play_ends_when_owner_moves_and_not_when_play_moves_the_dog():
    director = field({A: (0, 0), B: (1, 1)})
    [play] = director.tick(IDLE, [A, B])
    director.move(A, (0.3, 0), 3, is_auto=True)
    assert director.plays == [play]
    director.move(A, (0.4, 0), 4, is_auto=False)
    assert director.plays == []  # 둘이 하던 놀이는 혼자 남으면 끝난다


def test_every_kind_comes_up_and_the_same_one_is_not_repeated():
    director = field({A: (0, 0)})
    mine = [play.kind for _, play, dogs in run(director, ALL, 0, 400) if A in dogs]
    assert set(mine) == {"sniff", "roll", "tug", "chase"}
    assert all(before != after for before, after in zip(mine, mine[1:], strict=False))
    assert len(mine) > 400 / 20  # 오래 서 있지 않는다


def test_offline_dogs_play_where_they_were_and_run_to_the_owner_who_stops():
    director = field({A: (0, 0)})
    run(director, ALL, 0, 30)
    now = 30.0
    while now < 60:  # 친구들을 두고 멀리 뛰어간다
        director.move(A, (now, 0), now, is_auto=False)
        for play in director.tick(now, ALL):
            assert A not in play.dogs
            assert play.x < 12  # 따라오지 않고 있던 곳에서 논다
        now += 0.5
    [(_, play, _)] = [one for one in run(director, ALL, 60, 64) if A in one[2]][:1]
    assert abs(play.x - 59.5) < 3
    assert play.starts_at > 60 + IDLE  # 뛰어올 때까지 기다린다


def test_far_owners_play_apart():
    director = field({A: (0, 0), B: (NEAR + 10, 0)})
    assert all(not {A, B} <= set(dogs) for _, _, dogs in run(director, ALL, 0, 200))


def test_alone_dog_rolls_only_sometimes():
    director = field({A: (0, 0)})
    kinds = [play.kind for _, play, _ in run(director, [A], 0, 600)]
    assert set(kinds) == {"roll"}
    assert len(kinds) < 40


def test_ball_and_tug():
    director = field({A: (0, 0), B: (30, 0)})
    ball = director.throw(A, 1.0, 5, ALL)
    assert set(ball.dogs) == {A, C, D, E}  # 멀리 있는 B는 안 온다
    assert ball.yaw == 1.0
    assert director.throw(B, 1.0, 6, ALL) is None  # 공은 하나다
    rope = director.tug(A, 7, ALL)
    assert rope.dogs[0] == A
    assert len(rope.dogs) == 2
    assert field({A: (0, 0)}).tug(A, 5, [A]) is None


def test_late_visitor_is_told_how_long_ago_a_play_began():
    director = field({A: (0, 0), B: (1, 1)})
    [play] = director.tick(5, [A, B])
    [told] = director.running(8)
    assert told["ago"] == pytest.approx(8 - play.starts_at, abs=0.01)
    assert director.running(play.starts_at + SECONDS[play.kind]) == []


def test_dog_whose_owner_leaves_goes_back_to_playing_by_itself():
    director = field({A: (0, 0), B: (1, 1)})
    director.tick(IDLE, [A, B])
    director.go(B)
    assert director.plays == []
    assert any(B in dogs for _, _, dogs in run(director, [A, B], 4, 20))


def test_dog_that_left_the_walk_is_forgotten():
    director = field({A: (0, 0), B: (1, 1)})
    director.go(B)
    assert [stroll.dog for stroll in director.strolls()] == [B]
    director.tick(1, [A])
    assert director.strolls() == []


def test_every_dog_without_an_owner_is_in_one_place_and_stays_around_there():
    for seed in range(10):
        director = field({A: (0, 0), B: (20, 0)}, seed)
        first = director.stroll(0, ALL)
        assert {stroll.dog for stroll in first} == {C, D, E}
        assert all(0.8 < dist(stroll.spot, (0, 0)) < 2.2 for stroll in first)
        assert director.strolls() == first  # 늦게 들어온 사람에게도 같은 자리를 알린다
        now, homes = 0.0, {stroll.dog: stroll.spot for stroll in first}
        while now < 120:  # 두 보호자가 따로 뛰어다녀도 따라가지 않는다
            now += 0.5
            for dog, side in ((A, 1), (B, -1)):
                director.move(dog, (10 + side * now, 30), now, is_auto=False)
            for stroll in director.stroll(now, ALL):
                assert dist(stroll.spot, homes[stroll.dog]) < 2
                others = [one.spot for one in director.strolls() if one.dog != stroll.dog]
                assert all(dist(stroll.spot, other) > 0.45 for other in others)


@pytest.mark.parametrize("seed", range(20))
def test_dogs_walk_apart_after_playing_and_step_aside(seed):
    director = field({A: (0, 0)}, seed)
    run(director, ALL, 0, 60)
    for dog in ALL:
        director.quit(dog)
    director.stroll(61, ALL)
    before = {stroll.dog: stroll.spot for stroll in director.strolls()}
    assert all(dist(one, other) > 0.45 for one, other in combinations(before.values(), 2))
    director.move(A, before[B], 61, is_auto=False)
    aside = {stroll.dog: stroll.spot for stroll in director.stroll(61.5, ALL)}
    assert dist(aside[B], before[B]) > 0.45


def test_owner_who_has_not_moved_yet_does_not_have_a_second_dog():
    director = field({A: (0, 0)})
    director.stroll(0, [A, B])
    [play] = [one for one in director.tick(IDLE, [A, B])]
    assert B in play.dogs  # B의 보호자가 자리를 알릴 때까지는 스스로 다닌다
    director.move(B, (3, 3), 4, is_auto=True)
    assert director.plays == []
    assert director.strolls() == []
