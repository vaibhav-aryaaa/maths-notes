import os
import sys

# Configure test environment
os.environ["APP_SECRET"] = "test-secret"
os.environ["ENV"] = "dev"
os.environ["DATABASE_URL"] = ""

# Ensure backend root is in python path
sys.path.insert(0, os.path.abspath(os.path.dirname(os.path.dirname(__file__))))

import pytest
from fastapi.testclient import TestClient

from auth import get_current_user
from db import init_db
from main import app

# Override get_current_user for testing
current_test_user = "test-user-1"


def override_get_current_user():
    return current_test_user


app.dependency_overrides[get_current_user] = override_get_current_user

client = TestClient(app)
AUTH_HEADERS = {"X-App-Key": "test-secret", "Authorization": "Bearer test-token"}


@pytest.fixture(autouse=True)
def setup_database():
    init_db()
    yield


def test_folder_crud_and_isolation():
    global current_test_user
    current_test_user = "user-alice"

    # 1. Create Folder
    res = client.post("/folders", json={"name": "Algebra Notes"}, headers=AUTH_HEADERS)
    assert res.status_code == 200
    folder_data = res.json()
    assert folder_data["name"] == "Algebra Notes"
    assert folder_data["user_id"] == "user-alice"
    folder_id = folder_data["id"]

    # 2. List Folders
    res = client.get("/folders", headers=AUTH_HEADERS)
    assert res.status_code == 200
    folders = res.json()
    assert len(folders) >= 1
    assert any(f["id"] == folder_id and f["name"] == "Algebra Notes" for f in folders)

    # 3. Rename Folder
    res = client.patch(f"/folders/{folder_id}", json={"name": "Advanced Algebra"}, headers=AUTH_HEADERS)
    assert res.status_code == 200
    assert res.json()["name"] == "Advanced Algebra"

    # 4. User Isolation: Another user (Bob) cannot see or rename Alice's folder
    current_test_user = "user-bob"
    res = client.get("/folders", headers=AUTH_HEADERS)
    assert res.status_code == 200
    assert all(f["id"] != folder_id for f in res.json())

    res = client.patch(f"/folders/{folder_id}", json={"name": "Hacked"}, headers=AUTH_HEADERS)
    assert res.status_code == 404

    res = client.delete(f"/folders/{folder_id}", headers=AUTH_HEADERS)
    assert res.status_code == 404

    # 5. Switch back to Alice and delete folder
    current_test_user = "user-alice"
    res = client.delete(f"/folders/{folder_id}", headers=AUTH_HEADERS)
    assert res.status_code == 200
    assert res.json()["status"] == "success"

    # Verify folder is no longer listed (soft deleted)
    res = client.get("/folders", headers=AUTH_HEADERS)
    assert all(f["id"] != folder_id for f in res.json())


def test_canvas_crud_and_metadata_lightweight():
    global current_test_user
    current_test_user = "user-charlie"

    # 1. Create Folder
    f_res = client.post("/folders", json={"name": "Calculus"}, headers=AUTH_HEADERS)
    assert f_res.status_code == 200
    folder_id = f_res.json()["id"]

    # 2. Create Canvas inside Folder with heavy element content
    heavy_elements = [{"id": f"stroke-{i}", "points": [{"x": i, "y": i * 2}]} for i in range(100)]
    c_res = client.post(
        "/canvases",
        json={
            "name": "Derivatives Lecture 1",
            "folder_id": folder_id,
            "thumbnail": "data:image/png;base64,mockthumb",
            "elements": heavy_elements,
        },
        headers=AUTH_HEADERS,
    )
    assert c_res.status_code == 200
    canvas_data = c_res.json()
    canvas_id = canvas_data["id"]
    assert canvas_data["name"] == "Derivatives Lecture 1"
    assert canvas_data["folder_id"] == folder_id
    assert canvas_data["elements"] == heavy_elements

    # 3. GET /canvases (List Metadata Only) - Must NEVER return `elements`
    list_res = client.get("/canvases", headers=AUTH_HEADERS)
    assert list_res.status_code == 200
    metadata_list = list_res.json()
    assert len(metadata_list) >= 1
    target = next((c for c in metadata_list if c["id"] == canvas_id), None)
    assert target is not None
    assert target["name"] == "Derivatives Lecture 1"
    assert "thumbnail" not in target  # 75C: thumbnails excluded from list
    assert target["has_thumbnail"] is True
    assert target["thumbnail_version"] is not None
    assert "elements" not in target  # Critical acceptance criterion: lightweight metadata only!

    # 4. GET /canvases/{id} - Must return full content including elements
    detail_res = client.get(f"/canvases/{canvas_id}", headers=AUTH_HEADERS)
    assert detail_res.status_code == 200
    detail = detail_res.json()
    assert detail["id"] == canvas_id
    assert detail["elements"] == heavy_elements

    # 5. PATCH /canvases/{id} (Rename & Update thumbnail)
    patch_res = client.patch(
        f"/canvases/{canvas_id}",
        json={"name": "Derivatives & Integrals", "thumbnail": "data:image/png;base64,newthumb"},
        headers=AUTH_HEADERS,
    )
    assert patch_res.status_code == 200
    assert patch_res.json()["name"] == "Derivatives & Integrals"
    assert patch_res.json()["thumbnail"] == "data:image/png;base64,newthumb"

    # 6. DELETE /canvases/{id} (Soft Delete)
    del_res = client.delete(f"/canvases/{canvas_id}", headers=AUTH_HEADERS)
    assert del_res.status_code == 200

    # Verify it is no longer listed or accessible
    assert all(c["id"] != canvas_id for c in client.get("/canvases", headers=AUTH_HEADERS).json())
    assert client.get(f"/canvases/{canvas_id}", headers=AUTH_HEADERS).status_code == 404


