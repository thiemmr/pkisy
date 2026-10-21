"""Release safety checks without a Docker daemon or production credentials."""

import importlib.util
import json
from pathlib import Path
import subprocess

import pytest


ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("release_tool", ROOT / "scripts" / "release.py")
release = importlib.util.module_from_spec(spec)
spec.loader.exec_module(release)


@pytest.fixture
def deployment(tmp_path):
    (tmp_path / "deploy").mkdir()
    (tmp_path / "deploy" / "Caddyfile.release").write_text(
        (ROOT / "deploy" / "Caddyfile.release").read_text(), encoding="utf-8",
    )
    tool = release.Deployment(tmp_path, tmp_path / "test.env", "test-release")
    tool.config.parent.mkdir(parents=True)
    tool.config.write_text(tool.render("app"), encoding="utf-8")
    return tool


def test_prepare_refuses_live_slot_before_build_or_backup(deployment, monkeypatch):
    monkeypatch.setattr(deployment, "require_infrastructure", lambda: None)
    monkeypatch.setattr(deployment, "active", lambda: "app-blue")
    monkeypatch.setattr(deployment, "run", lambda *a, **kw: pytest.fail("must not run Docker"))
    with pytest.raises(release.ReleaseError, match="active"):
        deployment.prepare("app-blue", "v1")


def test_prepare_refuses_running_old_slot(deployment, monkeypatch):
    monkeypatch.setattr(deployment, "require_infrastructure", lambda: None)
    monkeypatch.setattr(deployment, "active", lambda: "app-green")
    monkeypatch.setattr(deployment, "running", lambda service: True)
    monkeypatch.setattr(deployment, "run", lambda *a, **kw: pytest.fail("must not replace old container"))
    with pytest.raises(release.ReleaseError, match="still running"):
        deployment.prepare("app-blue", "v1")


def test_failed_backup_cannot_start_candidate(deployment, monkeypatch):
    monkeypatch.setattr(deployment, "require_infrastructure", lambda: None)
    monkeypatch.setattr(deployment, "active", lambda: "app")
    monkeypatch.setattr(deployment, "running", lambda service: False)
    monkeypatch.setattr(deployment, "run", lambda *a, **kw: "")
    def config_only(*args, **kwargs):
        assert args == ("config", "--format", "json"), "candidate must not start"
        return json.dumps({"services": {"app": {"build": {"args": {
            "PUBLIC_SITE_URL": "https://www.piksy.party",
        }}}}})
    monkeypatch.setattr(deployment, "dc", config_only)

    def fail(version):
        raise release.ReleaseError("backup failed")

    monkeypatch.setattr(deployment, "backup", fail)
    with pytest.raises(release.ReleaseError, match="backup failed"):
        deployment.prepare("app-blue", "v1")


def test_unhealthy_candidate_does_not_change_route(deployment, monkeypatch):
    previous = deployment.config.read_text()
    monkeypatch.setattr(deployment, "active", lambda: "app")

    def unhealthy(service):
        raise release.ReleaseError("unhealthy")

    monkeypatch.setattr(deployment, "health", unhealthy)
    with pytest.raises(release.ReleaseError, match="unhealthy"):
        deployment.switch("app-blue")
    assert deployment.config.read_text() == previous
    assert not deployment.pending.exists()


def test_prepare_passes_only_public_origin_to_image_build(deployment, monkeypatch):
    commands = []
    monkeypatch.setattr(deployment, "require_infrastructure", lambda: None)
    monkeypatch.setattr(deployment, "active", lambda: "app")
    monkeypatch.setattr(deployment, "running", lambda service: False)
    monkeypatch.setattr(deployment, "backup", lambda version: None)
    monkeypatch.setattr(deployment, "health", lambda *a, **kw: None)
    monkeypatch.setattr(deployment, "copy_assets", lambda service: None)

    def run(command, **kwargs):
        commands.append(command)
        return ""

    def dc(*args, **kwargs):
        if args == ("config", "--format", "json"):
            return json.dumps({"services": {"app": {
                "build": {"args": {"PUBLIC_SITE_URL": "https://www.piksy.party"}},
                "environment": {"AI_API_KEY": "private-must-not-enter-build"},
            }}})
        assert args[0] == "up"
        return ""

    monkeypatch.setattr(deployment, "run", run)
    monkeypatch.setattr(deployment, "dc", dc)
    deployment.prepare("app-blue", "seo-v1")
    build = next(command for command in commands if command[:2] == ["docker", "build"])
    assert build == [
        "docker", "build", "--build-arg", "PUBLIC_SITE_URL=https://www.piksy.party",
        "--tag", "test-release-release:seo-v1", ".",
    ]


