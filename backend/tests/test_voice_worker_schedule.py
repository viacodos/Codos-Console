import os
from types import SimpleNamespace
import unittest
from unittest.mock import AsyncMock, patch

os.environ.setdefault("DATABASE_URL", "postgresql://test:test@127.0.0.1:5432/test")
os.environ.setdefault("DB_CREDENTIAL_ENCRYPTION_KEY", "MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=")


class VoiceWorkerScheduleTests(unittest.IsolatedAsyncioTestCase):
    async def test_run_once_processes_bounded_messages_and_jobs(self):
        from app import voice_worker

        with (
            patch.object(voice_worker, "schedule", new=AsyncMock()) as mock_schedule,
            patch.object(
                voice_worker,
                "process_message",
                new=AsyncMock(side_effect=[True, True, False, True, False]),
            ) as mock_message,
            patch.object(
                voice_worker,
                "run_job",
                new=AsyncMock(side_effect=[True, True, False]),
            ) as mock_job,
            patch.object(voice_worker.settings, "VAPI_PRIVATE_API_KEY", "test-key"),
        ):
            summary = await voice_worker.run_once(max_messages=5, max_jobs=5)

        mock_schedule.assert_awaited_once()
        self.assertEqual(mock_job.await_count, 3)
        self.assertEqual(mock_message.await_count, 5)
        self.assertEqual(
            summary,
            {
                "messages_processed": 3,
                "jobs_processed": 2,
                "vapi_configured": True,
            },
        )

    async def test_run_once_skips_jobs_when_vapi_key_missing(self):
        from app import voice_worker

        with (
            patch.object(voice_worker, "schedule", new=AsyncMock()) as mock_schedule,
            patch.object(
                voice_worker,
                "process_message",
                new=AsyncMock(side_effect=[True, False]),
            ) as mock_message,
            patch.object(voice_worker, "run_job", new=AsyncMock()) as mock_job,
            patch.object(voice_worker.settings, "VAPI_PRIVATE_API_KEY", None),
        ):
            summary = await voice_worker.run_once(max_messages=5, max_jobs=5)

        mock_schedule.assert_awaited_once()
        mock_message.assert_awaited()
        mock_job.assert_not_awaited()
        self.assertEqual(
            summary,
            {
                "messages_processed": 1,
                "jobs_processed": 0,
                "vapi_configured": False,
            },
        )

    async def test_reconcile_voice_invokes_run_once(self):
        from app import voice_schedule, voice_worker

        metadata = SimpleNamespace(
            name="voice-worker.reconcile",
            execution_id="exec_1",
            scheduled_at="2026-12-29T00:00:00Z",
        )
        expected = {
            "messages_processed": 0,
            "jobs_processed": 1,
            "vapi_configured": True,
        }
        with patch.object(voice_worker, "run_once", new=AsyncMock(return_value=expected)) as mock_run_once:
            await voice_schedule.reconcile_voice(metadata)

        mock_run_once.assert_awaited_once()
