"""Atomic sliding windows shared by ThumbsUp replicas."""
import hashlib
from uuid import uuid4

from fastapi import HTTPException
from redis import Redis
from redis.exceptions import RedisError

_WINDOW = """
local clock = redis.call('TIME')
local now = tonumber(clock[1]) * 1000 + math.floor(tonumber(clock[2]) / 1000)
local window = tonumber(ARGV[1])
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now - window)
local count = redis.call('ZCARD', KEYS[1])
local oldest = redis.call('ZRANGE', KEYS[1], 0, 0, 'WITHSCORES')
local wait = 0
if count > 0 then wait = math.ceil((tonumber(oldest[2]) + window - now) / 1000) end
if ARGV[2] == 'count' then return {count, wait} end
if count >= tonumber(ARGV[3]) then return {0, wait} end
redis.call('ZADD', KEYS[1], now, ARGV[4])
redis.call('PEXPIRE', KEYS[1], window)
return {1, 0}
"""


class SharedRateLimiter:
    def __init__(self, url):
        self.client = Redis.from_url(url, socket_timeout=3, socket_connect_timeout=3)
        self.window = self.client.register_script(_WINDOW)

    def _key(self, key):
        return "thumbsup:rate:" + hashlib.sha256(key.encode()).hexdigest()

    def _read(self, key, seconds, mode, limit=0):
        try:
            return self.window(keys=[self._key(key)], args=[seconds * 1000, mode, limit, uuid4().hex])
        except RedisError as exc:
            raise HTTPException(503, "Rate limit service unavailable") from exc

    def allow(self, key, limit, window_seconds=60):
        allowed, wait = self._read(key, window_seconds, "allow", limit)
        return bool(allowed), wait

    def count(self, key, window_seconds=60):
        count, wait = self._read(key, window_seconds, "count")
        return count, wait

    def clear(self, key):
        try:
            self.client.delete(self._key(key))
        except RedisError as exc:
            raise HTTPException(503, "Rate limit service unavailable") from exc
