import pytest

from app.place_sync.match import PlaceIndex, classify, compare


def license_row(kind="grooming", **values):
    return (
        dict(
            source="mois",
            licenseType=kind,
            managementNo="001",
            name="콩이",
            address="서울 길 1",
            phone="0212345678",
            latitude=37.5,
            longitude=127.0,
            status="active",
            payloadHash="a",
            sourceUpdatedAt="2026-12-31T00:00:00+09:00",
        )
        | values
    )


def place(key="original", **values):
    return (
        dict(
            sourceKey=key,
            isActive=True,
            name="콩이",
            address="서울 길 1",
            phone="02-1234-5678",
            latitude=37.5,
            longitude=127.0,
            categories=["grooming"],
        )
        | values
    )


def snapshot(*rows):
    return {
        "licenses": [
            *rows,
            license_row("hospital", name="병원", address="", phone=None, latitude=None),
            license_row("boarding", name="호텔", address="", phone=None, latitude=None),
        ],
        "counts": {"grooming": len(rows), "boarding": 1, "hospital": 1},
    }


def test_confirmed_mapping_and_masked_address():
    index = PlaceIndex([place(licenses=[license_row(matchStatus="matched")])])
    row = license_row(name="새 상호", address="서울 **", phone=None, latitude=None, longitude=None)
    result = classify(index, row, None)
    assert result["sourceKey"] == "original"
    assert result["changes"] == {"name": {"before": "콩이", "after": "새 상호"}}


@pytest.mark.parametrize(
    ("changes", "expected"),
    [
        ({}, "unchanged"),
        ({"status": "closed"}, "status_review"),
        ({"status": "suspended"}, "status_review"),
        ({"status": "unknown"}, "status_review"),
        ({"latitude": 36}, "identity_review"),
        ({"name": "다른 상호", "phone": None}, "unlinked"),
        ({"phone": "0299999999"}, "change_candidate"),
        ({"sourceUpdatedAt": "2025-01-01T00:00:00+09:00"}, "stale_review"),
    ],
)
def test_conservative_candidates(changes, expected):
    row = license_row(**changes)
    result = classify(PlaceIndex([place()]), row, license_row())
    assert result["action"] == expected


def test_ambiguous_hidden_and_managed_places():
    row = license_row()
    hidden = place("hidden", isActive=False)
    index = PlaceIndex([hidden, place("demo", isDemo=True), place("seller", storeId="1")])
    assert classify(index, row, None)["action"] == "hidden_review"
    result = classify(PlaceIndex([hidden, place()]), row, None)
    assert result["action"] == "ambiguous" and result["sourceKey"] is None


def test_conflicting_keys_fail():
    link = license_row(matchStatus="matched")
    with pytest.raises(ValueError, match="연결 중복"):
        PlaceIndex([place(licenses=[link]), place("second", licenses=[link])])
    with pytest.raises(ValueError, match="중복"):
        compare([], snapshot(link, link), snapshot(link))


def test_missing_is_not_closed_and_new_is_not_matched():
    old = license_row(matchStatus="matched")
    new = license_row(managementNo="002", name="신규", phone=None, address="타 지역")
    result = compare([place(licenses=[old])], snapshot(new), snapshot(old))
    assert result["deltaCounts"] == {"added": 1, "missing": 1, "unchanged": 2}
    assert result["licenseCounts"]["missing_review"] == 1
    assert result["licenseCounts"]["new_candidate"] == 1
    assert result["placeCounts"] == {"review": 1}


def test_old_link_absent_from_both_snapshots_is_not_a_new_loss():
    link = license_row(managementNo="old", matchStatus="matched")
    data = snapshot(license_row())
    result = compare([place(licenses=[link])], data, data)
    assert result["deltaCounts"] == {"unchanged": 3, "not_observed": 1}
    assert result["placeCounts"] == {"review": 1}


def test_boarding_closure_does_not_close_hospital():
    hospital = place(categories=["hospital"])
    result = classify(PlaceIndex([hospital]), license_row("boarding", status="closed"), None)
    assert result["action"] == "category_review" and result["sourceKey"] is None


def test_partial_closure_needs_review():
    links = [license_row(k, matchStatus="matched") for k in ("grooming", "boarding")]
    shop = place(licenses=links, categories=["grooming", "hotel"])
    old = snapshot(links[0])
    old["licenses"][2] = links[1]
    current = snapshot(links[0])
    current["licenses"][2] = links[1] | {"status": "closed"}
    result = compare([shop], current, old)
    assert result["placeCounts"] == {"review": 1}
    assert result["deltaCounts"]["status_changed"] == 1
    assert result["licenseCounts"]["unchanged"] == 1
    assert shop["isActive"]


def test_format_only_and_unusable_phone_are_not_changes():
    result = classify(PlaceIndex([place()]), license_row(name="콩 이", phone="00000000"), None)
    assert result["action"] == "unchanged"


def test_excluded_mapping_is_not_reactivated():
    index = PlaceIndex([place(licenses=[license_row(matchStatus="excluded")])])
    assert classify(index, license_row(), None)["action"] == "excluded"


def test_conflicting_details_for_two_licenses():
    links = [license_row(kind, matchStatus="matched") for kind in ("grooming", "boarding")]
    shop = place(licenses=links, categories=["grooming", "hotel"])
    data = snapshot(links[0] | {"name": "첫 상호"})
    data["licenses"][2] = links[1] | {"name": "다른 상호"}
    assert compare([shop], data, data)["placeCounts"] == {"review": 1}


def test_incomplete_snapshot_fails():
    data = snapshot(license_row())
    data["counts"]["hospital"] = 2
    with pytest.raises(ValueError, match="건수"):
        compare([], data, data)
