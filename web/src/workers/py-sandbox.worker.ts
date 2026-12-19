/// <reference lib="webworker" />

import type {
  SandboxWorkerRequest,
  SandboxWorkerResponse,
} from "@/lib/sandbox-logic";
import type { EquivalenceReport } from "@/lib/types";

const workerSelf = globalThis as unknown as DedicatedWorkerGlobalScope;

const PYODIDE_VERSION = "v0.27.5";
const PYODIDE_INDEX_URL = `https://cdn.jsdelivr.net/pyodide/${PYODIDE_VERSION}/full/`;
const PYODIDE_MJS_URL = `${PYODIDE_INDEX_URL}pyodide.mjs`;
const PYODIDE_JS_URL = `${PYODIDE_INDEX_URL}pyodide.js`;

interface PyodideGlobals {
  set(key: string, value: unknown): void;
  delete(key: string): void;
}

interface PyodideInstance {
  runPython(code: string): unknown;
  runPythonAsync(code: string): Promise<unknown>;
  globals: PyodideGlobals;
}

type LoadPyodideFn = (options: { indexURL: string }) => Promise<PyodideInstance>;

const PYTHON_HARNESS = `
import copy, hashlib
from decimal import Decimal
import inspect
import json
import math
import random
import time

_WCD_RANDOM_SCALES = [6, 7, 9, 12, 13, 17, 20, 127]
_WCD_RED_SCALES = [10, 35, 131]

def _wcd_summarize(val, max_len=140):
    try:
        s = repr(val)
    except Exception:
        s = "<unprintable>"
    if len(s) > max_len:
        return s[: max_len - 3] + "..."
    return s

def _wcd_deep_equal(a, b, tol=1e-6, _seen=None):
    if _seen is None:
        _seen = set()
    # 1. Strict bool check (before int, since bool subclasses int in Python)
    if isinstance(a, bool) or isinstance(b, bool):
        return type(a) is bool and type(b) is bool and a == b
    # 2. Numeric checks BEFORE \`a is b\` so NaN/Inf never pass via object identity
    if isinstance(a, (int, float)) or isinstance(b, (int, float)):
        if type(a) is not type(b):
            return False
        # Strict arbitrary-precision integer equality (never convert int-vs-int to float)
        if type(a) is int and type(b) is int:
            return a == b
        # Reject NaN and +/-Infinity
        if isinstance(a, float) and not math.isfinite(a):
            return False
        if isinstance(b, float) and not math.isfinite(b):
            return False
        # Exact decimal difference with absolute tolerance ONLY (never scaled by magnitude)
        da = Decimal.from_float(a) if isinstance(a, float) else Decimal(a)
        db = Decimal.from_float(b) if isinstance(b, float) else Decimal(b)
        return abs(da - db) <= Decimal(str(tol))
    if type(a) is not type(b):
        return False
    pair_key = (id(a), id(b))
    if pair_key in _seen:
        return True
    if isinstance(a, (list, tuple)):
        if len(a) != len(b):
            return False
        _seen.add(pair_key)
        return all(_wcd_deep_equal(x, y, tol, _seen) for x, y in zip(a, b))
    if isinstance(a, dict):
        if len(a) != len(b) or {_wcd_hash(k) for k in a} != {_wcd_hash(k) for k in b}:
            return False
        _seen.add(pair_key)
        return all(_wcd_deep_equal(a[k], b[k], tol, _seen) for k in a)
    if isinstance(a, (set, frozenset)):
        if len(a) != len(b):
            return False
        _seen.add(pair_key)
        b_list = list(b)
        used = [False] * len(b_list)
        for item_a in a:
            matched = False
            for idx, item_b in enumerate(b_list):
                if not used[idx] and _wcd_deep_equal(item_a, item_b, tol, _seen.copy()):
                    used[idx] = True
                    matched = True
                    break
            if not matched:
                return False
        return True
    try:
        return bool(a == b)
    except Exception:
        return False

def _wcd_arity(fn):
    sig = inspect.signature(fn)
    min_pos = 0
    max_pos = 0
    has_varargs = False
    for p in sig.parameters.values():
        if p.kind in (inspect.Parameter.POSITIONAL_ONLY, inspect.Parameter.POSITIONAL_OR_KEYWORD):
            max_pos += 1
            if p.default is inspect.Parameter.empty:
                min_pos += 1
        elif p.kind == inspect.Parameter.VAR_POSITIONAL:
            has_varargs = True
    return min_pos, max_pos, has_varargs

def _wcd_normalize_args(generated, min_pos, max_pos, has_varargs):
    if max_pos == 0 and not has_varargs:
        return ()
    if max_pos == 1 and not has_varargs:
        return (generated,)
    if isinstance(generated, (tuple, list)):
        if len(generated) >= min_pos and (has_varargs or len(generated) <= max_pos):
            return tuple(generated)
    return (generated,)

_WCD_BLOCKED_MODULES = frozenset({"js", "pyodide", "pyodide_js", "pyodide_http", "micropip"})

def _wcd_safe_import(name, globals=None, locals=None, fromlist=(), level=0):
    root = str(name).split(".", 1)[0]
    if root in _WCD_BLOCKED_MODULES:
        raise ImportError(f"Module '{name}' is blocked in the sandbox.")
    return __import__(name, globals, locals, fromlist, level)

def _wcd_user_builtins():
    b = dict(__builtins__) if isinstance(__builtins__, dict) else dict(vars(__builtins__))
    b["__import__"] = _wcd_safe_import
    return b

def _wcd_compile_target(code, fn_name):
    ns = {"__builtins__": _wcd_user_builtins()}
    exec(code, ns, ns)
    fn = ns.get(fn_name)
    if not callable(fn):
        raise ValueError(f"Function '{fn_name}' was not defined in the provided Python code.")
    return fn, _wcd_arity(fn)

def _wcd_compile_generator(code):
    ns = {"__builtins__": _wcd_user_builtins()}
    exec(code, ns, ns)
    for name in (
        "generate_worst_case",
        "generate_random",
        "generateWorstCase",
        "generateRandom",
        "generate",
        "gen",
    ):
        cand = ns.get(name)
        if callable(cand):
            return cand
    for name, val in ns.items():
        if not name.startswith("_") and callable(val) and not isinstance(val, type):
            return val
    raise ValueError("Generator code must define a callable (e.g. def generate_worst_case(n):).")

def _wcd_hash(value):
    def encode(x):
        if type(x) is float:
            if not math.isfinite(x):
                raise ValueError("Non-finite float result")
            q = round(x, 9)
            return ("float", 0.0 if q == 0.0 else q)
        if type(x) in (int, str, bool, type(None)):
            return (type(x).__name__, x)
        if isinstance(x, dict):
            return ("dict", sorted((encode(k), encode(v)) for k,v in x.items()))
        if isinstance(x, (list, tuple, set, frozenset)):
            items = [encode(v) for v in x]
            if isinstance(x, (set, frozenset)):
                items.sort()
            return (type(x).__name__, items)
        raise TypeError("Use synchronous functions and structured data")
    data = json.dumps(encode(value), allow_nan=False).encode()
    if len(data) > 8388608:
        raise ValueError("Comparison payload exceeds 8 MiB")
    return hashlib.sha256(data).hexdigest()

def _wcd_run_benchmark(code, fn_name, generator_code, n, seed=None):
    # Isolate Python global random module state across tasks
    saved_rng_state = random.getstate()
    try:
        fn, arity = _wcd_compile_target(code, fn_name)
        gen = _wcd_compile_generator(generator_code)

        if seed is not None:
            random.seed(int(seed))
        else:
            random.seed()
        raw = gen(int(n))
        base_args = _wcd_normalize_args(raw, *arity)
        snapshot_val = base_args[0] if len(base_args) == 1 else list(base_args)
        input_summary = _wcd_summarize(snapshot_val)

        # Reset RNG state before running target function so generator seeding never biases target
        random.seed()
        first_args = copy.deepcopy(base_args)
        t0 = time.perf_counter()
        output = fn(*first_args)
        first_ms = max(0.0, (time.perf_counter() - t0) * 1000.0)

        measured_ms = first_ms
        if first_ms < 1.0 and int(n) <= 50000:
            extra = 4
            total_ms = first_ms
            for _ in range(extra):
                cloned = copy.deepcopy(base_args)
                s = time.perf_counter()
                fn(*cloned)
                total_ms += max(0.0, (time.perf_counter() - s) * 1000.0)
            measured_ms = total_ms / (extra + 1)

        return json.dumps({
            "ok": True,
            "time_ms": round(measured_ms, 4),
            "inputSummary": input_summary,
            "inputHash": _wcd_hash(base_args),
            "outputHash": _wcd_hash((output, first_args)),
        })
    except Exception as exc:
        return json.dumps({
            "ok": False,
            "time_ms": None,
            "error": f"{type(exc).__name__}: {exc}",
        })
    finally:
        random.setstate(saved_rng_state)

def _wcd_run_equivalence(original_code, optimized_code, fn_name, edge_cases_json, random_gen_code, red_gen_code):
    saved_rng_state = random.getstate()
    try:
        random.seed()
        try:
            orig_fn, arity = _wcd_compile_target(original_code, fn_name)
            opt_fn, _ = _wcd_compile_target(optimized_code, fn_name)
        except Exception as exc:
            return json.dumps({
                "passed": False,
                "totalCases": 0,
                "passedCases": 0,
                "firstCounterexample": {
                    "layer": "edge",
                    "inputSummary": "Module compilation",
                    "expectedSummary": f"Valid Python implementation of {fn_name}",
                    "actualSummary": "Compile Error",
                    "error": f"{type(exc).__name__}: {exc}",
                },
            })

        cases = []
        # Layer 1: edge cases from edgeCasesJson (JSON array of argument arrays)
        trimmed_edge = (edge_cases_json or "").strip()
        if trimmed_edge:
            try:
                parsed_edge = json.loads(trimmed_edge)
                if not isinstance(parsed_edge, list):
                    raise ValueError("edgeCasesJson must be a JSON array of argument arrays.")
                for entry in parsed_edge:
                    args = tuple(entry) if isinstance(entry, list) else (entry,)
                    cases.append(("edge", args))
            except Exception as exc:
                return json.dumps({
                    "passed": False,
                    "totalCases": 0,
                    "passedCases": 0,
                    "firstCounterexample": {
                        "layer": "edge",
                        "inputSummary": _wcd_summarize(edge_cases_json),
                        "expectedSummary": "Valid JSON array of argument arrays",
                        "actualSummary": "Parse Error",
                        "error": f"{type(exc).__name__}: {exc}",
                    },
                })

        planned_total = len(cases) + len(_WCD_RANDOM_SCALES) + len(_WCD_RED_SCALES)

        # Layer 2: 8 distinct random sizes
        try:
            rand_gen = _wcd_compile_generator(random_gen_code)
        except Exception as exc:
            return json.dumps({
                "passed": False,
                "totalCases": planned_total,
                "passedCases": 0,
                "firstCounterexample": {
                    "layer": "random",
                    "inputSummary": "randomGenCode compilation",
                    "expectedSummary": "Valid random generator",
                    "actualSummary": "Compile Error",
                    "error": f"{type(exc).__name__}: {exc}",
                },
            })

        for n in _WCD_RANDOM_SCALES:
            try:
                raw = rand_gen(n)
                cases.append(("random", _wcd_normalize_args(raw, *arity)))
            except Exception as exc:
                return json.dumps({
                    "passed": False,
                    "totalCases": planned_total,
                    "passedCases": 0,
                    "firstCounterexample": {
                        "layer": "random",
                        "inputSummary": f"generate_random(n={n})",
                        "expectedSummary": "Valid generated input",
                        "actualSummary": "Generator Error",
                        "error": f"{type(exc).__name__}: {exc}",
                    },
                })

        # Layer 3: 3 scaled-down red inputs (n in [10, 35, 131])
        try:
            red_gen = _wcd_compile_generator(red_gen_code)
        except Exception as exc:
            return json.dumps({
                "passed": False,
                "totalCases": planned_total,
                "passedCases": 0,
                "firstCounterexample": {
                    "layer": "red_scaled",
                    "inputSummary": "redGenCode compilation",
                    "expectedSummary": "Valid red generator",
                    "actualSummary": "Compile Error",
                    "error": f"{type(exc).__name__}: {exc}",
                },
            })

        for n in _WCD_RED_SCALES:
            try:
                raw = red_gen(n)
                cases.append(("red_scaled", _wcd_normalize_args(raw, *arity)))
            except Exception as exc:
                return json.dumps({
                    "passed": False,
                    "totalCases": planned_total,
                    "passedCases": 0,
                    "firstCounterexample": {
                        "layer": "red_scaled",
                        "inputSummary": f"generate_worst_case(n={n})",
                        "expectedSummary": "Valid generated input",
                        "actualSummary": "Generator Error",
                        "error": f"{type(exc).__name__}: {exc}",
                    },
                })

        passed_cases = 0
        total_cases = len(cases)

        for layer, base_args in cases:
            snapshot_val = base_args[0] if len(base_args) == 1 else list(base_args)
            input_summary = _wcd_summarize(snapshot_val)

            # CRITICAL: Deep-copy input independently for original and optimized
            orig_args = copy.deepcopy(base_args)
            opt_args = copy.deepcopy(base_args)

            orig_err = None
            expected = None
            try:
                expected = orig_fn(*orig_args)
            except Exception as exc:
                orig_err = f"{type(exc).__name__}: {exc}"

            opt_err = None
            actual = None
            try:
                actual = opt_fn(*opt_args)
            except Exception as exc:
                opt_err = f"{type(exc).__name__}: {exc}"

            if orig_err is not None or opt_err is not None:
                return json.dumps({
                    "passed": False,
                    "totalCases": total_cases,
                    "passedCases": passed_cases,
                    "firstCounterexample": {
                        "layer": layer,
                        "inputSummary": input_summary,
                        "expectedSummary": f"Error({orig_err})" if orig_err else _wcd_summarize(expected),
                        "actualSummary": f"Error({opt_err})" if opt_err else _wcd_summarize(actual),
                        "error": opt_err or orig_err,
                    },
                })

            same_output = _wcd_deep_equal(expected, actual)
            if not same_output or not _wcd_deep_equal(orig_args, opt_args):
                counterexample = {
                    "layer": layer,
                    "inputSummary": input_summary,
                    "expectedSummary": _wcd_summarize(expected),
                    "actualSummary": _wcd_summarize(actual),
                }
                if same_output:
                    counterexample["error"] = "Post-call arguments differ."
                return json.dumps({
                    "passed": False,
                    "totalCases": total_cases,
                    "passedCases": passed_cases,
                    "firstCounterexample": counterexample,
                })

            passed_cases += 1

        return json.dumps({
            "passed": True,
            "totalCases": total_cases,
            "passedCases": passed_cases,
        })
    finally:
        random.setstate(saved_rng_state)
`;

