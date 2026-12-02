"""Index the store catalog once, right now. (The API also does this by itself every minute.)

    python ingest.py
"""
from fastembed import TextEmbedding

import config
from index import Index, connect


def main():
    index = Index(connect(), TextEmbedding(config.MODEL))
    changed = index.sync()
    where = "Qdrant Cloud" if config.QDRANT_URL else str(config.LOCAL_QDRANT)
    print(f"{len(index.now.products)} products in '{config.COLLECTION}' at {where} ({changed} changed)")


if __name__ == "__main__":
    main()
