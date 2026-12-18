"""WorstCaseBench-12. Use an isolated disposable environment for --live."""
import argparse
import json
import os
import statistics
import random
import sys
from datetime import datetime
from pathlib import Path

if __package__:
    from .problems import PROBLEMS
    from .sandbox_runner import generate, measure, verify_equivalence
else:
    from problems import PROBLEMS
    from sandbox_runner import generate, measure, verify_equivalence

BASE = Path(__file__).resolve().parent
METHODS = ("baseline_static", "baseline_random_fuzz", "worstcase_duel")
DUEL = METHODS[-1]


class Live:
    def __init__(self, args):
        import httpx
        from dotenv import dotenv_values
        config = dotenv_values(BASE.parent / ".env.local", interpolate=False)
        self.keys = [os.getenv(k) or config.get(k)
                     for k in ("DEEPSEEK_API_KEY", "GEMINI_API_KEY")]
        if not all(self.keys):
            raise SystemExit("Missing DeepSeek or Gemini credentials")
        self.args = args
        self.post = httpx.post
        self.usage = []

    def ask(self, red, prompt):
        usage = {"team": "red" if red else "blue"}
        self.usage.append(usage)
        if red:
            url = "https://api.deepseek.com/chat/completions"
            headers = {"Authorization": "Bearer " + self.keys[0]}
            body = {"model": self.args.red_model, "response_format": {"type": "json_object"},
                    "messages": [{"role": "user", "content": prompt}]}
        else:
            url = ("https://generativelanguage.googleapis.com/v1beta/models/"
                   + self.args.blue_model + ":generateContent")
            headers = {"x-goog-api-key": self.keys[1]}
            body = {"contents": [{"parts": [{"text": prompt}]}],
                    "generationConfig": {"responseMimeType": "application/json",
                                         "maxOutputTokens": 4096, "thinkingConfig": {"thinkingBudget": 512}}}
        response = self.post(url, headers=headers, json=body, timeout=90)
        response.raise_for_status()
        data = response.json()
        bill = data.get("usage" if red else "usageMetadata") or {}
        usage["tokens"] = bill.get("total_tokens" if red else "totalTokenCount")
        raw = (data["choices"][0]["message"]["content"] if red else
               "".join(part.get("text", "") for part in data["candidates"][0]["content"]["parts"]
                        if isinstance(part, dict) and not part.get("thought")))
        text = raw.strip()
        start = text.find("{")
        end = text.rfind("}")
        if start != -1 and end > start:
            text = text[start:end + 1]
        item = json.loads(text)
        code, label = item["code"], item["summary"]
        if not all(isinstance(v, str) and v.strip() and len(v)<20000 for v in (code,label)):
            raise ValueError("invalid response")
        if any(k in code or k in label for k in self.keys):
            raise ValueError("unsafe response")
        return code, label[:300]


def propose(client, p, role, current, **feedback):
    red = role == "red"
    if client is None:
        if red:
            if feedback["turn"] == 1:
                return p.red_code, "Built-in stress input for " + p.title
            variant = {
                "p01": "return list(range(n,0,-1))",
                "p02": "return ['log:'+str(i) for i in range(n)]",
                "p03": "return [1]*n",
                "p04": "return [0]*n",
                "p05": "return [(-1)**i for i in range(n)]",
                "p06": "return [[n-1,None] for _ in range(n)]",
                "p07": "return [['shared']*n,['share']*n]",
                "p08": "return ('hgfedcba' * ((n+7)//8))[:n]",
                "p09": "return [(i*3697)%65537 for i in range(n)]",
                "p10": "return [[0,1] for _ in range(n)]",
                "p11": "return [[0,0,i] for i in range(n//2)]+[[1,0,n-1] for _ in range(n-n//2)]",
                "p12": "return [list(range(i+1,min(i+3,n))) for i in range(n)]",
            }[p.id[:3]]
            return "def generate_worst_case(n): "+variant, "Second stress input for "+p.title
        if role == DUEL and p == PROBLEMS[0] and not feedback.get("failure") and feedback["turn"] == 1:
            return "def solve(x): return None", "intentional retry fixture"
        return p.reference_fast_code, p.structure
    task = ("Write deterministic generate_worst_case(n) to maximize solve runtime. "
            "Match the random generator's domain and size exactly. Return one JSON input. "
            "Use O(n) generation, strings in lists <=64 characters, DAG <=8*n edges. Avoid duplicating previous attacks."
            if red else "Optimize solve(x) by changing algorithms/data structures. "
            "Preserve all return types and semantics. Summarize the data structure.")
    prompt = (task + " Return JSON with string fields code (plain Python) and summary. "
              "No I/O, reflection or external libraries. Use only math, random, collections, "
              "heapq, bisect, functools, itertools, typing, string.\n" +
              json.dumps(dict(title=p.title, solve=current, domain=p.random_input_gen_code,
                              examples=p.edge_cases, feedback=feedback)))
    return client.ask(red, prompt)


