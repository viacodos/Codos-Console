import asyncio
import hashlib
import math
from functools import lru_cache
from app.core.config import settings


def _hash_fallback_vector(text: str, dim: int) -> list[float]:
    """Deterministic normalized embedding fallback when sentence-transformers is absent."""
    vals: list[float] = []
    seed = text.encode("utf-8", errors="ignore")
    counter = 0
    while len(vals) < dim:
        digest = hashlib.sha256(seed + counter.to_bytes(4, "little")).digest()
        for i in range(0, len(digest), 2):
            if len(vals) >= dim:
                break
            raw = int.from_bytes(digest[i : i + 2], "little", signed=True)
            vals.append(raw / 32768.0)
        counter += 1
    norm = math.sqrt(sum(v * v for v in vals)) or 1.0
    return [v / norm for v in vals]


@lru_cache(maxsize=1)
def _encoder(model_name):
    from sentence_transformers import SentenceTransformer

    model = SentenceTransformer(model_name, local_files_only=True)
    if model.get_sentence_embedding_dimension() != settings.EMBEDDING_DIM:
        raise ValueError("Embedding model dimension does not match the database")
    return model


class EmbeddingService:
    """Fast local vectors for document storage; retrieval checks source text."""

    async def embed_texts(self, texts: list[str]) -> list[list[float]]:
        if not texts:
            return []
        if settings.SKYBEAK_SEMANTIC_SEARCH:
            def encode():
                return _encoder(settings.EMBEDDING_MODEL_NAME).encode(
                    texts, normalize_embeddings=True, show_progress_bar=False).tolist()
            return await asyncio.to_thread(encode)
        return await asyncio.to_thread(
            lambda: [_hash_fallback_vector(t, settings.EMBEDDING_DIM) for t in texts]
        )

    async def embed_query(self, query: str) -> list[float]:
        vectors = await self.embed_texts([query])
        return vectors[0]


embedding_service = EmbeddingService()