let pyodidePromise: Promise<PyodideInstance> | null = null;

async function ensurePyodide(): Promise<PyodideInstance> {
  if (pyodidePromise) {
    return pyodidePromise;
  }

  pyodidePromise = (async () => {
    let loader: LoadPyodideFn | undefined;

    try {
      const mod = (await import(
        /* webpackIgnore: true */ PYODIDE_MJS_URL
      )) as { loadPyodide?: LoadPyodideFn };
      loader = mod.loadPyodide;
    } catch {
      // Fallback for classic workers where importScripts is available
      const scope = globalThis as unknown as {
        importScripts?: (...urls: string[]) => void;
        loadPyodide?: LoadPyodideFn;
      };
      if (typeof scope.importScripts === "function") {
        scope.importScripts(PYODIDE_JS_URL);
        loader = scope.loadPyodide;
      }
    }

    if (typeof loader !== "function") {
      throw new Error(
        `Failed to load Pyodide (${PYODIDE_VERSION}) from jsDelivr CDN.`
      );
    }

    const pyodide = await loader({ indexURL: PYODIDE_INDEX_URL });
    await pyodide.runPythonAsync(PYTHON_HARNESS);
    return pyodide;
  })().catch((err) => {
    pyodidePromise = null;
    throw err;
  });

  return pyodidePromise;
}

