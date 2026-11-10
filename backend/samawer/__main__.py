"""Development entry point: ``python -m samawer``."""

from __future__ import annotations

import os

from samawer import create_app


def main() -> None:
    app = create_app()
    app.run(
        host=os.environ.get("SAMAWER_HOST", "127.0.0.1"),
        port=int(os.environ.get("SAMAWER_PORT", "5001")),
        debug=os.environ.get("SAMAWER_DEBUG") == "1",
    )


if __name__ == "__main__":
    main()