def test_failed_reload_restores_file_and_live_route(deployment, monkeypatch):
    previous = deployment.config.read_text()
    live = ["app"]
    reloads = []
    monkeypatch.setattr(deployment, "active", lambda: live[0])
    monkeypatch.setattr(deployment, "health", lambda service: None)
    monkeypatch.setattr(deployment, "copy_assets", lambda service: None)
    monkeypatch.setattr(deployment, "dc", lambda *a, **kw: '{"status":"ok"}')

    def reload_config():
        reloads.append(deployment.config.read_text())
        if len(reloads) == 1:
            # A timeout can occur after Caddy has actually accepted the new route.
            live[0] = "app-blue"
            raise subprocess.TimeoutExpired("caddy reload", 30)
        live[0] = "app"

    monkeypatch.setattr(deployment, "reload", reload_config)
    with pytest.raises(subprocess.TimeoutExpired):
        deployment.switch("app-blue")
    assert live[0] == "app"
    assert deployment.config.read_text() == previous
    assert len(reloads) == 2
    assert not deployment.pending.exists()


def test_interrupted_switch_recovers_previous_route(deployment, monkeypatch):
    previous = deployment.config.read_text()
    deployment.pending.write_text(json.dumps({"service": "app", "config": previous}))
    deployment.config.write_text(deployment.render("app-green"))
    monkeypatch.setattr(deployment, "reload", lambda: None)
    monkeypatch.setattr(deployment, "health", lambda service: None)
    monkeypatch.setattr(deployment, "active", lambda: "app")
    deployment.recover()
    assert deployment.config.read_text() == previous
    assert not deployment.pending.exists()


def test_failed_recovery_preserves_journal(deployment, monkeypatch):
    previous = deployment.config.read_text()
    deployment.pending.write_text(json.dumps({"service": "app", "config": previous}))
    monkeypatch.setattr(deployment, "reload", lambda: None)
    monkeypatch.setattr(deployment, "health", lambda service: None)
    monkeypatch.setattr(deployment, "active", lambda: "app-green")
    with pytest.raises(release.ReleaseError, match="Recovery"):
        deployment.recover()
    assert deployment.pending.exists()


def test_recovery_does_not_route_to_a_dead_previous_version(deployment, monkeypatch):
    previous = deployment.config.read_text()
    deployment.pending.write_text(json.dumps({"service": "app", "config": previous}))
    deployment.config.write_text(deployment.render("app-blue"))

    def unhealthy(service):
        raise release.ReleaseError("previous version is unhealthy")

    monkeypatch.setattr(deployment, "health", unhealthy)
    monkeypatch.setattr(deployment, "reload", lambda: pytest.fail("must not reload a dead upstream"))
    with pytest.raises(release.ReleaseError, match="unhealthy"):
        deployment.recover()
    assert "# piksy-upstream: app-blue" in deployment.config.read_text()
    assert deployment.pending.exists()


def test_switch_and_rollback_leave_containers_running(deployment, monkeypatch):
    live = ["app"]
    commands = []
    monkeypatch.setattr(deployment, "active", lambda: live[0])
    monkeypatch.setattr(deployment, "health", lambda service: None)
    monkeypatch.setattr(deployment, "copy_assets", lambda service: None)

    def dc(*args, **kwargs):
        commands.append(args)
        return '{"status":"ok"}'

    def reload_config():
        live[0] = deployment.config.read_text().splitlines()[0].split(": ")[1]

    monkeypatch.setattr(deployment, "dc", dc)
    monkeypatch.setattr(deployment, "reload", reload_config)
    deployment.switch("app-blue")
    assert live[0] == "app-blue"
    deployment.switch("app")
    assert live[0] == "app"
    assert all(command[0] == "exec" for command in commands)


def test_live_upstream_is_read_from_caddy_not_a_stale_file(deployment, monkeypatch):
    monkeypatch.setattr(deployment, "dc", lambda *a, **kw: json.dumps({
        "apps": {"http": {"servers": {"srv0": {"routes": [{"handle": [
            {"handler": "reverse_proxy", "upstreams": [{"dial": "app-green:8000"}]},
        ]}]}}}},
    }))
    assert deployment.active() == "app-green"
