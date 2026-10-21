"""Cloud server blue/green publishing. Run with Python 3.10+ on Linux.

The database and Redis must already be running under compose.production.yaml.
This tool never stops application containers or restores database backups.
"""

import argparse
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time


SERVICES = {"app", "app-blue", "app-green"}


class ReleaseError(Exception):
    pass


class Deployment:
    def __init__(self, root, env_file, project):
        self.root = Path(root).resolve()
        self.runtime = self.root / ".release"
        self.config = self.runtime / "caddy" / "Caddyfile"
        self.pending = self.runtime / "switch.pending.json"
        self.project = project
        self.env = dict(os.environ, PIKSY_ENV_FILE=str(Path(env_file).resolve()))
        self.compose = [
            "docker", "compose", "--project-name", project,
            "--env-file", str(Path(env_file).resolve()),
            "-f", str(self.root / "compose.production.yaml"),
            "-f", str(self.root / "compose.release.yaml"),
        ]

    def run(self, args, *, capture=True, timeout=180, stdout=None):
        result = subprocess.run(
            args, cwd=self.root, env=self.env, check=True, text=True,
            stdout=stdout if stdout is not None else (subprocess.PIPE if capture else None),
            timeout=timeout,
        )
        return (result.stdout or "").strip()

    def dc(self, *args, **kwargs):
        return self.run([*self.compose, *args], **kwargs)

    def container(self, service):
        ids = self.dc("ps", "--all", "--quiet", service).split()
        if len(ids) > 1:
            raise ReleaseError(f"Expected one container for {service}, got {len(ids)}")
        return ids[0] if ids else None

    def running(self, service):
        cid = self.container(service)
        return bool(cid and self.run([
            "docker", "inspect", "--format", "{{.State.Running}}", cid,
        ]) == "true")

    def require_infrastructure(self):
        for service in ("postgres", "redis"):
            if not self.running(service):
                raise ReleaseError(
                    f"{service} is not running in project {self.project}. "
                    "Check --project and the existing deployment; no database will be created."
                )

    def health(self, service, wait=0):
        deadline = time.monotonic() + wait
        while True:
            try:
                result = self.dc(
                    "exec", "-T", service, "python", "-c",
                    "import sys, urllib.request\n"
                    "try:\n"
                    "    print(urllib.request.urlopen('http://127.0.0.1:8000/api/health', timeout=5).read().decode())\n"
                    "except Exception:\n"
                    "    sys.exit(1)\n",
                    timeout=15,
                )
                if json.loads(result).get("status") == "ok":
                    return
            except (subprocess.SubprocessError, ValueError):
                pass
            if time.monotonic() >= deadline:
                raise ReleaseError(f"{service} did not pass /api/health; traffic was not switched.")
            time.sleep(2)

    def active(self):
        config = json.loads(self.dc(
            "exec", "-T", "caddy", "wget", "-qO-",
            "http://127.0.0.1:2019/config/", timeout=15,
        ))
        targets = set()

        def walk(value):
            if isinstance(value, dict):
                if value.get("handler") == "reverse_proxy":
                    targets.update(up.get("dial") for up in value.get("upstreams", []))
                for child in value.values():
                    walk(child)
            elif isinstance(value, list):
                for child in value:
                    walk(child)

        walk(config)
        if len(targets) != 1:
            raise ReleaseError("Cannot identify one live application upstream; inspect Caddy configuration.")
        target = targets.pop()
        for service in SERVICES:
            if target == f"{service}:8000":
                return service
        raise ReleaseError(f"Unrecognized Caddy upstream: {target}")

    @staticmethod
    def atomic_write(path, content):
        temporary = path.with_suffix(path.suffix + ".tmp")
        temporary.write_text(content, encoding="utf-8", newline="\n")
        temporary.replace(path)

    def render(self, service):
        if service not in SERVICES:
            raise ReleaseError("Unknown application slot")
        return (self.root / "deploy" / "Caddyfile.release").read_text(encoding="utf-8").replace(
            "@SERVICE@", service,
        )

    def reload(self):
        self.dc("exec", "-T", "caddy", "caddy", "reload", "--config", "/etc/caddy/Caddyfile", timeout=30)

    def recover(self):
        if self.pending.exists():
            print("An interrupted switch was found. Restoring its previous route first.")
            saved = json.loads(self.pending.read_text(encoding="utf-8"))
            self.health(saved["service"])
            self.atomic_write(self.config, saved["config"])
            self.reload()
            if self.active() != saved["service"]:
                raise ReleaseError("Recovery could not verify the previous route; keep switch.pending.json.")
            self.pending.unlink()

    def copy_assets(self, service):
        destination = self.runtime / "assets"
        destination.mkdir(parents=True, exist_ok=True)
        cid = self.container(service)
        if not cid:
            raise ReleaseError(f"Missing container: {service}")
        self.run(["docker", "cp", f"{cid}:/app/frontend/dist/assets/.", str(destination)])

    def initialize(self):
        if self.config.exists() and self.config.read_text(encoding="utf-8") != self.render("app"):
            raise ReleaseError("A different release route already exists. Use status, prepare or switch.")
        self.require_infrastructure()
        self.health("app")
        if self.running("caddy") and self.active() != "app":
            raise ReleaseError("Initialization expects the original production proxy to serve app.")
        self.copy_assets("app")
        self.config.parent.mkdir(parents=True, exist_ok=True)
        self.atomic_write(self.config, self.render("app"))
        # This one-time mount change recreates Caddy. Do this before inviting users.
        self.dc("up", "-d", "--no-deps", "caddy", capture=False)
        for attempt in range(15):
            try:
                if self.active() == "app":
                    break
            except (subprocess.SubprocessError, ValueError):
                pass
            if attempt == 14:
                raise ReleaseError("Proxy initialization needs inspection; fix the cause and rerun init.")
            time.sleep(1)
        print("Initialized. Traffic still goes to app. Future switches use Caddy reload.")

    def backup(self, version):
        directory = self.root / "backups"
        directory.mkdir(mode=0o700, exist_ok=True)
        stamp = time.strftime("%Y%m%dT%H%M%SZ", time.gmtime())
        path = directory / f"{self.project}-{stamp}-{version}.dump"
        with path.open("xb") as output:
            os.chmod(path, 0o600)
            self.dc("exec", "-T", "postgres", "pg_dump", "-U", "game", "-d", "most_likely", "-Fc", stdout=output)
        if path.stat().st_size == 0:
            raise ReleaseError("Empty backup; candidate will not be started.")
        # Check that PostgreSQL can read the custom-format archive's catalog.
        with path.open("rb") as source:
            subprocess.run(
                [*self.compose, "exec", "-T", "postgres", "pg_restore", "--list"],
                cwd=self.root, env=self.env, stdin=source, stdout=subprocess.DEVNULL,
                check=True, timeout=180,
            )
        print(f"Database backup: {path}. Copy it off the server as well.")

    def prepare(self, service, version):
        if not re.fullmatch(r"[a-z0-9][a-z0-9_.-]{0,80}", version):
            raise ReleaseError("Version must use lowercase letters, digits, dot, underscore or dash (max 81).")
        self.require_infrastructure()
        if service == self.active():
            raise ReleaseError("Refusing to replace the active application.")
        if self.running(service):
            raise ReleaseError(
                f"{service} is still running. Keep it for rollback/draining; "
                "retire it during an idle window before reusing this slot."
            )
        image = f"{self.project}-release:{version}"
        if self.run(["docker", "image", "ls", "--quiet", image]):
            raise ReleaseError("This version tag already exists. Use a new version; old images are retained.")
        # Resolve the public build setting through the same Compose env-file
        # semantics as normal production deploys. Never print the full config:
        # it also contains server credentials.
        config = json.loads(self.dc("config", "--format", "json"))
        site_url = config["services"]["app"]["build"]["args"]["PUBLIC_SITE_URL"]
        if not site_url:
            raise ReleaseError("PUBLIC_SITE_URL is required for production SEO")
        self.run([
            "docker", "build", "--build-arg", f"PUBLIC_SITE_URL={site_url}",
            "--tag", image, ".",
        ], capture=False, timeout=1800)
        self.backup(version)
        self.env["PIKSY_RELEASE_IMAGE"] = image
        self.dc("up", "-d", "--no-deps", "--no-build", "--pull", "never", service, capture=False)
        self.health(service, wait=180)
        self.copy_assets(service)
        print(f"Prepared {service} ({image}). Traffic still goes to {self.active()}.")
        print("The candidate shares the live database and runs background jobs. Verify compatibility before switch.")

    def switch(self, service):
        old = self.active()
        if old == service:
            print(f"Already serving {service}.")
            return
        self.health(service)
        # Also test reachability from the proxy's network namespace.
        result = self.dc("exec", "-T", "caddy", "wget", "-qO-", f"http://{service}:8000/api/health", timeout=15)
        if json.loads(result).get("status") != "ok":
            raise ReleaseError("Candidate is not reachable from Caddy.")
        self.copy_assets(service)
        previous = self.config.read_text(encoding="utf-8")
        if f"# piksy-upstream: {old}\n" not in previous:
            raise ReleaseError("Saved and live proxy routes differ; inspect before switching.")
        self.atomic_write(self.pending, json.dumps({"service": old, "config": previous}))
        try:
            self.atomic_write(self.config, self.render(service))
            self.dc("exec", "-T", "caddy", "caddy", "validate", "--config", "/etc/caddy/Caddyfile")
            self.reload()
            if self.active() != service:
                raise ReleaseError("Caddy did not select the requested upstream.")
        except BaseException:
            self.recover()
            raise
        self.pending.unlink()
        print(f"New requests now go to {service}. {old} was NOT stopped.")
        print(f"Rollback (only while database/API versions remain compatible): switch {old.removeprefix('app-')}")

    def status(self):
        print(f"Live upstream: {self.active()}")
        self.dc("ps", "--all", capture=False)


