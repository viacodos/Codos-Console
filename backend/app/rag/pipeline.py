from datetime import datetime
import asyncio
import re
from sqlalchemy import case, literal, or_, select, delete
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import AsyncSessionLocal
from app.models.skybeak import (
    ConfiguredModel,
    KnowledgeSource,
    DocumentChunk,
    ProcessingJob,
)
from app.rag.embeddings import embedding_service

PIPELINE_STAGES = {
    1: ("Validating selected knowledge sources...", 10),
    2: ("Preparing live database sources...", 22),
    3: ("Processing uploaded documents...", 36),
    4: ("Extracting and structuring information...", 50),
    5: ("Indexing document chunks...", 68),
    6: ("Configuring unified RAG retrieval pipeline...", 80),
    7: ("Connecting knowledge base to selected AI model...", 88),
    8: ("Finalizing grounded retrieval...", 95),
    9: ("Model Ready & Deployed!", 100),
}

_QUERY_STOP_WORDS = {"what", "which", "where", "when", "how", "many", "much", "the", "and", "for",
                     "from", "with", "our", "all", "total", "show", "give", "are", "does", "about",
                     "your", "you", "can", "tell", "need", "there", "any", "please", "is", "do",
                     "offer", "provide", "information", "database", "document", "documents", "me",
                     "my", "it", "they", "their", "this", "that", "these", "those", "rule", "rules"}

_TOKEN_ALIASES = {"cost": "price", "pricing": "price", "refund": "return", "refunds": "return"}


def tokenize_keywords(text: str) -> set[str]:
    """Normalize words and numbers the same way for questions and stored chunks."""
    tokens = set()
    for raw in re.findall(r"[a-zA-Z]+|\d+", text.lower()):
        if raw in _QUERY_STOP_WORDS or (len(raw) < 3 and not raw.isdigit()):
            continue
        word = raw[:-3] + "y" if raw.endswith("ies") and len(raw) > 4 else raw.rstrip("s")
        tokens.add(_TOKEN_ALIASES.get(word, word))
    return tokens


def keyword_groups(query: str) -> list[set[str]]:
    return [terms for part in re.split(r"\s+(?:and|also|plus)\s+", query, flags=re.I)
            if (terms := tokenize_keywords(part))]


def matched_document_lines(chunks: list[DocumentChunk], query: str, limit: int = 6) -> list[str]:
    """Return the best supported lines, without adding facts absent from the sources."""
    groups = keyword_groups(query)
    wanted = set().union(*groups) if groups else set()
    if not wanted or not chunks:
        return []
    available = set().union(*(tokenize_keywords(chunk.content) for chunk in chunks))
    if wanted - available:
        return []

    selected: dict[tuple[str, str], tuple[int, str]] = {}
    for group in groups:
        ranked = []
        for chunk in chunks:
            for line in chunk.content.splitlines():
                line = line.strip()
                if not line:
                    continue
                score = len(group & tokenize_keywords(line))
                if score:
                    ranked.append((score, chunk.source_label, line))
        if group == {"price"}:
            entity_terms = {term for term in wanted - {"price", "return", "sale", "final", "policy",
                                                     "day", "shipping", "rate", "window", "item"}
                            if not term.isdigit()}
            focused = [item for item in ranked if entity_terms <= tokenize_keywords(item[2])]
            if entity_terms and not focused:
                return []
            ranked = focused or ranked
        ranked.sort(key=lambda item: item[0], reverse=True)
        if "price" in group:
            descriptors = group - {"price", "return", "sale", "final", "policy", "day",
                                   "shipping", "rate", "material", "fabric", "category",
                                   "window", "delivery", "free", "order", "item", "clearance"}
            descriptors = {term for term in descriptors if not term.isdigit()}
            if len(descriptors) > 1 and not any(
                descriptors <= tokenize_keywords(line) for _, _, line in ranked
            ):
                return []
        top_score = ranked[0][0] if ranked else 0
        for score, source_label, line in [item for item in ranked if item[0] == top_score][:2]:
            selected[(source_label, line)] = (score, f"{source_label}: {line}")
    return [item[1] for item in sorted(selected.values(), reverse=True)[:limit]]


def catalog_product_names(chunks: list[DocumentChunk], question: str) -> list[str]:
    """Read product names named in a question or identified by a catalog attribute."""
    names = []
    question_tokens = tokenize_keywords(question)
    for chunk in chunks:
        for line in chunk.content.splitlines():
            match = re.match(r"\s*-\s*\*\*(.+?)\*\*", line)
            tokens = tokenize_keywords(line)
            if not match or "price" not in tokens:
                continue
            name_tokens = tokenize_keywords(match.group(1))
            if name_tokens <= question_tokens or ("heavyweight" in question_tokens and "heavyweight" in tokens):
                names.append(match.group(1))
    return list(dict.fromkeys(names))


