#!/usr/bin/env python3
"""Check staged/tracked text for accidental personal identifiers.

Exact private project names belong in a private workspace check, not public
source. This guard catches structural home paths and unexpected email addresses.
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
HOME_RE = re.compile(
    r"(?:\\?/(?:Users|home)\\?/|\\{1,2}(?:[Uu]sers|home)\\{1,2})([A-Za-z0-9._-]+)"
)
EMAIL_RE = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
ALLOWED_HOME = {
    "agent",
    "alice",
    "bob",
    "ci",
    "dev",
    "example",
    "home",
    "me",
    "parity",
    "runner",
    "someone",
    "test",
    "testuser",
    "user",
    "you",
}
ALLOWED_EMAILS = {
    "git@github.com",
    "noreply@anthropic.com",
    "digest@yourdomain.com",
    "you@email.com",
}
CONFIG_NAME = ".publication-hygiene.json"


def clean_git_env() -> dict[str, str]:
    # Git hooks export repository-local variables. A control repo must not
    # inherit the caller's index or object store.
    return {
        key: value for key, value in os.environ.items() if not key.startswith("GIT_")
    }


def load_config(root: Path) -> tuple[set[str], set[str], dict[str, str]]:
    try:
        data = subprocess.check_output(
            ["git", "show", f":{CONFIG_NAME}"],
            cwd=root,
            env=clean_git_env(),
            stderr=subprocess.DEVNULL,
        )
    except subprocess.CalledProcessError:
        config = {}
    else:
        config = json.loads(data)
    unknown = set(config) - {"allowed_home_segments", "allowed_emails", "pinned_files"}
    if unknown:
        raise ValueError(f"unknown publication hygiene config keys: {sorted(unknown)}")
    homes = ALLOWED_HOME | {
        item.lower() for item in config.get("allowed_home_segments", [])
    }
    emails = ALLOWED_EMAILS | {
        item.lower() for item in config.get("allowed_emails", [])
    }
    return homes, emails, config.get("pinned_files", {})


def findings(text: str, homes: set[str], emails: set[str]) -> list[tuple[int, str]]:
    found = []
    for line_number, line in enumerate(text.splitlines(), 1):
        for match in HOME_RE.finditer(line):
            segment = match.group(1).lower()
            if segment not in homes and not segment.startswith("."):
                found.append((line_number, "literal home path"))
        for match in EMAIL_RE.finditer(line):
            address = match.group(0).lower()
            domain = address.rsplit("@", 1)[1]
            if address in emails or domain in {
                "example.com",
                "example.org",
                "example.net",
            }:
                continue
            if domain.endswith((".example", ".invalid", ".test")):
                continue
            found.append((line_number, "unexpected email address"))
    return found


def home_findings(text: str, homes: set[str]) -> list[tuple[int, str]]:
    return [
        item
        for item in findings(text, homes, set())
        if item[1] == "literal home path"
    ]


def looks_utf16(data: bytes) -> str | None:
    head = data[:4096]
    pairs = len(head) // 2
    if pairs < 2:
        return None
    for codec, offset in (("utf-16-le", 1), ("utf-16-be", 0)):
        if head[offset::2].count(0) >= pairs * 0.9:
            return codec
    return None


def decoded(data: bytes) -> tuple[list[str], bool]:
    if data.startswith((b"\xff\xfe", b"\xfe\xff")):
        return [data.decode("utf-16", errors="replace")], False
    if b"\0" not in data[:4096]:
        return [data.decode("utf-8", errors="replace")], False
    codec = looks_utf16(data)
    if codec:
        return [data.decode(codec, errors="replace")], False
    return [
        data.decode("latin-1"),
        data.decode("utf-16-le", errors="replace"),
        data[1:].decode("utf-16-le", errors="replace"),
    ], True


def tracked_files(root: Path) -> list[str]:
    output = subprocess.check_output(
        ["git", "ls-files", "-z", "--cached"], cwd=root, env=clean_git_env()
    )
    return [os.fsdecode(item) for item in output.split(b"\0") if item]


def scan(root: Path) -> tuple[list[str], int]:
    homes, emails, pinned = load_config(root)
    paths = tracked_files(root)
    problems = []
    if not paths:
        return ["git reports no tracked files; refusing an empty scan"], 0
    stale = set(pinned) - set(paths)
    for path in sorted(stale):
        problems.append(f"{path}: pinned path is no longer tracked")
    checked = 0
    for relative in paths:
        try:
            data = subprocess.check_output(
                ["git", "show", f":{relative}"], cwd=root, env=clean_git_env()
            )
        except subprocess.CalledProcessError:
            problems.append(f"{relative}: staged file is unreadable")
            continue
        if relative in pinned:
            if hashlib.sha256(data).hexdigest() != pinned[relative]:
                problems.append(
                    f"{relative}: pinned historical file changed; review and repin"
                )
            continue
        texts, binary = decoded(data)
        checked += 1
        # WHY: Random bytes in images and video can spell an address; only a
        # structural home path is meaningful there.
        matches = [
            item
            for text in texts
            for item in (
                home_findings(text, homes) if binary else findings(text, homes, emails)
            )
        ]
        for line_number, kind in matches[:5]:
            problems.append(f"{relative}:{line_number}: {kind}")
        if len(matches) > 5:
            problems.append(f"{relative}: {len(matches) - 5} further findings")
    return problems, checked


def verify_detector() -> None:
    homes, emails, _ = load_config(ROOT)
    bad = "/Users/" + "realperson/project\n" + "person@" + "company.tld\n"
    good = "/Users/example/project\nyou@example.com\n"
    assert [kind for _, kind in findings(bad, homes, emails)] == [
        "literal home path",
        "unexpected email address",
    ]
    assert not findings(good, homes, emails)
    person = "realperson"
    for form in (
        "\\/Users\\/" + person + "\\/project",
        "C:\\Users\\" + person + "\\project",
        "C:\\\\Users\\\\" + person + "\\\\project",
        "/home/" + person + "/project",
    ):
        assert [kind for _, kind in findings(form, homes, emails)] == [
            "literal home path"
        ], form
    assert not findings("C:\\Users\\example\\project", homes, emails)
    assert not findings("https://api.github.com/users/octocat/repos", homes, emails)
    assert findings("c:\\users\\" + person + "\\x", homes, emails)
    with tempfile.TemporaryDirectory() as directory:
        scratch = Path(directory)
        subprocess.run(
            ["git", "init", "-q"], cwd=scratch, env=clean_git_env(), check=True
        )
        sample = scratch / "sample.txt"
        sample.write_text(good)
        subprocess.run(
            ["git", "add", "sample.txt"], cwd=scratch, env=clean_git_env(), check=True
        )
        assert scan(scratch)[0] == []
        encoded = {
            "latin1.md": ("caf\u00e9\n" + bad).encode("latin-1"),
            "utf16.txt": bad.encode("utf-16"),
            "utf16le.txt": bad.encode("utf-16-le"),
            "image.png": b"\x89PNG\r\n\x1a\n\0\0" + bad.encode() + b"\0",
            "wide.bin": b"\0\0" + bad.encode("utf-16-le"),
        }
        for name, data in encoded.items():
            (scratch / name).write_bytes(data)
        subprocess.run(
            ["git", "add", *encoded], cwd=scratch, env=clean_git_env(), check=True
        )
        found = scan(scratch)[0]
        for name in encoded:
            assert any(
                item.startswith(name + ":") and "literal home path" in item
                for item in found
            ), (name, found)
        assert not any(
            "email" in item for item in found if item.startswith("image.png")
        ), found
        for name in encoded:
            (scratch / name).write_bytes(b"\x89PNG\r\n\x1a\n\0\0" + bytes(range(256)) * 4)
        subprocess.run(
            ["git", "add", *encoded], cwd=scratch, env=clean_git_env(), check=True
        )
        assert scan(scratch)[0] == [], scan(scratch)[0]
        sample.write_text(bad)
        # The staged blob is the commit candidate, even if the working copy
        # has already been edited again.
        assert scan(scratch)[0] == []
        subprocess.run(
            ["git", "add", "sample.txt"], cwd=scratch, env=clean_git_env(), check=True
        )
        assert any("literal home path" in item for item in scan(scratch)[0])
        sample.write_text(good)
        subprocess.run(
            ["git", "add", "sample.txt"], cwd=scratch, env=clean_git_env(), check=True
        )
        (scratch / CONFIG_NAME).write_text(
            json.dumps(
                {
                    "pinned_files": {
                        "sample.txt": hashlib.sha256(good.encode()).hexdigest()
                    }
                }
            )
        )
        subprocess.run(
            ["git", "add", CONFIG_NAME], cwd=scratch, env=clean_git_env(), check=True
        )
        assert scan(scratch)[0] == []
        sample.write_text(bad)
        subprocess.run(
            ["git", "add", "sample.txt"], cwd=scratch, env=clean_git_env(), check=True
        )
        assert any(
            "pinned historical file changed" in item for item in scan(scratch)[0]
        )


if __name__ == "__main__":
    verify_detector()
    problems, checked = scan(ROOT)
    if problems:
        print("Publication hygiene failed:\n" + "\n".join(problems), file=sys.stderr)
        raise SystemExit(1)
    print(f"Publication hygiene passed: {checked} tracked files checked")
