import json
import math
import shutil
import subprocess
import sys
import tempfile
import time
from collections import Counter
from datetime import datetime
from pathlib import Path

import pytest

import sandbox_runner as runner
from problems import PROBLEMS
from run_duel_bench import Live, experiment

HERE = Path(__file__).resolve().parent
DUEL = "worstcase_duel"
METHODS = {"baseline_static", "baseline_random_fuzz", DUEL}


@pytest.mark.parametrize("p", PROBLEMS, ids=lambda p:p.id)
def test_reference(p):
    assert len(p.edge_cases)>=3
    assert runner.verify_equivalence(p.slow_code,p.reference_fast_code,p.target_fn_name,
                                     p.edge_cases,p.random_input_gen_code,p.red_code)["passed"]
    grid = p.scale_grid[-1:]
    suite = [runner.generate(p.red_code,[5,*grid])]
    slow, fast = [runner.measure(code,grid,suite)["max_n_ms"]
                  for code in (p.slow_code,p.reference_fast_code)]
    assert slow > 0 and fast > 0  # timing ratios are not correctness tests


def test_categories():
    assert len(set(p.id for p in PROBLEMS))==12
    assert sorted(Counter(p.category for p in PROBLEMS).values())==[2]*6


def point(n,t,status="OK"):
    return dict(n=n,time_ms=t,status=status)


@pytest.mark.parametrize("power",[0,1,2])
def test_fit(power):
    fit = runner.fit_empirical_exponent([point(n,n**power) for n in [10,20,50,100]]
                                        +[point(1,0.05),point(0,1),point(10,None,"TLE")])
    assert abs(fit["alpha"]-power)<0.05
    assert fit["r2"]==pytest.approx(1)


@pytest.mark.parametrize("points",[[],[point(5,0)],[point(1,4)],[point(1,1),point(1,2)],
                                   [point(1,None,"TLE")],[point(1,math.inf),point(2,math.nan)]])
def test_noise(points):
    fit = runner.fit_empirical_exponent(points)
    assert fit["alpha"] is fit["r2"] is None


def test_timeout(monkeypatch):
    children = []
    real = subprocess.Popen

    def track(*args,**kw):
        proc = real(*args,**kw)
        children.append(proc)
        return proc

    monkeypatch.setattr(subprocess,"Popen",track)
    start = time.monotonic()
    stats = runner.measure("def solve(x):\n while True: pass",[1,2],[[0,1,2]],0.5)
    assert time.monotonic()-start<2
    assert stats["points"]==[point(1,None,"TLE")]
    assert len(children)==1 and children[0].poll() is not None


def verify(a,b,edges):
    return runner.verify_equivalence("def solve(x): "+a,"def solve(x): "+b,"solve",edges,
        "def generate_random(n): return [n]","def generate_worst_case(n): return [n]")


def test_mutation():
    r = verify("x.clear(); return len(x)","return len(x)",[[1]])
    assert not r["passed"]
    assert r["first_counterexample"]["input"]==[1]


@pytest.mark.parametrize("n,layer,index",[(1,"edge",0),(15,"random",2),(50,"red",13)])
def test_wrong_answer(n,layer,index):
    case = verify("return x",f"return None if x==[{n}] else x",[[1]])["first_counterexample"]
    assert (case["input"],case["layer"],case["index"])==([n],layer,index)


def test_nested():
    assert verify("return {'a':[1.0]}","return {'a':[1.0000005]}",[0])["passed"]
    for val in ["True","float('nan')","1.00001","1"]:
        assert not verify("return [1.0]",f"return [{val}]",[0])["passed"]
    assert verify("return x","return 1/0",[9])["first_counterexample"]["input"]==9


def test_failed_provider():
    class Offline:
        def ask(self,*args):
            raise TimeoutError
    row,_,errors = experiment(PROBLEMS[0],type("Options",(),{"rounds":2}),Offline())
    assert len(errors)==6  # two baselines and two Red attempts per round
    assert all(e[-1] == "TimeoutError" for e in errors)
    assert all(not m["equivalence_passed"] and m["speedup"] is None for m in row["methods"].values())