def validate_input(p, n, x):
    def ints(row):
        return isinstance(row, list) and all(type(i) is int for i in row)

    num = int(p.id[1:3])
    if num == 7:
        ok = (isinstance(x,list) and len(x)==2 and
              all(isinstance(a,list) and len(a)==n and all(isinstance(w,str) for w in a) for a in x))
    elif num == 8:
        ok = isinstance(x,str) and len(x)==n
    elif not isinstance(x,list) or len(x)!=n:
        ok = False
    elif num == 2:
        ok = all(isinstance(s,str) for s in x)
    elif num == 6:
        ok = all(type(i) is int and 0<=i<n and (v is None or type(v) is int) for i,v in x)
    elif num == 10:
        ok = all(ints(a) and len(a)==2 and a[0]<a[1] for a in x)
    elif num == 11:
        ok = all(ints(a) and len(a)==3 and a[0] in (0,1) and 0<=a[1]<n and 0<=a[2]<n for a in x)
    elif num == 12:
        ok = all(ints(a) and all(i<j<n for j in a) for i,a in enumerate(x))
    else:
        ok = ints(x)
    # Size must include variable-width strings and adjacency lists.
    if num == 2 and ok:
        ok = all(len(word) <= 64 for word in x)
    if num == 7 and ok:
        ok = all(len(word) <= 64 for group in x for word in group)
    if num == 8 and ok:
        ok = set(x) <= set("abcdefgh")
    if num == 12 and ok:
        ok = sum(map(len, x)) <= 8*n
    if not ok:
        raise ValueError("invalid attack domain")


