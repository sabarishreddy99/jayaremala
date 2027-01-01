# Patch and Debian release pinned so a rebuild gets the same interpreter.
# Bump deliberately, like the dependency lock below.
FROM python:3.11.18-slim-trixie

WORKDIR /app

# requirements.txt is the hashed lock compiled from pyproject.toml (the command
# that regenerates it is in its header). Install exactly that, then the project
# itself with --no-deps, and let `pip check` fail the build if pyproject.toml
# declares anything the lock does not satisfy.
COPY requirements.txt .
RUN pip install --no-cache-dir --require-hashes -r requirements.txt

COPY pyproject.toml .
RUN pip install --no-cache-dir --no-deps -e . && pip check

# Pre-download the embedding model during build so startup warmup is fast.
# Baked into the image layer — no network call needed at container startup.
# Update the model string here whenever EMBED_MODEL in rag/store.py changes.
RUN python -c "from fastembed import TextEmbedding; list(TextEmbedding('BAAI/bge-base-en-v1.5').embed(['warmup']))"

COPY src ./src
COPY data ./data

EXPOSE 8000

CMD ["python", "-m", "uvicorn", "app.main:app", "--app-dir", "src", "--host", "0.0.0.0", "--port", "8000"]
