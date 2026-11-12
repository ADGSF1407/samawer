"""Tests for structured logging and Prometheus metrics."""

from __future__ import annotations

import json
import logging

import pytest

from samawer.app import create_app


@pytest.fixture()
def app(tmp_path):
    return create_app(
        {
            "TESTING": True,
            "DATABASE": str(tmp_path / "test.db"),
            "SECRET_KEY": "test-secret",
        }
    )


def test_request_logs_json_event(app, caplog):
    with app.app_context():
        pass

    with caplog.at_level(logging.INFO, logger="samawer"):
        client = app.test_client()
        client.get("/health")

    records = [
        r for r in caplog.records if getattr(r, "event", "") == "http_request"
    ]
    assert records, "expected one http_request log record"
    payload = json.loads(records[-1].getMessage())
    assert payload["method"] == "GET"
    assert payload["path"] == "/health"
    assert payload["status"] == 200
    assert isinstance(payload["duration_ms"], float)


def test_log_line_has_no_secrets(app, caplog):
    with caplog.at_level(logging.INFO, logger="samawer"):
        client = app.test_client()
        client.post("/api/auth/login", json={"phone": "+221759365903", "auth_hash": "x"})

    for record in caplog.records:
        text = record.getMessage()
        assert "+221759365903" not in text
        assert "auth_hash" not in text


def test_metrics_exposes_prometheus_format(app):
    client = app.test_client()
    client.get("/health")
    client.get("/health")
    client.get("/api/unknown")

    response = client.get("/metrics")
    assert response.status_code == 200
    assert "text/plain" in response.content_type
    body = response.get_data(as_text=True)
    assert "# TYPE samawer_http_requests_total counter" in body
    assert 'path="/health"' in body
    assert 'status="200"' in body


def test_metrics_uses_route_templates_not_ids(app):
    client = app.test_client()
    client.get("/api/unknown/deep/path")

    body = app.test_client().get("/metrics").get_data(as_text=True)
    assert "unmatched" in body
    assert "/api/unknown/deep/path" not in body


def test_metrics_counter_increases(app):
    client = app.test_client()
    before = app.test_client().get("/metrics").get_data(as_text=True)
    client.get("/health")
    after = app.test_client().get("/metrics").get_data(as_text=True)

    def _count(body: str) -> float:
        for line in body.splitlines():
            if line.startswith("samawer_http_requests_total") and 'path="/health"' in line:
                return float(line.rsplit(" ", 1)[1])
        return 0.0

    assert _count(after) == _count(before) + 1