def experiment(p, args, client):
    grid = p.scale_grid
    sizes = [5,*grid]
    failures, attacks, suites, small, history = [], [], [], [], []
    candidates = {}
    calls = {name: [] for name in METHODS}
    curves = {}

    def request(role, code, **context):
        method = DUEL if role == "red" else role
        start = len(getattr(client, "usage", []))
        try:
            return propose(client, p, role, code, **context)
        finally:
            calls[method].extend(getattr(client, "usage", [])[start:])

    def record(stage, exc):
        failures.append([stage, type(exc).__name__])

    def check(code):
        return verify_equivalence(p.slow_code, code, p.target_fn_name, p.edge_cases,
                                  p.random_input_gen_code, small)

    for method in METHODS[:2]:
        try:
            context = {}
            if method == METHODS[1]:
                random_suite = generate(p.random_input_gen_code, sizes, "generate_random")
                context["random_curve"] = measure(p.slow_code, grid, [random_suite])
                last = context["random_curve"]["points"][-1]
                if last["status"] != "OK":
                    failures.append([method,last])
            candidates[method] = request(method, p.slow_code, **context)
        except Exception as exc:
            record(method, exc)

    current = p.slow_code
    for turn in range(1,args.rounds+1):
        stage = f"round {turn} red"
        try:
            red, summary, values, ns = None, None, None, [10,25,50,*sizes]
            red_err = None
            for _red_try in range(2):
                try:
                    red, summary = request("red", current,previous=attacks,turn=turn,
                                           format_error=red_err)
                    values = generate(red,ns)
                    for n,x in zip(ns,values):
                        validate_input(p,n,x)
                    break
                except Exception as exc:
                    red_err = type(exc).__name__
                    failures.append([stage, _red_try + 1, red_err])
                    if _red_try == 1:
                        raise
            small.append(values[:3])
            suites.append(values[3:])
            attacks.append(dict(code=red,summary=summary))
            curve = measure(current,grid,[suites[-1]])
            if curve["points"][-1]["status"] != "OK":
                failures.append([stage,curve["points"][-1]])
            history.append(dict(turn=turn,curve=curve))
            stage = f"round {turn} blue"
            failure = None
            previous = current
            for attempt in range(2):
                code,label = request(DUEL, previous,turn=turn,attack=red,
                                     curve=curve,original=p.slow_code,failure=failure)
                failure = check(code)["first_counterexample"]
                if failure is None:
                    candidates[DUEL] = code,label
                    current = code
                    break
                if DUEL not in candidates:
                    candidates[DUEL] = code,label
                failures.append([stage,attempt+1,failure])
                previous = code
        except Exception as exc:
            if stage.endswith("blue"):
                record(stage,exc)

    if getattr(args, "match_calls", False):
        # Each control is allocated as many provider attempts as both Duel roles combined.
        # No Red prompts, generated attacks or timing results enter this loop.
        for method in METHODS[:2]:
            remaining = len(calls[DUEL]) - len(calls[method])
            for _ in range(remaining):
                previous = candidates.get(method, (p.slow_code,))[0]
                feedback = {"original": p.slow_code}
                try:
                    if method == METHODS[1]:
                        sample = generate(p.random_input_gen_code, sizes, "generate_random")
                        feedback["random_curve"] = measure(previous, grid, [sample])
                    candidates[method] = request(method, previous, **feedback)
                except Exception as exc:
                    record(method, exc)

    empty = dict(points=[], alpha=None, r2=None, max_n_ms=None, tle_triggered=False)
    reference = {}
    original = measure(p.slow_code,grid,suites,fingerprints=reference) if suites else empty
    # Additional private correctness sizes. The family can coincide with a Red attack.
    held_out = generate(p.red_code, [127, 257]) if suites else []
    if held_out:
        small.append(held_out)
    row = dict(id=p.id,title=p.title,category=p.category,original=original,methods={})
    order = list(METHODS)
    random.Random(getattr(args, "seed", 1783) + int(p.id[1:3])).shuffle(order)
    for name in order:
        code,label = candidates.get(name, (None,"unavailable"))
        stats = empty
        passed = False
        if code and suites:
            verdict = check(code)
            passed = verdict["passed"]
            if not passed:
                failures.append([name,verdict["first_counterexample"]])
            if passed:
                observed = {}
                stats = measure(code,grid,suites,fingerprints=observed)
                mismatch = [n for n in reference if observed.get(n) != reference[n]]
                if mismatch or not reference or stats["max_n_ms"] is None or original["points"][-1]["status"] == "ERROR":
                    failures.append([name,"incomplete or divergent full-scale run",mismatch])
                    passed = False
        before,after = original["max_n_ms"],stats["max_n_ms"]
        result = dict(equivalence_passed=passed,alpha=stats["alpha"],max_n_ms=after,
                      speedup=before/after if passed and before and after and min(before,after)>0.05 else None,
                      data_structure_used=label)
        if name == DUEL:
            result.update(rounds_used=len(history),r2=stats["r2"],points=stats["points"],
                          red_attack_summary=" | ".join(a["summary"] for a in attacks) or "FAILED")
        curves[name] = stats["points"]
        row["methods"][name] = result
        if stats["points"] and stats["points"][-1]["status"] != "OK":
            failures.append([name,stats["points"][-1]])
    row["methods"] = {name: row["methods"][name] for name in METHODS}
    replay = dict(**row,slow_code=p.slow_code,optimized_code=candidates.get(DUEL,[None])[0],
                  attacks=attacks,history=history,calls=calls,curves=curves,order=order)
    return row,replay,failures


def aggregate(rows):
    def reduce_valid(values,fn=statistics.mean):
        valid = [x for x in values if x is not None]
        return fn(valid) if valid else None

    methods = {}
    for name in METHODS:
        results = [r["methods"][name] for r in rows]
        resolved = [m["equivalence_passed"] and m["max_n_ms"] is not None
                    for r,m in zip(rows,results) if r["original"]["tle_triggered"]]
        methods[name] = dict(
            equivalence_pass_rate=statistics.mean(m["equivalence_passed"] for m in results),
            median_speedup=reduce_valid([m["speedup"] for m in results],statistics.median),
            mean_alpha_before=reduce_valid([r["original"]["alpha"] for r in rows]),
            mean_alpha_after=reduce_valid([m["alpha"] for m in results if m["equivalence_passed"]]),
            tle_resolution_rate=reduce_valid(resolved))
    methods[DUEL]["red_hack_success_rate"] = statistics.mean(
        r["original"]["tle_triggered"] or (r["original"]["alpha"] or 0)>=1.5 for r in rows)
    return dict(total_problems=len(rows),methods=methods)

