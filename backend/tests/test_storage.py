"""진짜 S3에는 연결하지 않는다. 요청과 응답은 botocore의 Stubber가 대신한다."""

from io import BytesIO
from urllib.parse import parse_qs, urlparse

import pytest
from botocore.stub import ANY, Stubber
from fastapi import HTTPException
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.core import storage
from app.core.config import Settings, settings
from app.core.images import Image
from app.main import app

PHOTO = Image(b"\xff\xd8\xffphoto", "jpg")


@pytest.fixture
def s3(monkeypatch, tmp_path):
    monkeypatch.setattr(storage, "UPLOAD_DIR", tmp_path)
    monkeypatch.setattr(settings, "s3_bucket", "test-bucket")
    monkeypatch.setattr(settings, "s3_region", "ap-northeast-2")
    monkeypatch.setenv("AWS_ACCESS_KEY_ID", "test-id")
    monkeypatch.setenv("AWS_SECRET_ACCESS_KEY", "test-secret")
    monkeypatch.delenv("AWS_SESSION_TOKEN", raising=False)
    storage._s3.cache_clear()
    with Stubber(storage._s3()) as stub:
        yield stub
        stub.assert_no_pending_responses()
    storage._s3.cache_clear()


def test_photo_goes_to_s3_with_its_type(s3, tmp_path):
    sent = {"Bucket": "test-bucket", "Key": ANY, "Body": PHOTO.data, "ContentType": "image/jpeg"}
    s3.add_response("put_object", {}, sent)
    key = storage.save_image("products/abc", PHOTO)
    assert key.startswith("products/abc/")
    assert key.endswith(".jpg")
    s3.add_response("delete_object", {}, {"Bucket": "test-bucket", "Key": key})
    storage.delete_image(key)
    assert list(tmp_path.iterdir()) == []  # 이 컴퓨터에는 남기지 않는다


def test_s3_url_opens_only_for_a_while(s3):
    url = urlparse(storage.image_url("pets/abc/a.jpg"))
    assert url.netloc == "test-bucket.s3.ap-northeast-2.amazonaws.com"
    assert url.path == "/pets/abc/a.jpg"
    query = parse_qs(url.query)
    assert query["X-Amz-Expires"] == ["900"]
    assert "X-Amz-Signature" in query
    assert "test-secret" not in url.query


def test_s3_failure_is_503_and_hides_details(s3, caplog):
    s3.add_client_error("put_object", "AccessDenied", "arn:aws:iam::1234:user/secret")
    s3.add_response("delete_object", {})  # 저장됐는데 응답만 실패했을 수 있어 지워 본다
    with pytest.raises(HTTPException) as error:
        storage.save_image("pets/abc", PHOTO)
    assert error.value.status_code == 503
    assert "AccessDenied" in caplog.text
    assert "secret" not in caplog.text + error.value.detail


def test_failed_delete_is_only_logged(s3, caplog):
    s3.add_client_error("delete_object", "SlowDown")
    storage.delete_image("pets/abc/a.jpg")
    assert "pets/abc/a.jpg" in caplog.text


def test_local_files_cannot_escape_the_folder(tmp_path, monkeypatch):
    folder = tmp_path / "uploads"
    (folder / "pets").mkdir(parents=True)
    (tmp_path / "secret.jpg").write_bytes(b"secret")
    (folder / "pets" / "a.jpg").write_bytes(b"photo")
    (folder / "pets" / "a.txt").write_bytes(b"text")
    monkeypatch.setattr(storage, "UPLOAD_DIR", folder)
    monkeypatch.setattr(settings, "s3_bucket", "")
    monkeypatch.setattr(settings, "cookie_secure", False)
    client = TestClient(app)
    assert client.get("/api/files/pets/a.jpg").content == b"photo"
    for path in ["pets/a.txt", "pets/none.jpg", "..%2Fsecret.jpg", "pets%2F..%2F..%2Fsecret.jpg",
                 "pets%5C..%5C..%5Csecret.jpg", "C:%2Fsecret.jpg"]:  # fmt: skip
        assert client.get(f"/api/files/{path}").status_code == 404
    monkeypatch.setattr(settings, "s3_bucket", "test-bucket")
    assert client.get("/api/files/pets/a.jpg").status_code == 404


def test_production_starts_without_bucket():
    production = Settings(cookie_secure=True, jwt_secret_key="x" * 32, s3_bucket="", s3_region="")
    assert production.s3_bucket == ""


def test_bucket_and_region_go_together():
    with pytest.raises(ValidationError, match="S3_REGION"):
        Settings(s3_bucket="test-bucket", s3_region="")


def test_load_reads_the_type_from_the_content(s3):
    webp = b"RIFF\x00\x00\x00\x00WEBPVP8 photo"  # 이름은 .jpg인데 내용은 WebP인 상품 사진이 많다
    asked = {"Bucket": "test-bucket", "Key": "products/abc.jpg"}
    s3.add_response("get_object", {"Body": BytesIO(webp)}, asked)
    assert storage.load_image("products/abc.jpg") == Image(webp, "webp")
    s3.add_response("get_object", {"Body": BytesIO(b"not a photo")}, asked)
    assert storage.load_image("products/abc.jpg") is None
    s3.add_client_error("get_object", "NoSuchKey", expected_params=asked)
    assert storage.load_image("products/abc.jpg") is None


def test_load_stays_inside_the_folder(monkeypatch, tmp_path):
    monkeypatch.setattr(storage, "UPLOAD_DIR", tmp_path / "uploads")
    monkeypatch.setattr(settings, "s3_bucket", "")
    (tmp_path / "secret.jpg").write_bytes(PHOTO.data)
    key = storage.save_image("clothes/abc", PHOTO)
    assert storage.load_image(key) == PHOTO
    assert storage.load_image("../secret.jpg") is None
    assert storage.load_image("clothes/abc/none.jpg") is None
