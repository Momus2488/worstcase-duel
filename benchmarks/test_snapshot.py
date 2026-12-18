"""Check the archived pilot without executing any model-generated code."""
import json
import re
import statistics
from pathlib import Path

from run_duel_bench import aggregate, METHODS

ROOT = Path(__file__).resolve().parents[1]


def test_published_pilot():
    raw = (ROOT / "benchmarks/results/summary.json").read_bytes()
    assert raw == (ROOT / "web/src/data/benchmark-results.json").read_bytes()
    data = json.loads(raw)
    rows = data["problems"]
    assert not data["is_dry_run"] and len(rows) == 12
    assert data["aggregate"] == aggregate(rows)
    common = [r for r in rows if all(r["methods"][m]["speedup"] for m in METHODS)]
    assert len(common) == 7
    medians = [statistics.median(r["methods"][m]["speedup"] for r in common) for m in METHODS]
    assert [round(x, 2) for x in medians] == [80.93, 90.48, 155.56]
    for path in ("README.md", "benchmarks/results/summary.md"):
        lines = (ROOT / path).read_text(encoding="utf8").splitlines()
        for row in rows:
            line, = [line for line in lines if line.startswith("| " + row["title"])]
            for cell, method in zip(line.split("|")[-4:-1], METHODS, strict=True):
                m = row["methods"][method]
                expected = "FAIL" if not m["equivalence_passed"] else (
                    "N/A" if m["speedup"] is None else f'{m["speedup"]:.2f}x')
                assert cell.strip().replace("×","x").split()[0] == expected


def test_application_word_limits():
    text = (ROOT / "application/project_summary.md").read_text(encoding="utf8")
    sections = re.split(r"## [0-9]+-word summary", text)[1:]
    for section, limit in zip(sections, [100, 250, 500], strict=True):
        assert 0 < len(section.split()) <= limit
