from types import SimpleNamespace

from app import worker


class FakeConnection:
    def __init__(self, acquire=True):
        self.acquire = acquire
        self.statements = []
        self.closed = False

    def execute(self, statement, params):
        self.statements.append((str(statement), params))
        return SimpleNamespace(scalar=lambda: self.acquire)

    def __enter__(self):
        return self

    def __exit__(self, *_):
        self.closed = True


class FakeSession:
    def __init__(self, bind, **_):
        self.bind = bind

    def __enter__(self):
        return self

    def __exit__(self, *_):
        return False


def test_one_shot_sync_locks_and_releases_postgres_connection(monkeypatch):
    conn = FakeConnection()
    monkeypatch.setattr(worker, "engine", SimpleNamespace(dialect=SimpleNamespace(name="postgresql"), connect=lambda: conn))
    monkeypatch.setattr(worker, "Session", FakeSession)
    monkeypatch.setattr(worker, "sync_all", lambda _db: {"source": {"ok": True, "new": 2}})

    worker.one_pass()

    assert len(conn.statements) == 2
    assert "pg_try_advisory_lock" in conn.statements[0][0]
    assert "pg_advisory_unlock" in conn.statements[1][0]
    assert conn.closed


def test_one_shot_sync_skips_when_another_worker_holds_lock(monkeypatch):
    conn = FakeConnection(acquire=False)
    monkeypatch.setattr(worker, "engine", SimpleNamespace(dialect=SimpleNamespace(name="postgresql"), connect=lambda: conn))
    monkeypatch.setattr(worker, "Session", lambda **_: (_ for _ in ()).throw(AssertionError("session should not open")))
    monkeypatch.setattr(worker, "sync_all", lambda _db: (_ for _ in ()).throw(AssertionError("sync should not run")))

    worker.one_pass()

    assert len(conn.statements) == 1
    assert conn.closed