def test_delete_folder_orphans_notebooks_to_root():
    global current_test_user
    current_test_user = "user-david"

    # 1. Create Folder
    f_res = client.post("/folders", json={"name": "Physics"}, headers=AUTH_HEADERS)
    folder_id = f_res.json()["id"]

    # 2. Create 2 Canvases inside that folder
    c1 = client.post(
        "/canvases", json={"name": "Kinematics", "folder_id": folder_id, "elements": [{"id": 1}]}, headers=AUTH_HEADERS
    ).json()
    c2 = client.post(
        "/canvases",
        json={"name": "Thermodynamics", "folder_id": folder_id, "elements": [{"id": 2}]},
        headers=AUTH_HEADERS,
    ).json()

    assert c1["folder_id"] == folder_id
    assert c2["folder_id"] == folder_id

    # 3. Delete the folder
    del_f_res = client.delete(f"/folders/{folder_id}", headers=AUTH_HEADERS)
    assert del_f_res.status_code == 200

    # 4. Folder is soft-deleted
    assert all(f["id"] != folder_id for f in client.get("/folders", headers=AUTH_HEADERS).json())

    # 5. Canvases still exist and their folder_id is now NULL (orphaned to root), elements preserved!
    detail_c1 = client.get(f"/canvases/{c1['id']}", headers=AUTH_HEADERS).json()
    detail_c2 = client.get(f"/canvases/{c2['id']}", headers=AUTH_HEADERS).json()

    assert detail_c1["folder_id"] is None
    assert detail_c1["elements"] == [{"id": 1}]
    assert detail_c2["folder_id"] is None
    assert detail_c2["elements"] == [{"id": 2}]


def test_security_auth_and_invalid_folder():
    global current_test_user
    current_test_user = "user-eve"

    # Bad App Key
    bad_headers = {"X-App-Key": "wrong-secret", "Authorization": "Bearer token"}
    assert client.post("/folders", json={"name": "Test"}, headers=bad_headers).status_code == 401
    assert client.get("/folders", headers=bad_headers).status_code == 401
    assert client.post("/canvases", json={"name": "Test"}, headers=bad_headers).status_code == 401
    assert client.get("/canvases", headers=bad_headers).status_code == 401

    # Attempt to assign canvas to non-existent folder
    invalid_res = client.post(
        "/canvases", json={"name": "Test", "folder_id": "00000000-0000-0000-0000-000000000000"}, headers=AUTH_HEADERS
    )
    assert invalid_res.status_code == 404


