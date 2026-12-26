"""What only happens online: photos in a bucket, and the page and the API at one address."""

import json

import boto3
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from moto import mock_aws

from smileos.api.site import serve_site
from smileos.core.config import Settings
from smileos.storage.objects import BucketObjectStore


@pytest.fixture
def bucket(monkeypatch):
    for name in ("AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY"):
        monkeypatch.setenv(name, "test")
    monkeypatch.setenv("AWS_DEFAULT_REGION", "ap-southeast-1")
    with mock_aws():
        s3 = boto3.client("s3")
        s3.create_bucket(Bucket="photos", CreateBucketConfiguration={"LocationConstraint": "ap-southeast-1"})
        yield s3


async def test_a_bucket_keeps_a_photo_and_forgets_all_of_a_scan(bucket):
    store = BucketObjectStore("photos")
    for key in ("scans/1/original.jpg", "scans/1/preview.jpg", "scans/12/original.jpg"):
        await store.put(key, key.encode())
    assert await store.get("scans/1/original.jpg") == b"scans/1/original.jpg"
    await store.delete_prefix("scans/1")
    left = [o["Key"] for o in bucket.list_objects_v2(Bucket="photos")["Contents"]]
    assert left == ["scans/12/original.jpg"]  # 12 starts with 1, and belongs to somebody else
    with pytest.raises(FileNotFoundError):
        await store.get("scans/1/original.jpg")
    await store.delete_prefix("scans/1")  # twice is fine


def test_photos_in_a_bucket_need_to_know_which():
    with pytest.raises(ValueError, match="PHOTOS_BUCKET"):
        Settings(env="test", photos_in="bucket")


@pytest.fixture
def site(tmp_path):
    (tmp_path / "assets").mkdir()
    (tmp_path / "index.html").write_text("the page")
    (tmp_path / "assets" / "net-1a2b.mjs").write_text("export {}")
    headers = [{"key": "Content-Security-Policy", "value": "default-src 'self'"}]
    (tmp_path / "vercel.json").write_text(json.dumps({"headers": [{"source": "/(.*)", "headers": headers}]}))
    (tmp_path.parent / "secret.txt").write_text("not for you")
    app = FastAPI()

    @app.get("/api/clinics")
    def clinics():
        return ["the api"]

    serve_site(app, tmp_path)
    return TestClient(app)


def test_the_page_and_the_api_share_an_address(site):
    assert site.get("/api/clinics").json() == ["the api"]
    for path in ("/", "/app/scans/123"):  # the page finds its own way from there
        page = site.get(path)
        assert page.text == "the page" and page.headers["cache-control"] == "no-cache"
        assert page.headers["content-security-policy"] == "default-src 'self'"
    script = site.get("/assets/net-1a2b.mjs")
    assert (
        script.headers["content-type"].startswith("text/javascript") and "immutable" in script.headers["cache-control"]
    )


def test_what_is_not_there_is_not_answered_with_the_page(site):
    assert site.get("/api/nothing").status_code == 404
    assert site.get("/assets/gone.js").status_code == 404


def test_nobody_gets_out_of_the_folder(site):
    for path in ("/../secret.txt", "/%2e%2e/secret.txt", "/assets/..%2f..%2fsecret.txt"):
        assert "not for you" not in site.get(path).text
    assert "vercel" not in site.get("/vercel.json").text
