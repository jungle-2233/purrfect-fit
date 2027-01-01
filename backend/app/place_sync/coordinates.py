"""공공데이터 비교본에서 사용한 EPSG:5174 → WGS84 근사 변환."""

from math import atan2, cos, degrees, hypot, isfinite, radians, sin, sqrt, tan

A = 6377397.155
F = 1 / 299.1528128
E2 = F * (2 - F)


def _meridian(t: float) -> float:
    return A * (
        (1 - E2 / 4 - 3 * E2**2 / 64 - 5 * E2**3 / 256) * t
        - (3 * E2 / 8 + 3 * E2**2 / 32 + 45 * E2**3 / 1024) * sin(2 * t)
        + (15 * E2**2 / 256 + 45 * E2**3 / 1024) * sin(4 * t)
        - 35 * E2**3 / 3072 * sin(6 * t)
    )


def coordinates(easting: str | None, northing: str | None) -> tuple[float, float] | None:
    """지도 비교용 (경도, 위도). 누락되거나 국내 범위 밖이면 검토 대상으로 남긴다."""
    if not easting or not northing:
        return None
    try:
        x, y = float(easting) - 200000, float(northing) - 500000
    except ValueError:
        return None
    if not isfinite(x) or not isfinite(y) or abs(x) > 500000 or abs(y) > 600000:
        return None

    # 중부원점 TM 역투영
    t = radians(38)
    distance = _meridian(t) + y
    for _ in range(5):
        t += (distance - _meridian(t)) / 6360000
    n = A / sqrt(1 - E2 * sin(t) ** 2)
    radius = n * (1 - E2) / (1 - E2 * sin(t) ** 2)
    tangent = tan(t) ** 2
    c = E2 * cos(t) ** 2 / (1 - E2)
    d = x / n
    lat = t - n * tan(t) / radius * (
        d**2 / 2
        - (5 + 3 * tangent + 10 * c - 4 * c * c - 9 * E2 / (1 - E2)) * d**4 / 24
        + (61 + 90 * tangent + 45 * tangent**2) * d**6 / 720
    )
    lon = radians(127.002890277778) + (
        d - (1 + 2 * tangent + c) * d**3 / 6 + (5 + 28 * tangent + 24 * tangent**2) * d**5 / 120
    ) / cos(t)

    # Bessel 지심 좌표를 WGS84로 변환
    n = A / sqrt(1 - E2 * sin(lat) ** 2)
    x, y, z = n * cos(lat) * cos(lon), n * cos(lat) * sin(lon), n * (1 - E2) * sin(lat)
    u, v, w = (radians(j / 3600) for j in (-1.162, 2.347, 1.592))
    scale = 1.000006342
    x, y, z = (
        -145.907 + scale * (x - w * y + v * z),
        505.034 + scale * (w * x + y - u * z),
        685.756 + scale * (-v * x + u * y + z),
    )
    lon = degrees(atan2(y, x))
    for _ in range(5):
        lat = atan2(
            z + 6378137 * 0.00669437999 * sin(lat) / sqrt(1 - 0.00669437999 * sin(lat) ** 2),
            hypot(x, y),
        )
    if 33 < degrees(lat) < 38.8 and 124 < lon < 132:
        return round(lon, 7), round(degrees(lat), 7)
    return None