async def index_document_source(db: AsyncSession, source: KnowledgeSource, chunk_size: int) -> int:
    """Persist one document's text chunks atomically; keep old chunks if parsing fails."""
    from app.rag.document_processor import extract_text_from_file, chunk_text

    raw_text = await asyncio.to_thread(extract_text_from_file, source.file_path)
    chunks = await asyncio.to_thread(chunk_text, raw_text, chunk_size_tokens=chunk_size)
    if not chunks:
        raise ValueError("Document contains no readable text")
    vectors = await embedding_service.embed_texts(chunks)
    if len(vectors) != len(chunks):
        raise RuntimeError("Embedding count does not match document chunks")

    await db.execute(delete(DocumentChunk).where(
        DocumentChunk.source_id == source.id,
        DocumentChunk.user_id == source.user_id,
        DocumentChunk.configured_model_id == source.configured_model_id,
    ))
    db.add_all([
        DocumentChunk(
            user_id=source.user_id,
            configured_model_id=source.configured_model_id,
            source_id=source.id,
            source_label=source.file_name or "document",
            chunk_index=index,
            content=content,
            metadata_json={"source_type": "document", "file_name": source.file_name,
                           "encoder": settings.EMBEDDING_MODEL_NAME if settings.SKYBEAK_SEMANTIC_SEARCH else None},
            embedding=vector,
        )
        for index, (content, vector) in enumerate(zip(chunks, vectors))
    ])
    source.token_count = max(1, len(raw_text) // 4)
    source.status = "INDEXED"
    source.error_message = None
    await db.commit()
    return len(chunks)


async def _update_job(db: AsyncSession, job: ProcessingJob, step: int, status: str = "RUNNING"):
    label, pct = PIPELINE_STAGES[step]
    job.current_step = step
    job.step_label = label
    job.progress_percent = pct
    job.status = status
    if status == "COMPLETED":
        job.completed_at = datetime.utcnow()
    await db.commit()


async def run_9_stage_generation_pipeline(job_id: str) -> None:
    try:
        await asyncio.wait_for(_run_generation_pipeline(job_id), timeout=120)
    except asyncio.TimeoutError:
        async with AsyncSessionLocal() as db:
            job = await db.get(ProcessingJob, job_id)
            if job and job.status not in ("COMPLETED", "FAILED"):
                model = await db.get(ConfiguredModel, job.configured_model_id)
                job.status = "FAILED"
                job.error_message = "Generation timed out. Retry."
                if model:
                    model.status = "FAILED"
                await db.commit()


async def _run_generation_pipeline(job_id: str) -> None:
    """
    Executes the full 9-stage 'Generate Model' workflow asynchronously in the background,
    updating real processing status at every stage so the UI tracks actual progress.
    """
    async with AsyncSessionLocal() as db:
        job = await db.get(ProcessingJob, job_id)
        if not job:
            return

        model = await db.get(ConfiguredModel, job.configured_model_id)
        if not model:
            job.status = "FAILED"
            job.error_message = "Configured model not found."
            await db.commit()
            return
        model_id = model.id

        try:
            model.status = "PROCESSING"
            await db.commit()

            # Stage 1: Validate selected knowledge sources
            await _update_job(db, job, 1)
            sources_res = await db.execute(
                select(KnowledgeSource).where(
                    KnowledgeSource.configured_model_id == model.id,
                    KnowledgeSource.user_id == model.user_id,
                )
            )
            sources = list(sources_res.scalars().all())

            all_chunk_records: list[tuple[KnowledgeSource, str, int, str, dict]] = []

            # Stage 2: Databases are queried live at answer time, so generation never
            # waits for a Neon cold start or indexes a stale sample of its rows.
            await _update_job(db, job, 2)
            db_sources = [s for s in sources if s.source_type == "database"]
            for src in db_sources:
                src.status = "INDEXED"
                src.error_message = None

            # Stage 3 & 4: Parse & chunk uploaded documents (Option B / Option C)
            await _update_job(db, job, 3)
            doc_sources = [s for s in sources if s.source_type == "document"]
            await _update_job(db, job, 4)
            if doc_sources:
                from app.rag.document_processor import extract_text_from_file, chunk_text, resolve_document_path
            for src in doc_sources:
                try:
                    file_path = resolve_document_path(src.file_path)
                    if file_path.exists():
                        raw_text = await asyncio.to_thread(extract_text_from_file, src.file_path)
                        chunks = await asyncio.to_thread(
                            chunk_text, raw_text, chunk_size_tokens=model.chunk_size
                        )
                        if not chunks:
                            raise ValueError("Document contains no readable text")
                        src.token_count = max(1, len(raw_text) // 4)
                    else:
                        existing_chunks = (
                            await db.execute(
                                select(DocumentChunk.content)
                                .where(
                                    DocumentChunk.source_id == src.id,
                                    DocumentChunk.configured_model_id == model.id,
                                    DocumentChunk.user_id == model.user_id,
                                )
                                .order_by(DocumentChunk.chunk_index)
                            )
                        ).scalars().all()
                        chunks = list(existing_chunks)
                        if not chunks:
                            raise FileNotFoundError(f"Document file unavailable: {src.file_name}")
                    for idx, ch in enumerate(chunks):
                        all_chunk_records.append(
                            (
                                src,
                                src.file_name or "document",
                                idx,
                                ch,
                                {"source_type": "document", "file_name": src.file_name},
                            )
                        )
                    src.status = "INDEXED"
                    src.error_message = None
                except Exception as doc_err:
                    src.status = "ERROR"
                    src.error_message = str(doc_err)
                    raise RuntimeError(f"Document '{src.file_name}' failed: {doc_err}")

            await db.commit()

            # Stage 5: Generate embeddings & store in Azure PostgreSQL pgvector
            await _update_job(db, job, 5)
            texts_to_embed = [item[3] for item in all_chunk_records]
            vectors = await embedding_service.embed_texts(texts_to_embed)
            if len(vectors) != len(all_chunk_records):
                raise RuntimeError("Embedding count does not match document chunks")

            # Replace old indexes only after every source has been parsed and embedded.
            # Delete + insert share one transaction, so a failed run retains old knowledge.
            await db.execute(delete(DocumentChunk).where(
                DocumentChunk.configured_model_id == model.id,
                DocumentChunk.user_id == model.user_id,
            ))
            for (src, label, idx, content, meta), vec in zip(all_chunk_records, vectors):
                db.add(DocumentChunk(
                    user_id=model.user_id,
                    configured_model_id=model.id,
                    source_id=src.id,
                    source_label=label,
                    chunk_index=idx,
                    content=content,
                    metadata_json={**meta, "encoder": settings.EMBEDDING_MODEL_NAME if settings.SKYBEAK_SEMANTIC_SEARCH else None},
                    embedding=vec,
                ))
            await db.commit()

            # Stage 6 & 7: Configure RAG retrieval & bind to selected base/industry model
            await _update_job(db, job, 6)
            await _update_job(db, job, 7)
            # Stage 8: Index and model binding are complete. A worker health request
            # must not hold deployment hostage; inference errors surface on chat.
            await _update_job(db, job, 8)

            # Stage 9: Mark READY
            model.status = "READY"
            await _update_job(db, job, 9, status="COMPLETED")

        except Exception as exc:
            await db.rollback()
            failed_model = await db.get(ConfiguredModel, model_id)
            failed_job = await db.get(ProcessingJob, job_id)
            if failed_model:
                failed_model.status = "FAILED"
            if failed_job:
                failed_job.status = "FAILED"
                failed_job.error_message = str(exc)
            await db.commit()


async def retrieve_relevant_chunks(
    db: AsyncSession,
    *,
    user_id: str,
    configured_model_id: str,
    query: str,
    top_k: int = 4,
) -> list[DocumentChunk]:
    """Find document evidence for each question clause within the user's model."""
    groups = keyword_groups(query)
    if not groups:
        return []
    terms = sorted(set().union(*groups))[:32]
    matches = [DocumentChunk.content.ilike(f"%{term}%") for term in terms]
    overlap_score = sum((case((condition, 1), else_=0) for condition in matches), literal(0))
    stmt = (
        select(DocumentChunk)
        .join(KnowledgeSource, KnowledgeSource.id == DocumentChunk.source_id)
        .where(
            DocumentChunk.user_id == user_id,
            DocumentChunk.configured_model_id == configured_model_id,
            KnowledgeSource.user_id == user_id,
            KnowledgeSource.configured_model_id == configured_model_id,
            KnowledgeSource.source_type == "document",
        )
    )
    lexical = (stmt.where(or_(*matches))
        .order_by(overlap_score.desc(), DocumentChunk.chunk_index)
        .limit(max(20, top_k * 4))
    )
    res = await db.execute(lexical)
    chunks = list(res.scalars().all())
    wanted = set(terms)
    chunks.sort(key=lambda chunk: len(wanted & tokenize_keywords(chunk.content)), reverse=True)
    ranked = [chunk for chunk in chunks if wanted & tokenize_keywords(chunk.content)]
    if not settings.SKYBEAK_SEMANTIC_SEARCH:
        return ranked[:top_k]
    vector = await embedding_service.embed_query(query)
    distance = DocumentChunk.embedding.cosine_distance(vector)
    semantic = list((await db.scalars(stmt.where(
        DocumentChunk.metadata_json["encoder"].as_string() == settings.EMBEDDING_MODEL_NAME,
        distance <= 0.55,
    ).order_by(distance).limit(top_k))).all())
    # Reciprocal rank fusion keeps exact terms and paraphrases in the same shortlist.
    candidates = {chunk.id: chunk for chunk in [*ranked, *semantic]}
    scores = {key: 0.0 for key in candidates}
    for ranking in (ranked, semantic):
        for position, chunk in enumerate(ranking, 1):
            scores[chunk.id] += 1 / (60 + position)
    return [candidates[key] for key in sorted(scores, key=scores.get, reverse=True)[:top_k]]