def assert_schema(data):
    assert set(data)=={"schema_version","generated_at","is_dry_run","models","aggregate","problems"}
    assert data["schema_version"]=="1.0.0" and data["is_dry_run"] is True
    assert datetime.fromisoformat(data["generated_at"]).utcoffset() is not None
    assert data["models"]=={"red_team":"fixture","blue_team":"fixture"}
    agg = data["aggregate"]
    assert set(agg)=={"total_problems","methods"}
    assert agg["total_problems"]==len(data["problems"])==12
    assert set(agg["methods"])==METHODS
    for name,m in agg["methods"].items():
        keys = {"equivalence_pass_rate","median_speedup","mean_alpha_before",
                "mean_alpha_after","tle_resolution_rate"}
        assert set(m)==(keys|{"red_hack_success_rate"} if name==DUEL else keys)
        assert m["equivalence_pass_rate"]==1
        assert all(v is None or math.isfinite(v) for v in m.values())
    for p,r in zip(PROBLEMS,data["problems"]):
        assert set(r)=={"id","title","category","original","methods"}
        assert (r["id"],r["title"],r["category"])==(p.id,p.title,p.category)
        assert set(r["methods"])==METHODS
        orig = r["original"]
        assert set(orig)=={"alpha","r2","max_n_ms","tle_triggered","points"}
        assert orig["tle_triggered"] is False
        for curve in [orig,r["methods"][DUEL]]:
            assert [pt["n"] for pt in curve["points"]]==p.scale_grid
            assert curve["max_n_ms"]==curve["points"][-1]["time_ms"]
            assert curve["r2"] is None or 0<=curve["r2"]<=1
            for pt in curve["points"]:
                assert set(pt)=={"n","time_ms","status"}
                assert pt["status"]=="OK" and pt["time_ms"]>0
        for name,m in r["methods"].items():
            keys = {"equivalence_passed","alpha","max_n_ms","speedup","data_structure_used"}
            if name==DUEL:
                keys.update({"points","r2","rounds_used","red_attack_summary"})
                assert m["rounds_used"]==2 and m["red_attack_summary"]
            assert set(m)==keys and m["equivalence_passed"] is True
            assert m["alpha"] is None or math.isfinite(m["alpha"])
            if min(orig["max_n_ms"],m["max_n_ms"]) <= 0.05:
                assert m["speedup"] is None
            else:
                assert m["speedup"]==pytest.approx(orig["max_n_ms"]/m["max_n_ms"])
            assert isinstance(m["data_structure_used"],str)
    json.dumps(data,allow_nan=False)


def test_cli():
    # Keep existing live results intact even when pytest runs after --live.
    with tempfile.TemporaryDirectory(dir=HERE) as folder:
        for file in ("run_duel_bench.py","problems.py","sandbox_runner.py"):
            shutil.copyfile(HERE/file,Path(folder)/file)
        subprocess.run([sys.executable,"-B","run_duel_bench.py","--dry-run"],
                       cwd=folder,check=True,timeout=300)
        out, = (Path(folder)/"runs").glob("fixture-*")
        assert_schema(json.loads((out/"summary.json").read_text(encoding="utf8")))
        presets = json.loads((out/"presets_export.json").read_text(encoding="utf8"))
        assert presets["is_dry_run"] and 4<=len(presets["presets"])<=6
        assert "MISMATCH" in (out/"summary.md").read_text(encoding="utf8")


def test_effects_and_key_types():
    assert not verify("x.sort()", "return None", [[2,1]])["passed"]
    assert not verify("return {True: 1}", "return {1: 1}", [0])["passed"]
    assert not verify("return {float('inf')}", "return {float('inf')}", [0])["passed"]


def test_workload_envelope():
    from run_duel_bench import validate_input
    for i, value in [(1, ["a"*65]), (7, "z")]:
        with pytest.raises(ValueError):
            validate_input(PROBLEMS[i], 1, value)


def test_large_only_wrong_answer():
    suite = [[[], list(range(300))]]
    first, second = {}, {}
    runner.measure("def solve(x): return len(x)", [300], suite, fingerprints=first)
    runner.measure("def solve(x): return min(len(x),200)", [300], suite, fingerprints=second)
    assert first[300] != second[300]


def test_call_matched_control():
    from types import SimpleNamespace
    p = PROBLEMS[0]

    class Provider:
        def __init__(self):
            self.usage = []

        def ask(self, red, prompt):
            self.usage.append({"team": "red" if red else "blue", "tokens": 100})
            return (p.red_code if red else p.reference_fast_code), "fixture"

    row, replay, errors = experiment(p, SimpleNamespace(rounds=2, match_calls=True), Provider())
    assert not errors
    assert all(len(calls)==4 for calls in replay["calls"].values())
    assert all(m["equivalence_passed"] for m in row["methods"].values())


def test_tuple_key_dict_and_float_reorder_fingerprints():
    code = "def solve(xs):\n    return {(i, i + 1): v for i, v in enumerate(xs)}"
    gen = "def generate_random(n):\n    return list(range(n))"
    res = runner.verify_equivalence(code, code, "solve", [[1, 2, 3]], gen, [[[4, 5]]])
    assert res["passed"]

    a = "def solve(xs):\n    s = 0.0\n    for x in xs: s += x\n    return s"
    b = "def solve(xs):\n    s = 0.0\n    for x in reversed(xs): s += x\n    return s"
    suite = [[0.1 * (i % 7) + 1e-3 * i for i in range(k)] for k in (10, 500, 1000)]
    fa, fb = {}, {}
    runner.measure(a, [500, 1000], [suite], fingerprints=fa)
    runner.measure(b, [500, 1000], [suite], fingerprints=fb)
    assert fa == fb


def test_sandbox_blocks_operator_and_dunder_strings():
    bad_op = "import operator\ndef solve(x): return operator.attrgetter('__class__')(x)"
    bad_str = "def solve(x): return '__subclasses__'"
    gen = "def generate_random(n):\n    return list(range(n))"
    for bad in (bad_op, bad_str):
        res = runner.verify_equivalence("def solve(x): return x", bad, "solve", [[1]], gen, [[[1]]])
        assert not res["passed"]