def test_trash_and_restore_flow():
    global current_test_user
    current_test_user = "user-frank"

    # 1. Create Folder and Canvas
    f_res = client.post("/folders", json={"name": "Trash Test Folder"}, headers=AUTH_HEADERS)
    folder_id = f_res.json()["id"]

    c_res = client.post(
        "/canvases", json={"name": "Trash Test Canvas", "folder_id": folder_id, "elements": []}, headers=AUTH_HEADERS
    )
    canvas_id = c_res.json()["id"]

    # 2. Delete both
    assert client.delete(f"/canvases/{canvas_id}", headers=AUTH_HEADERS).status_code == 200
    assert client.delete(f"/folders/{folder_id}", headers=AUTH_HEADERS).status_code == 200

    # 3. Check Trash listing
    trash_res = client.get("/canvases/trash", headers=AUTH_HEADERS)
    assert trash_res.status_code == 200
    trash_data = trash_res.json()
    assert any(c["id"] == canvas_id for c in trash_data["canvases"])
    assert any(f["id"] == folder_id for f in trash_data["folders"])

    # 4. Restore Canvas
    restore_c = client.post(f"/canvases/{canvas_id}/restore", headers=AUTH_HEADERS)
    assert restore_c.status_code == 200
    assert client.get(f"/canvases/{canvas_id}", headers=AUTH_HEADERS).status_code == 200

    # 5. Restore Folder
    restore_f = client.post(f"/folders/{folder_id}/restore", headers=AUTH_HEADERS)
    assert restore_f.status_code == 200
    assert any(f["id"] == folder_id for f in client.get("/folders", headers=AUTH_HEADERS).json())

    # 6. Delete again and permanently purge
    client.delete(f"/canvases/{canvas_id}", headers=AUTH_HEADERS)
    client.delete(f"/folders/{folder_id}", headers=AUTH_HEADERS)

    perm_c = client.delete(f"/canvases/{canvas_id}/permanent", headers=AUTH_HEADERS)
    assert perm_c.status_code == 200
    perm_f = client.delete(f"/folders/{folder_id}/permanent", headers=AUTH_HEADERS)
    assert perm_f.status_code == 200

    # Verify not even in trash
    empty_trash = client.get("/canvases/trash", headers=AUTH_HEADERS).json()
    assert all(c["id"] != canvas_id for c in empty_trash["canvases"])
    assert all(f["id"] != folder_id for f in empty_trash["folders"])


def test_canvas_patch_elements_sync():
    global current_test_user
    current_test_user = "user-sync-test"

    # 1. Create Canvas
    c_res = client.post(
        "/canvases",
        json={"name": "Sync Notebook", "elements": [{"id": "s-1", "kind": "stroke"}]},
        headers=AUTH_HEADERS,
    )
    assert c_res.status_code == 200
    canvas = c_res.json()
    canvas_id = canvas["id"]
    initial_updated_at = canvas["updated_at"]
    assert canvas["elements"] == [{"id": "s-1", "kind": "stroke"}]

    # 2. Patch with updated elements
    updated_elements = [
        {"id": "s-1", "kind": "stroke"},
        {"id": "s-2", "kind": "stroke", "color": "#ff0000", "points": [{"x": 10, "y": 20}]},
        {"id": "t-1", "kind": "text", "text": "Euler formula", "x": 100, "y": 150},
    ]
    patch_res = client.patch(
        f"/canvases/{canvas_id}",
        json={"elements": updated_elements},
        headers=AUTH_HEADERS,
    )
    assert patch_res.status_code == 200
    updated_canvas = patch_res.json()
    assert updated_canvas["elements"] == updated_elements
    assert updated_canvas["updated_at"] >= initial_updated_at

    # 3. Verify GET /canvases/{id} reflects new synced content
    detail_res = client.get(f"/canvases/{canvas_id}", headers=AUTH_HEADERS)
    assert detail_res.status_code == 200
    assert detail_res.json()["elements"] == updated_elements


def test_init_db_idempotent_and_backfills_content_updated_at():
    import sqlite3

    from db import DB_PATH

    # Running init_db() multiple times must succeed cleanly
    init_db()
    init_db()

    # Simulate an older row with NULL content_updated_at and verify backfill
    conn = sqlite3.connect(DB_PATH)
    conn.execute(
        "INSERT OR REPLACE INTO canvases (id, user_id, folder_id, name, elements, updated_at, created_at, content_updated_at) "
        "VALUES (?, ?, ?, ?, ?, ?, ?, NULL)",
        ("backfill-test-1", "user-backfill", None, "Old Note", "[]", "2026-01-01T00:00:00+00:00", "2026-01-01T00:00:00+00:00"),
    )
    conn.commit()
    conn.close()

    init_db()

    conn = sqlite3.connect(DB_PATH)
    row = conn.execute(
        "SELECT content_updated_at, updated_at FROM canvases WHERE id = ?",
        ("backfill-test-1",),
    ).fetchone()
    conn.close()
    assert row is not None
    assert row[0] == row[1] == "2026-01-01T00:00:00+00:00"


