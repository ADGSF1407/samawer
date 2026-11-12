"""Structured JSON request logging and Prometheus metrics exposition.

The metrics registry is process-local: with multiple gunicorn workers each
process reports its own counters, which Prometheus sums across targets. Labels
use route templates (never concrete identifiers) so cardinality stays bounded
and no user data can leak into logs or metrics.
"""

from __future__ import annotations

import json
import logging
import time

from flask import Flask, Response, g, request

LOGGER = logging.getLogger("samawer")

_UNMATCHED = "unmatched"

_counters: dict[tuple[str, str, str], int] = {}
_durations_count: dict[tuple[str, str], int] = {}
_durations_sum: dict[tuple[str, str], float] = {}


def _path_label() -> str:
    rule = request.url_rule
    if rule is None:
        return _UNMATCHED
    template = rule.rule
    if template.startswith("/<") and request.path.startswith("/api/"):
        return _UNMATCHED
    return template


def _record_request(method: str, path: str, status: str, duration_ms: float) -> None:
    counters_key = (method, path, status)
    _counters[counters_key] = _counters.get(counters_key, 0) + 1
    duration_key = (method, path)
    _durations_count[duration_key] = _durations_count.get(duration_key, 0) + 1
    _durations_sum[duration_key] = _durations_sum.get(duration_key, 0.0) + duration_ms


def render_metrics() -> str:
    lines = [
        "# TYPE samawer_http_requests_total counter",
    ]
    for (method, path, status), value in sorted(_counters.items()):
        lines.append(
            f'samawer_http_requests_total{{method="{method}",path="{path}",'
            f'status="{status}"}} {value}'
        )
    lines.append("# TYPE samawer_http_request_duration_seconds summary")
    for (method, path), count in sorted(_durations_count.items()):
        total = _durations_sum[(method, path)]
        lines.append(
            f'samawer_http_request_duration_seconds_count{{method="{method}",'
            f'path="{path}"}} {count}'
        )
        lines.append(
            f'samawer_http_request_duration_seconds_sum{{method="{method}",'
            f'path="{path}"}} {total:.6f}'
        )
    return "\n".join(lines) + "\n"


def _json_log(method: str, path: str, status: int, duration_ms: float) -> None:
    LOGGER.info(
        json.dumps(
            {
                "event": "http_request",
                "method": method,
                "path": path,
                "status": status,
                "duration_ms": round(duration_ms, 3),
            }
        ),
        extra={"event": "http_request"},
    )


def init_observability(app: Flask) -> None:
    app.logger.setLevel(logging.INFO)
    handler = logging.StreamHandler()
    handler.setFormatter(logging.Formatter("%(message)s"))
    if not app.logger.handlers:
        app.logger.addHandler(handler)

    @app.before_request
    def _start_timer():
        g._samawer_start = time.perf_counter()

    @app.after_request
    def _observe(response):
        duration_ms = (time.perf_counter() - getattr(g, "_samawer_start", None)) * 1000
        method = request.method
        path = _path_label()
        status = str(response.status_code)
        _record_request(method, path, status, duration_ms)
        _json_log(method, path, response.status_code, duration_ms)
        return response

    @app.get("/metrics")
    def metrics() -> Response:
        return Response(render_metrics(), content_type="text/plain; version=0.0.4")