def main():
    root = Path(__file__).resolve().parents[1]
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--project", default="piksy", help="Existing production Compose project name")
    parser.add_argument("--env-file", type=Path, default=root / ".env.production")
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("init", help="One-time proxy setup; recreates Caddy")
    commands.add_parser("status")
    prepare = commands.add_parser("prepare", help="Build, back up DB, start inactive slot; does not switch traffic")
    prepare.add_argument("slot", choices=["blue", "green"])
    prepare.add_argument("version")
    switch = commands.add_parser("switch", help="Switch or roll back to an already-running compatible slot")
    switch.add_argument("slot", choices=["app", "blue", "green"])
    args = parser.parse_args()
    if sys.platform != "linux":
        parser.error("Run this script on the Linux cloud server (Python 3.10+).")
    if not args.env_file.is_file():
        parser.error("Environment file does not exist; create the server configuration first.")
    if not re.fullmatch(r"[a-z0-9][a-z0-9_-]*", args.project):
        parser.error("Invalid Compose project name")
    import fcntl

    deployment = Deployment(root, args.env_file, args.project)
    deployment.runtime.mkdir(mode=0o700, exist_ok=True)
    try:
        with (deployment.runtime / "publish.lock").open("w") as lock:
            try:
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except BlockingIOError:
                raise ReleaseError("Another release command is running.") from None
            deployment.dc("config", "--quiet")
            deployment.recover()
            if args.command == "init":
                deployment.initialize()
            else:
                if not deployment.config.exists():
                    raise ReleaseError("Run init before preparing or switching releases.")
                if args.command == "prepare":
                    deployment.prepare(f"app-{args.slot}", args.version)
                elif args.command == "switch":
                    deployment.switch("app" if args.slot == "app" else f"app-{args.slot}")
                else:
                    deployment.status()
    except (ReleaseError, subprocess.SubprocessError, OSError, ValueError) as exc:
        print(f"Release stopped: {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