workerSelf.addEventListener("message", async (event: MessageEvent<SandboxWorkerRequest>) => {
  const msg = event.data;
  if (!msg || typeof msg !== "object" || typeof msg.id !== "string") {
    return;
  }

  try {
    const pyodide = await ensurePyodide();

    if (msg.type === "init") {
      const ready: SandboxWorkerResponse = { id: msg.id, type: "ready" };
      workerSelf.postMessage(ready);
      return;
    }

    if (msg.type === "benchmark") {
      pyodide.globals.set("_wcd_arg_code", msg.code);
      pyodide.globals.set("_wcd_arg_fn", msg.fnName);
      pyodide.globals.set("_wcd_arg_gen", msg.generatorCode);
      pyodide.globals.set("_wcd_arg_n", msg.n);
      pyodide.globals.set(
        "_wcd_arg_seed",
        typeof msg.seed === "number" && Number.isFinite(msg.seed) ? Math.trunc(msg.seed) : null
      );
      try {
        const rawJson = String(
          pyodide.runPython(
            "_wcd_run_benchmark(_wcd_arg_code, _wcd_arg_fn, _wcd_arg_gen, _wcd_arg_n, _wcd_arg_seed)"
          )
        );
        const parsed = JSON.parse(rawJson) as {
          ok: boolean;
          time_ms: number | null;
          inputSummary?: string;
          inputHash?: string;
          outputHash?: string;
          error?: string;
        };
        const response: SandboxWorkerResponse = {
          id: msg.id,
          type: "benchmark_result",
          ok: parsed.ok,
          time_ms: parsed.time_ms,
          inputSummary: parsed.inputSummary,
          inputHash: parsed.inputHash,
          outputHash: parsed.outputHash,
          error: parsed.error,
        };
        workerSelf.postMessage(response);
      } finally {
        pyodide.globals.delete("_wcd_arg_code");
        pyodide.globals.delete("_wcd_arg_fn");
        pyodide.globals.delete("_wcd_arg_gen");
        pyodide.globals.delete("_wcd_arg_n");
        pyodide.globals.delete("_wcd_arg_seed");
      }
      return;
    }

    if (msg.type === "equivalence") {
      pyodide.globals.set("_wcd_arg_orig", msg.originalCode);
      pyodide.globals.set("_wcd_arg_opt", msg.optimizedCode);
      pyodide.globals.set("_wcd_arg_fn", msg.fnName);
      pyodide.globals.set("_wcd_arg_edge", msg.edgeCasesJson);
      pyodide.globals.set("_wcd_arg_rand", msg.randomGenCode);
      pyodide.globals.set("_wcd_arg_red", msg.redGenCode);
      try {
        const rawJson = String(
          pyodide.runPython(
            "_wcd_run_equivalence(_wcd_arg_orig, _wcd_arg_opt, _wcd_arg_fn, _wcd_arg_edge, _wcd_arg_rand, _wcd_arg_red)"
          )
        );
        const report = JSON.parse(rawJson) as EquivalenceReport;
        const response: SandboxWorkerResponse = {
          id: msg.id,
          type: "equivalence_result",
          report,
        };
        workerSelf.postMessage(response);
      } finally {
        pyodide.globals.delete("_wcd_arg_orig");
        pyodide.globals.delete("_wcd_arg_opt");
        pyodide.globals.delete("_wcd_arg_fn");
        pyodide.globals.delete("_wcd_arg_edge");
        pyodide.globals.delete("_wcd_arg_rand");
        pyodide.globals.delete("_wcd_arg_red");
      }
      return;
    }
  } catch (err) {
    const response: SandboxWorkerResponse = {
      id: msg.id,
      type: "error",
      error: err instanceof Error ? `${err.name}: ${err.message}` : String(err),
    };
    workerSelf.postMessage(response);
  }
});
