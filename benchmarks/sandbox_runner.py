"""Process isolation and time limits, not an OS security boundary.
Run live experiments on a disposable, unprivileged host.
"""
import json
import math
import os
import subprocess
import sys

_WORKER = r'''
import ast, builtins, copy, json, math, random, sys, time, hashlib
if sys.platform == "linux":
    import resource
    soft, hard = resource.getrlimit(resource.RLIMIT_AS)
    cap = min(v for v in (soft,hard,512 << 20) if v != resource.RLIM_INFINITY)
    resource.setrlimit(resource.RLIMIT_AS, (cap, cap))
request = json.load(sys.stdin.buffer)
random.seed(1783)
allowed = set("random math collections heapq bisect itertools functools string typing statistics array re".split())

def restricted_import(name, *args):
    if name not in allowed:
        raise ImportError(name)
    return __import__(name, *args)

def load(src, name):
    tree = ast.parse(src)
    for node in ast.walk(tree):
        if isinstance(node, ast.Attribute) and node.attr.startswith("_"):
            raise ValueError("private attribute")
        if isinstance(node, ast.Name) and node.id.startswith("__"):
            raise ValueError("private name")
        if isinstance(node, ast.Constant) and isinstance(node.value, str) and "__" in node.value:
            raise ValueError("private string")
    names = "abs all any bool bytes callable chr dict divmod enumerate filter float frozenset hash hex int isinstance iter len list map max min next ord pow range repr reversed round set slice sorted str sum tuple type zip Exception ValueError IndexError KeyError RuntimeError TypeError AssertionError StopIteration".split()
    safe = {k:getattr(builtins,k) for k in names}
    safe.update(__import__=restricted_import, __build_class__=builtins.__build_class__)
    namespace = {"__builtins__":safe, "__name__":"solution"}
    exec(compile(tree,"solution","exec"),namespace)
    return namespace[name]

def canonical(x):
    if type(x) in (str, int, float, bool, type(None)):
        if type(x) is float:
            if not math.isfinite(x):
                raise ValueError("non-finite result")
            q = round(x, 9)
            return ("float", 0.0 if q == 0.0 else q)
        return (type(x).__name__, x)
    if type(x) is dict:
        return ("dict", sorted((canonical(k), canonical(v)) for k,v in x.items()))
    if type(x) in (list, tuple, set, frozenset):
        items = [canonical(i) for i in x]
        if isinstance(x, (set, frozenset)):
            items.sort()
        return (type(x).__name__, items)
    raise TypeError("unsupported result")

def same(a,b):
    if type(a) is not type(b):
        return False
    if isinstance(a,float):
        return math.isfinite(a) and math.isfinite(b) and abs(a-b)<=1e-6
    if isinstance(a,(tuple,list)):
        return len(a)==len(b) and all(same(i,j) for i,j in zip(a,b))
    if isinstance(a,dict):
        if len(a)!=len(b):
            return False
        ka = {json.dumps(canonical(k), allow_nan=False) for k in a}
        kb = {json.dumps(canonical(k), allow_nan=False) for k in b}
        return ka==kb and all(k in b and same(a[k],b[k]) for k in a)
    return canonical(a)==canonical(b)

def emit(**kw):
    print(json.dumps(kw,allow_nan=False),flush=True)

def cases():
    for x in request["edges"]:
        yield "edge",x
    gen = load(request["random"],"generate_random")
    for i in range(10):
        yield "random",gen((5,15,30)[i%3])
    for red in request["reds"]:
        if isinstance(red,str):
            attack = load(red,"generate_worst_case")
            for n in (10,25,50):
                yield "red",attack(n)
        else:
            for x in red:
                yield "red",x

def main():
    op = request["op"]
    if op=="generate":
        gen = load(request["code"],request["fn"])
        emit(status="OK",inputs=[gen(n) for n in request["sizes"]])
        return
    fn = load(request["code"],request["fn"])
    if op=="time":
        fn(copy.deepcopy(request["warm"]))
        times = []
        digest = hashlib.sha256()
        for x in request["batch"]:
            arg = copy.deepcopy(x)
            start = time.perf_counter()
            output = fn(arg)
            times.append((time.perf_counter()-start)*1000)
            digest.update(json.dumps(canonical((output,arg)),allow_nan=False).encode())
        emit(status="OK",time_ms=sum(times)/len(times),fingerprint=digest.hexdigest())
        return
    other = load(request["candidate"],request["fn"])
    for i,(layer,x) in enumerate(cases()):
        case = dict(layer=layer,index=i,input=x)
        emit(status="CHECK",case=case)
        left, right = copy.deepcopy(x), copy.deepcopy(x)
        expected, actual = fn(left), other(right)
        if not same(expected,actual) or not same(left,right):
            case.update(expected=repr(expected),actual=repr(actual))
            emit(status="MISMATCH",case=case)
            return
    emit(status="OK")

try:
    main()
except BaseException as exc:
    emit(status="ERROR",error=type(exc).__name__)
'''


