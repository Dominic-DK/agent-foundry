#!/usr/bin/env python3
"""Capture deterministic before/after snapshots (agent-doctor scores, file hashes, and crew-desk perf)."""

from __future__ import annotations

import hashlib
import json
import os
import subprocess
import sys
from pathlib import Path
from typing import Any

GITHUB_ROOT = Path(os.environ.get("GITHUB_ROOT", Path.home() / "Documents" / "github"))
DOCTOR_REPO = GITHUB_ROOT / "agent-doctor"
sys.path.insert(0, str(DOCTOR_REPO))

from agent_doctor.miner import mine_all  # noqa: E402
from agent_doctor.prescriber import prescribe_audit  # noqa: E402
from agent_doctor.scorer import score_and_aggregate  # noqa: E402

BENCH_DIR = Path(__file__).resolve().parent
TARGET_FILES = [
    GITHUB_ROOT / "cc-mods" / "crew-desk" / "core.js",
    GITHUB_ROOT / "cc-mods" / "crew-desk" / "test" / "core.test.js",
    GITHUB_ROOT / "persona-lightsim" / ".claude" / "agents" / "persona-distiller.md",
    GITHUB_ROOT / "persona-lightsim" / ".claude" / "agents" / "persona-batch-judge.md",
    GITHUB_ROOT / "persona-lightsim" / "locales" / "en" / "agents" / "persona-distiller.md",
    GITHUB_ROOT / "persona-lightsim" / "locales" / "en" / "agents" / "persona-batch-judge.md",
    GITHUB_ROOT / "persona-lightsim" / "locales" / "ko" / "agents" / "persona-distiller.md",
    GITHUB_ROOT / "persona-lightsim" / "locales" / "ko" / "agents" / "persona-batch-judge.md",
    GITHUB_ROOT / "harnist" / "harnist.py",
]


def capture_snapshot(phase: str) -> dict[str, Any]:
    out_dir = BENCH_DIR / phase
    out_dir.mkdir(parents=True, exist_ok=True)

    mined = mine_all([GITHUB_ROOT], include_home=True, machine_label="local-mac")
    audit = score_and_aggregate(mined)
    presc = prescribe_audit(audit, include_warn=True)

    (out_dir / "audit.json").write_text(json.dumps(audit, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    (out_dir / "prescriptions.json").write_text(json.dumps(presc, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    hashes: dict[str, Any] = {}
    for fp in TARGET_FILES:
        if fp.exists():
            raw = fp.read_bytes()
            hashes[str(fp)] = {
                "sha256": hashlib.sha256(raw).hexdigest(),
                "bytes": len(raw),
                "lines": raw.count(b"\n") + 1,
            }
    (out_dir / "file_hashes.json").write_text(json.dumps(hashes, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    perf_proc = subprocess.run(
        ["node", str(BENCH_DIR / "bench_crew_desk.js")],
        capture_output=True,
        text=True,
        timeout=60,
        check=True,
    )
    perf = json.loads(perf_proc.stdout)
    (out_dir / "crew_desk_perf.json").write_text(json.dumps(perf, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    summary = {
        "phase": phase,
        "overall_score": audit["summary"]["overall_score"],
        "overall_tier": audit["summary"]["overall_tier"],
        "live_agents_count": audit["summary"]["live_agents_count"],
        "warnings_total": audit["summary"]["warnings_total"],
        "crew_desk_perf": perf,
    }
    return summary


if __name__ == "__main__":
    phase = sys.argv[1] if len(sys.argv) > 1 else "before"
    res = capture_snapshot(phase)
    print(json.dumps(res, ensure_ascii=False, indent=2))
