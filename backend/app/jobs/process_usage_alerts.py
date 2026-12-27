"""Scheduled backend command for Usage & Analytics low-balance alerts.

Run from backend/ directory:
  Every 15 minutes: python -m app.jobs.process_usage_alerts evaluate
  Every 1 minute:   python -m app.jobs.process_usage_alerts deliver
  Combined run:     python -m app.jobs.process_usage_alerts all
"""

import argparse
import asyncio
import json
import logging
import sys

from app.core.database import AsyncSessionLocal
from app.services.usage_alerts import evaluate_and_enqueue_batch, process_delivery_queue

logger = logging.getLogger("usage_alerts.job")


async def run_job(mode: str) -> dict:
    output: dict = {"mode": mode}
    if mode in ("evaluate", "all"):
        async with AsyncSessionLocal() as db:
            output["evaluate"] = await evaluate_and_enqueue_batch(db)
    if mode in ("deliver", "all"):
        output["deliver"] = await process_delivery_queue(AsyncSessionLocal)
    return output


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Process Usage & Analytics alerts and email queue.")
    parser.add_argument(
        "mode",
        nargs="?",
        default="all",
        choices=["evaluate", "deliver", "all"],
        help="Run evaluation, delivery queue, or both.",
    )
    args = parser.parse_args(argv)
    result = asyncio.run(run_job(args.mode))
    print(json.dumps(result))
    return 0


if __name__ == "__main__":
    sys.exit(main())