def _child(timeout_sec, **payload):
    env = {k: os.environ[k] for k in ("SYSTEMROOT", "WINDIR") if k in os.environ}
    try:
        proc = subprocess.run([sys.executable, "-I", "-c", _WORKER],
                              input=json.dumps(payload, allow_nan=False).encode(),
                              capture_output=True, env=env, timeout=timeout_sec)
        raw, failure = proc.stdout, "ERROR"
    except subprocess.TimeoutExpired as exc:
        raw, failure = exc.stdout or b"", "TLE"
    case = None
    for line in raw.splitlines():
        try:
            result = json.loads(line)
        except ValueError:
            break
        if result["status"] == "CHECK":
            case = result["case"]
        else:
            if case and result["status"] == "ERROR":
                result["case"] = case
            return result
    return dict(status=failure, case=case)


def verify_equivalence(original_code, optimized_code, fn_name, edge_cases,
                       random_gen_code, red_gen_code, timeout_sec=3.0):
    reds = [red_gen_code] if isinstance(red_gen_code, str) else red_gen_code
    result = _child(timeout_sec, op="verify", code=original_code, candidate=optimized_code,
                    fn=fn_name, edges=edge_cases, random=random_gen_code, reds=reds)
    failure = None
    if result["status"] != "OK":
        failure = dict(result.get("case") or {}, status=result["status"],
                       error=result.get("error"))
    return dict(passed=failure is None, first_counterexample=failure)


def generate(code, sizes, fn="generate_worst_case", timeout_sec=2.0):
    result = _child(timeout_sec, op="generate", code=code, fn=fn, sizes=sizes)
    if result["status"] != "OK":
        raise ValueError("generator " + result.get("error", result["status"]))
    return result["inputs"]


def fit_empirical_exponent(points):
    def valid(x, floor):
        return type(x) in (int, float) and x > floor and math.isfinite(x)

    pairs = [(math.log(p["n"]), math.log(p["time_ms"])) for p in points
             if p.get("status") == "OK" and valid(p.get("n"), 0)
             and valid(p.get("time_ms"), 0.05)]
    tle = any(p.get("status") == "TLE" for p in points)
    unknown = dict(alpha=None, r2=None, estimated_class="TLE" if tle else "unknown")
    if len(set(x for x, y in pairs)) < 2:
        return unknown
    mx, my = (sum(col)/len(pairs) for col in zip(*pairs))
    xx = sum((x-mx)**2 for x,y in pairs)
    yy = sum((y-my)**2 for x,y in pairs)
    xy = sum((x-mx)*(y-my) for x,y in pairs)
    alpha = xy/xx
    r2 = min(1.0, xy**2/(xx*yy)) if yy else 1.0
    # Heuristic class thresholds aligned with web/src/lib/complexity.ts
    label = ("O(1) / O(log n)" if alpha < 0.35 else "O(n)" if alpha < 1.15
             else "O(n log n)" if alpha < 1.45 else "O(n^2)" if alpha < 2.45 else "O(n^3+)")
    return dict(alpha=alpha, r2=r2, estimated_class="TLE" if tle else label)


def measure(code, grid, suites, timeout_sec=2.0, fn="solve", fingerprints=None):
    """Each suite contains one warmup followed by one value per scale."""
    points = []
    for i, n in enumerate(grid, 1):
        result = _child(timeout_sec, op="time", code=code, fn=fn,
                        warm=suites[0][0], batch=[s[i] for s in suites])
        if fingerprints is not None and result["status"] == "OK":
            fingerprints[n] = result["fingerprint"]
        points.append(dict(n=n, status=result["status"], time_ms=result.get("time_ms")))
        if result["status"] != "OK":
            break
    fit = fit_empirical_exponent(points)
    return dict(points=points, alpha=fit["alpha"], r2=fit["r2"],
                max_n_ms=points[-1]["time_ms"] if points else None,
                tle_triggered=any(p["status"] == "TLE" for p in points))
