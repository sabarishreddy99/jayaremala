"""The hybrid retrieval recipe Avocado, Agent mode and MCP share.

Dense hits from the vector store and BM25 hits over the same corpus are fused
with Reciprocal Rank Fusion, the best `top_n` are kept, and one graph hop adds a
related document from the fused pool. Callers differ only in how they fetch the
dense hits (the chat stream adds HyDE and runs them async) and how many hits
they keep.
"""
from __future__ import annotations

from app.obs.trace import Trace
from app.rag import graph as rag_graph
from app.rag import store as rag_store

DENSE_PER_QUERY = 6
LEXICAL_HITS = 15


def fuse(dense: list[dict], lexical: list[dict], top_n: int, trace: Trace | None = None) -> list[dict]:
    """RRF over both hit lists, the top `top_n`, then one graph hop. Each step
    is a stage on `trace` (the /system waterfall shows them by name)."""
    trace = trace or Trace()
    with trace.span("rrf"):
        merged = rag_store.rrf_merge(dense, lexical, k=60, top_n=20)
    with trace.span("rerank"):
        top = merged[:top_n]
    with trace.span("graph"):
        extras = rag_graph.expand_context(
            retrieved_ids=[c["id"] for c in top],
            rrf_pool=merged,
            max_expansion=1,
        )
    return top + extras


def retrieve(queries: list[str], lexical_query: str, top_n: int) -> list[dict]:
    """Dense hits for every query and BM25 hits for `lexical_query`, fused."""
    dense = rag_store.query_batch(queries, n_per_query=DENSE_PER_QUERY)
    lexical = rag_store.bm25_query(lexical_query, n_results=LEXICAL_HITS)
    return fuse(dense, lexical, top_n)