def test_content_updated_at_semantics():
    import time

    global current_test_user
    current_test_user = "user-content-ts"

    f_res = client.post("/folders", json={"name": "TS Folder"}, headers=AUTH_HEADERS)
    assert f_res.status_code == 200
    folder_id = f_res.json()["id"]

    c_res = client.post(
        "/canvases",
        json={"name": "TS Note", "folder_id": folder_id, "elements": []},
        headers=AUTH_HEADERS,
    )
    assert c_res.status_code == 200
    canvas = c_res.json()
    canvas_id = canvas["id"]
    initial_content_ts = canvas["content_updated_at"]
    assert initial_content_ts is not None

    time.sleep(0.02)

    # Move to root: updated_at bumps, content_updated_at stays unchanged
    move_res = client.patch(f"/canvases/{canvas_id}", json={"folder_id": None}, headers=AUTH_HEADERS)
    assert move_res.status_code == 200
    moved = move_res.json()
    assert moved["content_updated_at"] == initial_content_ts
    assert moved["updated_at"] > initial_content_ts

    # Move back into folder, then delete folder (moves canvas to root)
    assert client.patch(f"/canvases/{canvas_id}", json={"folder_id": folder_id}, headers=AUTH_HEADERS).status_code == 200
    time.sleep(0.02)
    assert client.delete(f"/folders/{folder_id}", headers=AUTH_HEADERS).status_code == 200
    after_folder_del = client.get(f"/canvases/{canvas_id}", headers=AUTH_HEADERS).json()
    assert after_folder_del["content_updated_at"] == initial_content_ts

    # Soft delete and restore: content_updated_at stays unchanged
    assert client.delete(f"/canvases/{canvas_id}", headers=AUTH_HEADERS).status_code == 200
    time.sleep(0.02)
    assert client.post(f"/canvases/{canvas_id}/restore", headers=AUTH_HEADERS).status_code == 200
    after_restore = client.get(f"/canvases/{canvas_id}", headers=AUTH_HEADERS).json()
    assert after_restore["content_updated_at"] == initial_content_ts

    # Rename updates content_updated_at
    time.sleep(0.02)
    rename_res = client.patch(f"/canvases/{canvas_id}", json={"name": "Renamed Note"}, headers=AUTH_HEADERS)
    assert rename_res.status_code == 200
    ts_after_rename = rename_res.json()["content_updated_at"]
    assert ts_after_rename > initial_content_ts

    # Elements update bumps content_updated_at
    time.sleep(0.02)
    elem_res = client.patch(
        f"/canvases/{canvas_id}",
        json={"elements": [{"id": "s1", "kind": "stroke"}]},
        headers=AUTH_HEADERS,
    )
    assert elem_res.status_code == 200
    ts_after_elem = elem_res.json()["content_updated_at"]
    assert ts_after_elem > ts_after_rename

    # Thumbnail update bumps content_updated_at
    time.sleep(0.02)
    thumb_res = client.patch(
        f"/canvases/{canvas_id}",
        json={"thumbnail": "data:image/png;base64,abc"},
        headers=AUTH_HEADERS,
    )
    assert thumb_res.status_code == 200
    assert thumb_res.json()["content_updated_at"] > ts_after_elem


def test_is_favorite_migration_toggle_and_ownership():
    import sqlite3
    import time

    from db import DB_PATH

    init_db()
    conn = sqlite3.connect(DB_PATH)
    cols = [r[1] for r in conn.execute("PRAGMA table_info(canvases)").fetchall()]
    conn.close()
    assert "is_favorite" in cols

    global current_test_user
    current_test_user = "user-fav-owner"

    c_res = client.post("/canvases", json={"name": "Fav Note", "elements": []}, headers=AUTH_HEADERS)
    assert c_res.status_code == 200
    canvas = c_res.json()
    canvas_id = canvas["id"]
    assert canvas["is_favorite"] is False
    initial_content_ts = canvas["content_updated_at"]

    time.sleep(0.02)
    fav_res = client.patch(f"/canvases/{canvas_id}", json={"is_favorite": True}, headers=AUTH_HEADERS)
    assert fav_res.status_code == 200
    assert fav_res.json()["is_favorite"] is True
    assert fav_res.json()["content_updated_at"] == initial_content_ts

    list_res = client.get("/canvases", headers=AUTH_HEADERS)
    assert list_res.status_code == 200
    matched = [c for c in list_res.json() if c["id"] == canvas_id]
    assert len(matched) == 1
    assert matched[0]["is_favorite"] is True

    # Ownership check: another user gets 404
    current_test_user = "user-fav-intruder"
    intruder_res = client.patch(f"/canvases/{canvas_id}", json={"is_favorite": False}, headers=AUTH_HEADERS)
    assert intruder_res.status_code == 404

    # Owner can un-favorite
    current_test_user = "user-fav-owner"
    unfav_res = client.patch(f"/canvases/{canvas_id}", json={"is_favorite": False}, headers=AUTH_HEADERS)
    assert unfav_res.status_code == 200
    assert unfav_res.json()["is_favorite"] is False