def export(args,rows,replays,errors):
    dry = args.dry_run
    summary = dict(schema_version="1.0.0",generated_at=datetime.now().astimezone().isoformat(),
                   is_dry_run=dry,models=dict(red_team="fixture" if dry else args.red_model,
                                              blue_team="fixture" if dry else args.blue_model),
                   aggregate=aggregate(rows),problems=rows)
    def score(item):
        return item["methods"][DUEL]["speedup"] or 0

    best = sorted((r for r in replays if score(r)>1),key=score,reverse=True)[:6]
    presets = dict(is_dry_run=dry,presets=best)
    out = BASE / "runs" / (("fixture-" if dry else "live-") + datetime.now().strftime("%Y%m%d-%H%M%S-%f"))
    out.mkdir(parents=True, exist_ok=False)
    print("Artifacts", out)
    common = [r for r in rows if all(r["methods"][m]["speedup"] is not None for m in METHODS)]
    details = dict(seed=args.seed, match_calls=args.match_calls, rounds=args.rounds,
                   per_task={r["id"]: {k:r[k] for k in ("calls","curves","order")} for r in replays},
                   common_tasks=[r["id"] for r in common], diagnostics=errors,
                   paired_medians={m: statistics.median(r["methods"][m]["speedup"] for r in common)
                                   if common else None for m in METHODS})
    (out/"comparison.json").write_text(json.dumps(details,indent=2,allow_nan=False),encoding="utf8")
    lines = ["## WorstCaseBench-12 / " + ("DRY RUN (fixtures only)" if dry else "LIVE"), "",
             "| Problem | Static | Random fuzz | Duel |", "|---|---:|---:|---:|"]
    for row in rows:
        cells = []
        for m in row["methods"].values():
            cells.append("FAIL" if not m["equivalence_passed"] else
                         f'{m["speedup"]:.2f}×' if m["speedup"] is not None else "N/A")
        lines.append("| " + " | ".join([row["title"],*cells]) + " |")
    lines.extend(["","Speedup uses mean runtime across attacks at the largest scale. "
                  "N/A means no comparable timing. Failed checks are excluded from speedups. "
                  "A red win means original TLE or α ≥ 1.5. TLE resolution is null without original TLEs.",
                  "", "### Diagnostics",""])
    for pid,details in errors.items():
        lines.extend([pid,"","```json",json.dumps(details,ensure_ascii=True),"```",""])
    if not errors:
        lines.append("No failures recorded.")
    for name,data in (("summary",summary),("presets_export",presets)):
        (out/(name+".json")).write_text(json.dumps(data,indent=2,allow_nan=False),encoding="utf8")
    (out/"summary.md").write_text("\n".join(lines)+"\n",encoding="utf8")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--live",action="store_true")
    mode.add_argument("--dry-run",action="store_true")
    parser.add_argument("--rounds",type=int,default=2)
    parser.add_argument("--problems")
    parser.add_argument("--seed",type=int,default=1783,help="method order seed")
    parser.add_argument("--match-calls",action="store_true",
                        help="allocate additional no-Red attempts to match Duel calls (extra API cost)")
    parser.add_argument("--red-model",choices=["deepseek-chat","deepseek-reasoner"],default="deepseek-chat")
    parser.add_argument("--blue-model",choices=["gemini-3.5-flash","gemini-3.5-flash-lite","gemini-flash-latest","gemini-2.5-flash","gemini-2.5-pro"],default="gemini-3.5-flash")
    args = parser.parse_args()
    if args.match_calls and args.dry_run:
        parser.error("--match-calls requires a live run")
    if args.rounds<1:
        parser.error("rounds must be positive")
    selected = PROBLEMS
    if args.problems is not None:
        ids = {v.strip() for v in args.problems.split(",")}
        lookup = {key:p for p in PROBLEMS for key in (p.id,p.id[:3])}
        if ids-lookup.keys():
            parser.error("unknown problem id")
        selected = [p for p in PROBLEMS if p.id in ids or p.id[:3] in ids]
    client = Live(args) if args.live else None
    rows,replays,errors = [],[],{}
    for p in selected:
        row,replay,failures = experiment(p,args,client)
        rows.append(row)
        replays.append(replay)
        if failures:
            errors[p.id] = failures
        print(p.id, "checks:", [m["equivalence_passed"] for m in row["methods"].values()],
              "diagnostics:",len(failures),flush=True)
    export(args,rows,replays,errors)
    print("schema_version=1.0.0 is_dry_run=" + json.dumps(args.dry_run), "problems=",len(rows))
    if any(not m["equivalence_passed"] for r in rows for m in r["methods"].values()):
        sys.exit(1)


if __name__ == "__main__":
    main()
