import json

import pymupdf
from fastapi.testclient import TestClient


def test_renders_only_the_requested_local_pdf_page(monkeypatch, tmp_path):
    monkeypatch.setenv("RAG_DEMO_DB_PATH", str(tmp_path / "demo.sqlite3"))
    (tmp_path / "demo.sqlite3").touch()
    from app import main
    from app.corpus import CorpusStore

    uploads = tmp_path / "uploads"
    uploads.mkdir()
    name = "原始手册.pdf"
    with pymupdf.open() as pdf:
        pdf.new_page(width=100, height=110)
        pdf.new_page(width=120, height=130)
        pdf.save(uploads / name)
    (tmp_path / "documents.json").write_text(json.dumps([{"id": "DOC-TEST", "name": name, "storage": "uploads"}]))
    monkeypatch.setattr(main, "corpus", CorpusStore(tmp_path))
    monkeypatch.setattr(main, "UPLOADS_DIR", uploads)
    client = TestClient(main.app)
    response = client.get("/api/source-page", params={"document_id": "DOC-TEST", "name": name, "page": 2})
    assert response.status_code == 200
    assert response.headers["content-type"] == "image/png"
    assert pymupdf.Pixmap(response.content).width > 150
    assert client.get("/api/source-page", params={"name": name, "page": 3}).status_code == 404
    assert client.get("/api/source-page", params={"document_id": "DOC-TEST", "name": "另一份.pdf", "page": 1}).status_code == 404
    assert client.get("/api/source-page", params={"name": "../原始手册.pdf", "page": 1}).status_code == 404