def test_canvas_thumbnail_endpoint_and_etag():
    import base64

    global current_test_user
    current_test_user = "user-thumb-owner"

    png_bytes = b"\x89PNG\r\n\x1a\nfake-png-body"
    data_url = "data:image/png;base64," + base64.b64encode(png_bytes).decode()

    # Canvas with thumbnail
    c_with = client.post(
        "/canvases",
        json={"name": "With Thumb", "thumbnail": data_url, "elements": []},
        headers=AUTH_HEADERS,
    )
    assert c_with.status_code == 200
    cid = c_with.json()["id"]

    # Canvas without thumbnail
    c_without = client.post(
        "/canvases",
        json={"name": "No Thumb", "elements": []},
        headers=AUTH_HEADERS,
    )
    assert c_without.status_code == 200
    cid_no_thumb = c_without.json()["id"]

    # List metadata reflects has_thumbnail
    listed = {c["id"]: c for c in client.get("/canvases", headers=AUTH_HEADERS).json()}
    assert listed[cid]["has_thumbnail"] is True
    assert listed[cid_no_thumb]["has_thumbnail"] is False
    assert "thumbnail" not in listed[cid]

    # GET thumbnail returns decoded bytes + ETag + Cache-Control
    t_res = client.get(f"/canvases/{cid}/thumbnail", headers=AUTH_HEADERS)
    assert t_res.status_code == 200
    assert t_res.content == png_bytes
    assert t_res.headers["content-type"] == "image/png"
    assert "private, max-age=86400" in t_res.headers["cache-control"]
    etag = t_res.headers["etag"]
    assert etag

    # 304 Not Modified when If-None-Match matches
    t_304 = client.get(
        f"/canvases/{cid}/thumbnail",
        headers={**AUTH_HEADERS, "If-None-Match": etag},
    )
    assert t_304.status_code == 304

    # 404 when canvas has no thumbnail
    assert client.get(f"/canvases/{cid_no_thumb}/thumbnail", headers=AUTH_HEADERS).status_code == 404

    # 404 for another user
    current_test_user = "user-thumb-intruder"
    assert client.get(f"/canvases/{cid}/thumbnail", headers=AUTH_HEADERS).status_code == 404


def test_user_limits_and_trash_excluded(monkeypatch):
    import uuid

    import constants

    global current_test_user
    current_test_user = f"user-limits-{uuid.uuid4()}"

    monkeypatch.setattr(constants, "MAX_FOLDERS_PER_USER", 2)
    monkeypatch.setattr(constants, "MAX_NOTEBOOKS_PER_USER", 2)

    # Folder limit: 2 allowed, 3rd returns 409
    f1 = client.post("/folders", json={"name": "F1"}, headers=AUTH_HEADERS)
    f2 = client.post("/folders", json={"name": "F2"}, headers=AUTH_HEADERS)
    assert f1.status_code == 200
    assert f2.status_code == 200
    f3 = client.post("/folders", json={"name": "F3"}, headers=AUTH_HEADERS)
    assert f3.status_code == 409
    assert "limit of 2 folders" in f3.json()["detail"]

    # Soft-deleted folders do not count toward the limit
    assert client.delete(f"/folders/{f1.json()['id']}", headers=AUTH_HEADERS).status_code == 200
    f4 = client.post("/folders", json={"name": "F4"}, headers=AUTH_HEADERS)
    assert f4.status_code == 200

    # Notebook limit: 2 allowed, 3rd returns 409
    c1 = client.post("/canvases", json={"name": "C1", "elements": []}, headers=AUTH_HEADERS)
    c2 = client.post("/canvases", json={"name": "C2", "elements": []}, headers=AUTH_HEADERS)
    assert c1.status_code == 200
    assert c2.status_code == 200
    c3 = client.post("/canvases", json={"name": "C3", "elements": []}, headers=AUTH_HEADERS)
    assert c3.status_code == 409
    assert "limit of 2 notebooks" in c3.json()["detail"]

    # Soft-deleted notebooks do not count toward the limit
    assert client.delete(f"/canvases/{c1.json()['id']}", headers=AUTH_HEADERS).status_code == 200
    c4 = client.post("/canvases", json={"name": "C4", "elements": []}, headers=AUTH_HEADERS)
    assert c4.status_code == 200






