"""C7 – chuẩn hóa nguồn, gán thiết bị/nguồn theo phiên, job cửa sổ đọc >= 90 ngày, snapshot thay thế, seed dùng khách giả."""
from datetime import datetime, timedelta, timezone

import mongomock
import pandas as pd
from bson import ObjectId

from analytics.sessions import build_sessions, normalize_source
from analytics import run as run_mod
from analytics.config import docker_host_uri
from analytics.seed_demo import generate_synthetic_events


def test_normalize_source():
    assert normalize_source("https://www.google.com/search?q=ao") == "google"
    assert normalize_source("www.google.com.vn") == "google"
    assert normalize_source("l.facebook.com") == "facebook"
    assert normalize_source("facebook") == "facebook"
    assert normalize_source("zalo.me") == "zalo"
    assert normalize_source("") == "direct"
    assert normalize_source(None) == "direct"
    assert normalize_source("https://bing.com") == "other"


def test_device_source_per_session_from_first_client_event():
    t0 = datetime(2026, 11, 1, 3, 0, tzinfo=timezone.utc)
    df = pd.DataFrame([
        {"ts": t0, "anonymousId": "a1", "sessionId": "s1", "name": "page_view",
         "context": {"device": "mobile", "area": "buyer"}, "props": {"referrer": "https://www.google.com/"}},
        {"ts": t0 + timedelta(minutes=1), "anonymousId": "a1", "sessionId": "s1", "name": "product_view",
         "context": {"device": "desktop", "area": "buyer"}, "props": {}},
        {"ts": t0 + timedelta(minutes=5), "anonymousId": "a1", "sessionId": "s1", "name": "payment_success",
         "context": {"device": "other", "area": "server"}, "props": {}},
    ])
    s = build_sessions(df)
    assert set(s["device"]) == {"mobile"}
    assert set(s["source"]) == {"google"}


def test_window_jobs_read_90_days_and_snapshots_replace(monkeypatch):
    calls = []
    real_read = run_mod.read_events_df

    def spy(read_db, since, until, include_synthetic=None):
        calls.append(since)
        return real_read(read_db, since, until, include_synthetic=include_synthetic)

    monkeypatch.setattr(run_mod, "read_events_df", spy)
    db = mongomock.MongoClient()["c7"]
    until = datetime.now(timezone.utc)
    # dòng cũ trong collection ảnh chụp phải biến mất sau lần chạy
    db["analytics_related_products"].insert_one({"productId": "stale", "related": []})
    run_mod.run_jobs(db, db, ["related_products"], until - timedelta(days=2), until)
    assert calls and calls[-1] <= until - timedelta(days=89)
    assert db["analytics_related_products"].count_documents({"productId": "stale"}) == 0

    calls.clear()
    run_mod.run_jobs(db, db, ["daily_metrics"], until - timedelta(days=2), until)
    assert calls[-1] >= until - timedelta(days=3)


def test_seed_demo_never_uses_real_users():
    db = mongomock.MongoClient()["c7seed"]
    real = ObjectId()
    db["users"].insert_one({"_id": real, "role": "Khách hàng"})
    generate_synthetic_events(db, db, days=2, sessions_per_day=20, seed=1)
    assert db["analytics_events"].count_documents({"userId": real}) == 0
    assert db["analytics_events"].count_documents({"userId": str(real)}) == 0


def test_docker_host_uri(monkeypatch):
    monkeypatch.setenv("ANALYTICS_DOCKER_MONGO_HOST", "host.docker.internal")
    assert docker_host_uri("mongodb://localhost:27017/haihand") == "mongodb://host.docker.internal:27017/haihand"
    assert docker_host_uri("mongodb://u:p@127.0.0.1/haihand") == "mongodb://u:p@host.docker.internal/haihand"
    assert docker_host_uri("mongodb+srv://x.mongodb.net/db") == "mongodb+srv://x.mongodb.net/db"
