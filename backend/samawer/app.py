"""Flask application factory for the SamaWér API."""

from __future__ import annotations

from pathlib import Path

from flask import Flask, abort, jsonify, request, send_from_directory

from samawer import db
from samawer.config import DIST_DIR, default_config
from samawer.observability import init_observability
from samawer.routes.audit import bp as audit_bp
from samawer.routes.auth import bp as auth_bp
from samawer.routes.health import bp as health_bp
from samawer.routes.records import bp as records_bp
from samawer.routes.shares import bp as shares_bp
from samawer.security import ApiError, error_response


def create_app(config: dict | None = None) -> Flask:
    app = Flask(__name__)
    app.config.from_mapping(default_config())
    if config:
        app.config.update(config)

    Path(app.config["DATABASE"]).parent.mkdir(parents=True, exist_ok=True)
    db.init_app(app)

    app.register_blueprint(health_bp)
    app.register_blueprint(auth_bp)
    app.register_blueprint(records_bp)
    app.register_blueprint(shares_bp)
    app.register_blueprint(audit_bp)

    init_observability(app)

    @app.errorhandler(ApiError)
    def handle_api_error(error: ApiError):
        return error_response(error)

    @app.errorhandler(404)
    def not_found(_error):
        if _is_api(request.path):
            return (
                jsonify({"error": {"code": "not_found", "message": "Ressource introuvable."}}),
                404,
            )
        return _spa("index.html")

    @app.errorhandler(500)
    def server_error(error):
        app.logger.error("Unhandled error: %s", error)
        if _is_api(request.path):
            return (
                jsonify(
                    {"error": {"code": "internal_error", "message": "Une erreur est survenue."}}
                ),
                500,
            )
        return _spa("index.html", status=500)

    @app.after_request
    def security_headers(response):
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "no-referrer"
        response.headers["Permissions-Policy"] = "camera=(self), microphone=(), geolocation=()"
        response.headers["Content-Security-Policy"] = (
            "default-src 'self'; base-uri 'self'; object-src 'none'; "
            "frame-ancestors 'none'; img-src 'self' data:; "
            "style-src 'self' 'unsafe-inline'; script-src 'self'; "
            "connect-src 'self'; form-action 'self'"
        )
        hsts_seconds = int(app.config.get("HSTS_SECONDS") or 0)
        if hsts_seconds > 0:
            response.headers["Strict-Transport-Security"] = (
                f"max-age={hsts_seconds}; includeSubDomains"
            )
        return response

    @app.get("/")
    def index():
        return _spa("index.html")

    @app.get("/<path:path>")
    def spa(path: str):
        if _is_api(path):
            abort(404)
        if path.startswith("assets/") and (DIST_DIR / path).is_file():
            return send_from_directory(DIST_DIR, path)
        if (DIST_DIR / path).is_file():
            return send_from_directory(DIST_DIR, path)
        return _spa("index.html")

    return app


def _is_api(path: str) -> bool:
    path = path.lstrip("/")
    return path.startswith("api/") or path == "health"


def _spa(filename: str, status: int = 200):
    if not DIST_DIR.is_dir():
        return (
            jsonify(
                {
                    "error": {
                        "code": "frontend_missing",
                        "message": "Frontend non construit (npm run build).",
                    }
                }
            ),
            503,
        )
    return send_from_directory(DIST_DIR, filename), status


if __name__ == "__main__":
    create_app().run(debug=True, port=5001)
