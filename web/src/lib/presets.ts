import type { PresetProblem } from "./types";

export const PRESET_PROBLEMS: PresetProblem[] = [
  // =========================================================================
  // 1. Python: sliding_window_dup
  // =========================================================================
  {
    id: "sliding_window_dup",
    title: "Sliding Window Duplicate Scan",
    category: "Two Pointers / Hashing",
    language: "python",
    fnName: "longest_unique_window",
    description:
      "AI-generated sliding window tracker that uses a Python list (`x in window` + `window.pop(0)`), silently degrading from O(n) to O(n^2) on high-cardinality streams.",
    slowCode: `def longest_unique_window(nums):
    window = []
    best = 0
    for x in nums:
        while x in window:
            window.pop(0)
        window.append(x)
        if len(window) > best:
            best = len(window)
    return best`,
    randomGenCode: `import random

def generate_random(n):
    rng = random.Random(42 + n)
    domain = max(2, n // 2)
    return [rng.randint(0, domain) for _ in range(n)]`,
    edgeCasesJson: JSON.stringify([
      [[]],
      [[7]],
      [[5, 5, 5, 5, 5]],
      [[1, 2, 3, 2, 4, 5, 1]],
      [[-3, -1, 0, -1, 2, 3, 4]],
    ]),
    defaultScaleGrid: [250, 500, 1000, 2000, 4000],
    replayRounds: [
      {
        round: 1,
        redAttack: {
          round: 1,
          vulnerabilityType: "Quadratic List Membership & Head Pop in Sliding Window",
          hypothesis:
            "Every iteration performs `x in window` (O(|window|)) and `window.pop(0)` (O(|window|)). Feeding strictly distinct integers forces the window to grow monotonically to length n, causing n*(n-1)/2 linear scans.",
          predictedComplexity: "O(n^2)",
          generatorCode: `def generate_worst_case(n):
    # All unique values force window size to grow to n, triggering O(n) scan per element
    return list(range(n))`,
          scaleGrid: [250, 500, 1000, 2000, 4000],
          attackSummary:
            "Monotonically unique sequence [0..n-1] maximizes active window length on every membership check.",
          modelUsed: "deepseek-chat",
        },
        beforePoints: [
          { n: 250, time_ms: 5.4, status: "OK" },
          { n: 500, time_ms: 21.8, status: "OK" },
          { n: 1000, time_ms: 88.5, status: "OK" },
          { n: 2000, time_ms: 356.2, status: "OK" },
          { n: 4000, time_ms: 1442.0, status: "OK" },
        ],
        beforeFit: {
          alpha: 2.02,
          r2: 0.9998,
          estimatedClass: "O(n^2)",
          validPoints: 5,
          tleTriggered: false,
          maxOkN: 4000,
          maxOkMs: 1442.0,
        },
        bluePatch: {
          round: 1,
          optimizedCode: `from collections import deque

def longest_unique_window(nums):
    window = deque()
    best = 0
    for x in nums:
        while x in window:
            window.popleft()
        window.append(x)
        if len(window) > best:
            best = len(window)
    return best`,
          dataStructureUsed: "collections.deque (Partial Fix)",
          algorithmChange:
            "Replaced list.pop(0) with deque.popleft() for O(1) eviction, but retained linear `x in window` membership scans.",
          expectedComplexity: "O(n) amortized (flawed under unique streams)",
          rationale:
            "Swapped the Python list for a double-ended queue to remove head-shift overhead during duplicate eviction.",
          modelUsed: "gemini-3.5-flash",
        },
        equivalence: {
          passed: true,
          totalCases: 16,
          passedCases: 16,
        },
        afterPoints: [
          { n: 250, time_ms: 4.9, status: "OK" },
          { n: 500, time_ms: 19.6, status: "OK" },
          { n: 1000, time_ms: 79.1, status: "OK" },
          { n: 2000, time_ms: 318.4, status: "OK" },
          { n: 4000, time_ms: 1284.7, status: "OK" },
        ],
        afterFit: {
          alpha: 2.01,
          r2: 0.9998,
          estimatedClass: "O(n^2)",
          validPoints: 5,
          tleTriggered: false,
          maxOkN: 4000,
          maxOkMs: 1284.7,
        },
        speedup: 1.12,
        status: "no_improvement",
      },
      {
        round: 2,
        redAttack: {
          round: 2,
          vulnerabilityType: "Linear Membership Check Inside Deque (`x in deque`)",
          hypothesis:
            "Although `deque.popleft()` is O(1), `x in window` still performs an O(n) linear scan across the deque. Interleaving a long unique prefix with repeated tail collisions keeps the deque near length n/2 while still forcing worst-case full scans.",
          predictedComplexity: "O(n^2)",
          generatorCode: `def generate_worst_case(n):
    # Long unique prefix + repeated near-tail duplicates keep deque huge while failing membership scans
    half = max(1, n // 2)
    return [i % half for i in range(n)]`,
          scaleGrid: [250, 500, 1000, 2000, 4000],
          attackSummary:
            "Cyclic half-window stream sustains a large deque while triggering repeated linear membership scans.",
          modelUsed: "deepseek-chat",
        },
        beforePoints: [
          { n: 250, time_ms: 4.6, status: "OK" },
          { n: 500, time_ms: 18.5, status: "OK" },
          { n: 1000, time_ms: 74.8, status: "OK" },
          { n: 2000, time_ms: 301.0, status: "OK" },
          { n: 4000, time_ms: 1210.5, status: "OK" },
        ],
        beforeFit: {
          alpha: 2.01,
          r2: 0.9999,
          estimatedClass: "O(n^2)",
          validPoints: 5,
          tleTriggered: false,
          maxOkN: 4000,
          maxOkMs: 1210.5,
        },
        bluePatch: {
          round: 2,
          optimizedCode: `def longest_unique_window(nums):
    seen = set()
    left = 0
    best = 0
    for right, x in enumerate(nums):
        while x in seen:
            seen.remove(nums[left])
            left += 1
        seen.add(x)
        window_len = right - left + 1
        if window_len > best:
            best = window_len
    return best`,
          dataStructureUsed: "HashSet + Two Pointers",
          algorithmChange:
            "Replaced deque linear membership scan with O(1) HashSet lookup and monotonic left/right indices.",
          expectedComplexity: "O(n)",
          rationale:
            "Each element enters and leaves the `seen` HashSet at most once, guaranteeing O(1) amortized membership and eviction regardless of key cardinality.",
          modelUsed: "gemini-3.5-flash",
        },
        equivalence: {
          passed: true,
          totalCases: 16,
          passedCases: 16,
        },
        afterPoints: [
          { n: 250, time_ms: 0.12, status: "OK" },
          { n: 500, time_ms: 0.25, status: "OK" },
          { n: 1000, time_ms: 0.51, status: "OK" },
          { n: 2000, time_ms: 1.05, status: "OK" },
          { n: 4000, time_ms: 2.14, status: "OK" },
        ],
        afterFit: {
          alpha: 1.04,
          r2: 0.9997,
          estimatedClass: "O(n)",
          validPoints: 5,
          tleTriggered: false,
          maxOkN: 4000,
          maxOkMs: 2.14,
        },
        speedup: 565.65,
        status: "blue_won",
      },
    ],
  },

  // =========================================================================
  // 2. Python: range_sum_updates
  // =========================================================================
  {
    id: "range_sum_updates",
    title: "Dynamic Range Sum with Point Updates",
    category: "Range Query / Fenwick Tree",
    language: "python",
    fnName: "process_range_queries",
    description:
      "Naive slice-based range aggregation that executes `sum(arr[l:r+1])` interleaved with point updates, collapsing to O(n*q) under wide-range workloads.",
    slowCode: `def process_range_queries(nums, ops):
    arr = list(nums)
    out = []
    for op in ops:
        if op[0] == "update":
            arr[op[1]] = op[2]
        elif op[0] == "sum":
            out.append(sum(arr[op[1]:op[2] + 1]))
    return out`,
    randomGenCode: `import random

def generate_random(n):
    rng = random.Random(101 + n)
    nums = [rng.randint(-50, 50) for _ in range(n)]
    ops = []
    for _ in range(n):
        if rng.random() < 0.4:
            ops.append(["update", rng.randrange(n), rng.randint(-50, 50)])
        else:
            a = rng.randrange(n)
            b = rng.randrange(n)
            l, r = (a, b) if a <= b else (b, a)
            ops.append(["sum", l, r])
    return (nums, ops)`,
    edgeCasesJson: JSON.stringify([
      [[10], [["sum", 0, 0], ["update", 0, -4], ["sum", 0, 0]]],
      [[1, 2, 3, 4], [["sum", 0, 3], ["update", 2, 10], ["sum", 1, 3], ["sum", 2, 2]]],
      [[0, 0, 0], [["update", 1, 5], ["update", 1, -2], ["sum", 0, 2]]],
    ]),
    defaultScaleGrid: [250, 500, 1000, 2000, 4000],
    replayRounds: [
      {
        round: 1,
        redAttack: {
          round: 1,
          vulnerabilityType: "Repeated Full-Slice Summation on Interleaved Updates",
          hypothesis:
            "Each `sum` operation slices and sums `arr[l:r+1]` in O(n) time, and interleaved point updates invalidate any static prefix-sum cache. Alternating boundary point updates with full-span `[0, n-1]` queries forces O(n^2) total work.",
          predictedComplexity: "O(n * q)",
          generatorCode: `def generate_worst_case(n):
    nums = [(i * 7) % 100 for i in range(n)]
    ops = []
    for i in range(n):
        if i % 2 == 0:
            ops.append(["update", i % n, (i * 13) % 97])
        else:
            ops.append(["sum", 0, n - 1])
    return (nums, ops)`,
          scaleGrid: [250, 500, 1000, 2000, 4000],
          attackSummary:
            "Alternates point updates with full-array `[0, n-1]` range sums across n operations.",
          modelUsed: "deepseek-chat",
        },
        beforePoints: [
          { n: 250, time_ms: 4.8, status: "OK" },
          { n: 500, time_ms: 19.4, status: "OK" },
          { n: 1000, time_ms: 78.6, status: "OK" },
          { n: 2000, time_ms: 318.9, status: "OK" },
          { n: 4000, time_ms: 1294.2, status: "OK" },
        ],
        beforeFit: {
          alpha: 2.02,
          r2: 0.9999,
          estimatedClass: "O(n^2)",
          validPoints: 5,
          tleTriggered: false,
          maxOkN: 4000,
          maxOkMs: 1294.2,
        },
        bluePatch: {
          round: 1,
          optimizedCode: `def process_range_queries(nums, ops):
    n = len(nums)
    arr = list(nums)
    bit = [0] * (n + 1)

    for i, val in enumerate(arr, start=1):
        bit[i] += val
        parent = i + (i & -i)
        if parent <= n:
            bit[parent] += bit[i]

    def add(idx, delta):
        i = idx + 1
        while i <= n:
            bit[i] += delta
            i += i & -i

    def prefix_sum(idx):
        total = 0
        i = idx + 1
        while i > 0:
            total += bit[i]
            i -= i & -i
        return total

    out = []
    for op in ops:
        if op[0] == "update":
            idx, new_val = op[1], op[2]
            delta = new_val - arr[idx]
            if delta != 0:
                arr[idx] = new_val
                add(idx, delta)
        elif op[0] == "sum":
            l, r = op[1], op[2]
            res = prefix_sum(r) - (prefix_sum(l - 1) if l > 0 else 0)
            out.append(res)
    return out`,
          dataStructureUsed: "Fenwick Tree (Binary Indexed Tree)",
          algorithmChange:
            "Replaced O(n) slice summation with O(n) linear-time BIT construction and O(log n) point updates & prefix sums.",
          expectedComplexity: "O(n + q log n)",
          rationale:
            "A Fenwick Tree maintains partial prefix aggregates over powers of two, turning every interleaved update and arbitrary range sum into O(log n) bit-manipulation hops while preserving exact integer sums.",
          modelUsed: "gemini-3.5-flash",
        },
        equivalence: {
          passed: true,
          totalCases: 14,
          passedCases: 14,
        },
        afterPoints: [
          { n: 250, time_ms: 0.38, status: "OK" },
          { n: 500, time_ms: 0.84, status: "OK" },
          { n: 1000, time_ms: 1.82, status: "OK" },
          { n: 2000, time_ms: 3.95, status: "OK" },
          { n: 4000, time_ms: 8.64, status: "OK" },
        ],
        afterFit: {
          alpha: 1.12,
          r2: 0.9996,
          estimatedClass: "O(n log n)",
          validPoints: 5,
          tleTriggered: false,
          maxOkN: 4000,
          maxOkMs: 8.64,
        },
        speedup: 149.79,
        status: "blue_won",
      },
    ],
  },

  // =========================================================================
  // 3. Python: prefix_log_search
  // =========================================================================
  {
    id: "prefix_log_search",
    title: "Log Stream Prefix Search",
    category: "Strings / Trie",
    language: "python",
    fnName: "count_prefix_matches",
    description:
      "Linear `startswith()` scan over every log key for every prefix query, exploding to O(n * q * L) when logs share long hierarchical service namespaces.",
    slowCode: `def count_prefix_matches(words, prefixes):
    results = []
    for p in prefixes:
        count = 0
        for w in words:
            if w.startswith(p):
                count += 1
        results.append(count)
    return results`,
    randomGenCode: `import random

def generate_random(n):
    rng = random.Random(202 + n)
    roots = ["svc_auth_", "svc_pay_", "svc_edge_", "svc_ml_"]
    words = [
        rng.choice(roots) + "".join(rng.choice("abcd") for _ in range(4))
        for _ in range(n)
    ]
    prefixes = [
        rng.choice(roots) + "".join(rng.choice("abcd") for _ in range(rng.randint(0, 3)))
        for _ in range(n)
    ]
    return (words, prefixes)`,
    edgeCasesJson: JSON.stringify([
      [[], ["a", ""]],
      [["alpha", "alpine", "beta"], ["", "al", "alp", "gamma"]],
      [["dup", "dup", "duplication"], ["dup", "dupl"]],
    ]),
    defaultScaleGrid: [200, 400, 800, 1600, 3200],
    replayRounds: [
      {
        round: 1,
        redAttack: {
          round: 1,
          vulnerabilityType: "Quadratic Linear `startswith` Scan with Long Shared Prefixes",
          hypothesis:
            "Every query scans all n words and calls `w.startswith(p)`. When all log keys share a 48-character hierarchical namespace prefix and diverge only at the final character, every mismatch compares nearly the entire prefix length L, yielding O(n * q * L).",
          predictedComplexity: "O(n * q * L)",
          generatorCode: `def generate_worst_case(n):
    shared = "prod_us_east_1_gateway_telemetry_cluster_v4_"
    words = [shared + f"{i % 10:02d}_req_{i}" for i in range(n)]
    prefixes = [shared + f"{i % 10:02d}_req" for i in range(n)]
    return (words, prefixes)`,
          scaleGrid: [200, 400, 800, 1600, 3200],
          attackSummary:
            "Generates n log keys and n queries sharing a 44-char namespace prefix that only diverges near the tail.",
          modelUsed: "deepseek-chat",
        },
        beforePoints: [
          { n: 200, time_ms: 8.2, status: "OK" },
          { n: 400, time_ms: 33.4, status: "OK" },
          { n: 800, time_ms: 135.8, status: "OK" },
          { n: 1600, time_ms: 549.6, status: "OK" },
          { n: 3200, time_ms: null, status: "TLE", error: "Execution exceeded 1500ms timeout" },
        ],
        beforeFit: {
          alpha: 2.02,
          r2: 0.9999,
          estimatedClass: "O(n^2)",
          validPoints: 4,
          tleTriggered: true,
          maxOkN: 1600,
          maxOkMs: 549.6,
        },
        bluePatch: {
          round: 1,
          optimizedCode: `def count_prefix_matches(words, prefixes):
    # Compact dict-based Trie: node["#"] tracks number of words passing through this prefix
    root = {"#": 0}
    for w in words:
        node = root
        node["#"] += 1
        for ch in w:
            nxt = node.get(ch)
            if nxt is None:
                nxt = {"#": 0}
                node[ch] = nxt
            node = nxt
            node["#"] += 1

    results = []
    for p in prefixes:
        node = root
        for ch in p:
            node = node.get(ch)
            if node is None:
                break
        results.append(node["#"] if node is not None else 0)
    return results`,
          dataStructureUsed: "Prefix Trie (Counting Dictionary Tree)",
          algorithmChange:
            "Indexed all log strings once into a prefix-counting Trie so each query resolves in O(|prefix|) independent of corpus size n.",
          expectedComplexity: "O((n + q) * L)",
          rationale:
            "Storing cumulative word counts at each Trie node decouples query latency from the number of words n, even when every key shares a long namespace prefix, and handles empty prefixes via root['#'].",
          modelUsed: "gemini-3.5-flash",
        },
        equivalence: {
          passed: true,
          totalCases: 14,
          passedCases: 14,
        },
        afterPoints: [
          { n: 200, time_ms: 1.45, status: "OK" },
          { n: 400, time_ms: 2.96, status: "OK" },
          { n: 800, time_ms: 6.08, status: "OK" },
          { n: 1600, time_ms: 12.42, status: "OK" },
          { n: 3200, time_ms: 25.35, status: "OK" },
        ],
        afterFit: {
          alpha: 1.03,
          r2: 0.9999,
          estimatedClass: "O(n)",
          validPoints: 5,
          tleTriggered: false,
          maxOkN: 3200,
          maxOkMs: 25.35,
        },
        speedup: 59.17,
        status: "blue_won",
      },
    ],
  },

  // =========================================================================
  // 4. Python: stream_top_k
  // =========================================================================
  {
    id: "stream_top_k",
    title: "Streaming Top-K Leaderboard",
    category: "Priority Queue / Heap",
    language: "python",
    fnName: "running_kth_largest",
    description:
      "Calls `sort(reverse=True)` on the entire growing score history after every stream event, exploding to O(n^2 log n) on adversarial unsorted streams.",
    slowCode: `def running_kth_largest(scores, k):
    if k <= 0:
        return []
    seen = []
    out = []
    for s in scores:
        seen.append(s)
        seen.sort(reverse=True)
        if len(seen) >= k:
            out.append(seen[k - 1])
    return out`,
    randomGenCode: `import random

def generate_random(n):
    rng = random.Random(303 + n)
    scores = [rng.randint(-1000, 1000) for _ in range(n)]
    k = max(1, min(8, n // 3))
    return (scores, k)`,
    edgeCasesJson: JSON.stringify([
      [[], 3],
      [[5, 2, 9], 0],
      [[5, 2], 5],
      [[4, 5, 8, 2, 3, 5, 10, 9, 4], 3],
      [[-5, -1, -10, -1, 0], 2],
    ]),
    defaultScaleGrid: [250, 500, 1000, 2000, 4000],
    replayRounds: [
      {
        round: 1,
        redAttack: {
          round: 1,
          vulnerabilityType: "Full-History Re-Sort on Every Stream Insertion",
          hypothesis:
            "Sorting the accumulated list on every insertion costs O(i log i) per step when Timsort cannot exploit pre-sorted runs. Generating a pseudo-random non-monotonic wave breaks Timsort's natural runs and drives total runtime to O(n^2 log n).",
          predictedComplexity: "O(n^2 log n)",
          generatorCode: `def generate_worst_case(n):
    # Deterministic bit-mixed non-monotonic sequence defeats Timsort natural-run optimization
    scores = [((i * 2654435761) ^ (i >> 3)) & 0xFFFFF for i in range(n)]
    k = max(1, min(32, n // 4))
    return (scores, k)`,
          scaleGrid: [250, 500, 1000, 2000, 4000],
          attackSummary:
            "Hash-scrambled non-monotonic score stream breaks Timsort runs and forces O(n^2 log n) repeated sorting.",
          modelUsed: "deepseek-chat",
        },
        beforePoints: [
          { n: 250, time_ms: 4.1, status: "OK" },
          { n: 500, time_ms: 17.9, status: "OK" },
          { n: 1000, time_ms: 78.4, status: "OK" },
          { n: 2000, time_ms: 344.2, status: "OK" },
          { n: 4000, time_ms: null, status: "TLE", error: "Execution exceeded 1500ms timeout" },
        ],
        beforeFit: {
          alpha: 2.13,
          r2: 0.9999,
          estimatedClass: "O(n^2)",
          validPoints: 4,
          tleTriggered: true,
          maxOkN: 2000,
          maxOkMs: 344.2,
        },
        bluePatch: {
          round: 1,
          optimizedCode: `import heapq

def running_kth_largest(scores, k):
    if k <= 0:
        return []
    min_heap = []
    out = []
    for s in scores:
        if len(min_heap) < k:
            heapq.heappush(min_heap, s)
        elif s > min_heap[0]:
            heapq.heapreplace(min_heap, s)
        if len(min_heap) == k:
            out.append(min_heap[0])
    return out`,
          dataStructureUsed: "Min-Heap (heapq)",
          algorithmChange:
            "Replaced per-element full list sorting with a fixed-size k Min-Heap whose root always holds the k-th largest score.",
          expectedComplexity: "O(n log k)",
          rationale:
            "Only the top k elements affect the k-th largest value. Maintaining a size-k min-heap via `heappush` and `heapreplace` reduces per-event cost from O(n log n) to O(log k) with O(k) memory.",
          modelUsed: "gemini-3.5-flash",
        },
        equivalence: {
          passed: true,
          totalCases: 16,
          passedCases: 16,
        },
        afterPoints: [
          { n: 250, time_ms: 0.14, status: "OK" },
          { n: 500, time_ms: 0.29, status: "OK" },
          { n: 1000, time_ms: 0.61, status: "OK" },
          { n: 2000, time_ms: 1.24, status: "OK" },
          { n: 4000, time_ms: 2.52, status: "OK" },
        ],
        afterFit: {
          alpha: 1.04,
          r2: 0.9999,
          estimatedClass: "O(n)",
          validPoints: 5,
          tleTriggered: false,
          maxOkN: 4000,
          maxOkMs: 2.52,
        },
        speedup: 595.24,
        status: "blue_won",
      },
    ],
  },

  // =========================================================================
  // 5. JavaScript: queue_dedup_shift
  // =========================================================================
  {
    id: "queue_dedup_shift",
    title: "Event Queue Deduplication (`Array.shift`)",
    category: "Queue / Amortized O(1)",
    language: "javascript",
    fnName: "processEventQueue",
    description:
      "Classic Node/browser event deduplicator using `queue.includes()` and `queue.shift()`, triggering O(n^2) linear scans and array re-indexing under full windows.",
    slowCode: `function processEventQueue(events, maxWindow) {
  if (maxWindow <= 0) {
    return [0, 0, 0];
  }
  const queue = [];
  let accepted = 0;
  let evicted = 0;
  for (let i = 0; i < events.length; i++) {
    const evt = events[i];
    if (queue.includes(evt)) {
      continue;
    }
    queue.push(evt);
    accepted += 1;
    if (queue.length > maxWindow) {
      queue.shift();
      evicted += 1;
    }
  }
  return [accepted, evicted, queue.length];
}`,
    randomGenCode: `function generateRandom(n) {
  let seed = 404 + n;
  const nextInt = (max) => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed % max;
  };
  const domain = Math.max(2, Math.floor(n * 0.6));
  const events = new Array(n);
  for (let i = 0; i < n; i++) {
    events[i] = nextInt(domain);
  }
  const maxWindow = Math.max(1, Math.floor(n / 3));
  return [events, maxWindow];
}`,
    edgeCasesJson: JSON.stringify([
      [[], 5],
      [[1, 2, 3], 0],
      [[1, 1, 1, 1], 2],
      [[1, 2, 3, 2, 4, 1, 5], 3],
      [["a", "b", "a", "c", "d", "b"], 2],
    ]),
    defaultScaleGrid: [2000, 5000, 10000, 20000, 40000],
    replayRounds: [
      {
        round: 1,
        redAttack: {
          round: 1,
          vulnerabilityType: "Quadratic `Array.includes()` + `Array.shift()` Re-Indexing",
          hypothesis:
            "Setting `maxWindow = Math.floor(n / 2)` and feeding n distinct event IDs keeps the queue permanently saturated at length n/2. Every single event triggers a full O(n/2) `includes()` miss followed by an O(n/2) `shift()` element relocation.",
          predictedComplexity: "O(n^2)",
          generatorCode: `function generateWorstCase(n) {
  const events = new Array(n);
  for (let i = 0; i < n; i++) {
    events[i] = i;
  }
  const maxWindow = Math.max(1, Math.floor(n / 2));
  return [events, maxWindow];
}`,
          scaleGrid: [2000, 5000, 10000, 20000, 40000],
          attackSummary:
            "Feeds n unique IDs with maxWindow = n/2 to saturate both linear membership scans and Array.shift() copies.",
          modelUsed: "deepseek-chat",
        },
        beforePoints: [
          { n: 2000, time_ms: 2.6, status: "OK" },
          { n: 5000, time_ms: 16.4, status: "OK" },
          { n: 10000, time_ms: 66.2, status: "OK" },
          { n: 20000, time_ms: 268.5, status: "OK" },
          { n: 40000, time_ms: 1086.0, status: "OK" },
        ],
        beforeFit: {
          alpha: 2.01,
          r2: 0.9999,
          estimatedClass: "O(n^2)",
          validPoints: 5,
          tleTriggered: false,
          maxOkN: 40000,
          maxOkMs: 1086.0,
        },
        bluePatch: {
          round: 1,
          optimizedCode: `function processEventQueue(events, maxWindow) {
  if (maxWindow <= 0) {
    return [0, 0, 0];
  }
  const capacity = Math.min(maxWindow, Math.max(1, events.length));
  const ring = new Array(capacity);
  const active = new Set();
  let head = 0;
  let size = 0;
  let accepted = 0;
  let evicted = 0;

  for (let i = 0; i < events.length; i++) {
    const evt = events[i];
    if (active.has(evt)) {
      continue;
    }
    accepted += 1;
    if (size === maxWindow) {
      const oldest = ring[head];
      active.delete(oldest);
      ring[head] = evt;
      head = (head + 1) % capacity;
      evicted += 1;
    } else {
      const tail = (head + size) % capacity;
      ring[tail] = evt;
      size += 1;
    }
    active.add(evt);
  }
  return [accepted, evicted, size];
}`,
          dataStructureUsed: "Head-Index Ring Queue + Set",
          algorithmChange:
            "Replaced Array.includes() with Set.has() and Array.shift() with a fixed-capacity circular buffer ring.",
          expectedComplexity: "O(n)",
          rationale:
            "A circular ring buffer tracks FIFO eviction order in O(1) without shifting elements, while the companion Set answers deduplication queries in O(1) average time.",
          modelUsed: "gemini-3.5-flash",
        },
        equivalence: {
          passed: true,
          totalCases: 16,
          passedCases: 16,
        },
        afterPoints: [
          { n: 2000, time_ms: 0.24, status: "OK" },
          { n: 5000, time_ms: 0.61, status: "OK" },
          { n: 10000, time_ms: 1.24, status: "OK" },
          { n: 20000, time_ms: 2.52, status: "OK" },
          { n: 40000, time_ms: 5.18, status: "OK" },
        ],
        afterFit: {
          alpha: 1.02,
          r2: 0.9999,
          estimatedClass: "O(n)",
          validPoints: 5,
          tleTriggered: false,
          maxOkN: 40000,
          maxOkMs: 5.18,
        },
        speedup: 209.65,
        status: "blue_won",
      },
    ],
  },

  // =========================================================================
  // 6. JavaScript: subarray_target_sum
  // =========================================================================
  {
    id: "subarray_target_sum",
    title: "Subarray Sum Equals Target Counter",
    category: "Prefix Sum / HashMap",
    language: "javascript",
    fnName: "countSubarraysWithSum",
    description:
      "Brute-force nested loops enumerating all O(n^2) contiguous subarrays, where negative values also trap naive two-pointer optimizations into equivalence failures.",
    slowCode: `function countSubarraysWithSum(nums, target) {
  let count = 0;
  for (let i = 0; i < nums.length; i++) {
    let running = 0;
    for (let j = i; j < nums.length; j++) {
      running += nums[j];
      if (running === target) {
        count += 1;
      }
    }
  }
  return count;
}`,
    randomGenCode: `function generateRandom(n) {
  let seed = 505 + n;
  const nextInt = (max) => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed % max;
  };
  const nums = new Array(n);
  for (let i = 0; i < n; i++) {
    nums[i] = nextInt(7) - 3;
  }
  const target = nextInt(5) - 2;
  return [nums, target];
}`,
    edgeCasesJson: JSON.stringify([
      [[], 0],
      [[0], 0],
      [[1, 1, 1], 2],
      [[1, -1, 1, -1, 1], 0],
      [[3, 4, 7, 2, -3, 1, 4, 2], 7],
    ]),
    defaultScaleGrid: [2000, 5000, 10000, 20000, 40000],
    replayRounds: [
      {
        round: 1,
        redAttack: {
          round: 1,
          vulnerabilityType: "Nested O(n^2) Subarray Enumeration with Negative Oscillations",
          hypothesis:
            "Double nested loops perform n*(n+1)/2 additions regardless of values. Alternating +1/-1 values with target=0 exercises maximal prefix-sum collisions and exposes any invalid non-negative sliding-window shortcut during equivalence testing.",
          predictedComplexity: "O(n^2)",
          generatorCode: `function generateWorstCase(n) {
  const nums = new Array(n);
  for (let i = 0; i < n; i++) {
    nums[i] = i % 2 === 0 ? 1 : -1;
  }
  return [nums, 0];
}`,
          scaleGrid: [2000, 5000, 10000, 20000, 40000],
          attackSummary:
            "Alternating [+1, -1, ...] array with target=0 maximizes quadratic loop work and guards against broken sliding-window shortcuts.",
          modelUsed: "deepseek-chat",
        },
        beforePoints: [
          { n: 2000, time_ms: 2.4, status: "OK" },
          { n: 5000, time_ms: 14.9, status: "OK" },
          { n: 10000, time_ms: 60.1, status: "OK" },
          { n: 20000, time_ms: 242.0, status: "OK" },
          { n: 40000, time_ms: 974.6, status: "OK" },
        ],
        beforeFit: {
          alpha: 2.01,
          r2: 0.9999,
          estimatedClass: "O(n^2)",
          validPoints: 5,
          tleTriggered: false,
          maxOkN: 40000,
          maxOkMs: 974.6,
        },
        bluePatch: {
          round: 1,
          optimizedCode: `function countSubarraysWithSum(nums, target) {
  const prefixFreq = new Map();
  prefixFreq.set(0, 1);
  let prefix = 0;
  let count = 0;

  for (let i = 0; i < nums.length; i++) {
    prefix += nums[i];
    const needed = prefix - target;
    const hits = prefixFreq.get(needed);
    if (hits !== undefined) {
      count += hits;
    }
    prefixFreq.set(prefix, (prefixFreq.get(prefix) ?? 0) + 1);
  }
  return count;
}`,
          dataStructureUsed: "Prefix Sum HashMap (Map)",
          algorithmChange:
            "Eliminated the inner loop by accumulating running prefix sums and counting matching historical prefixes in an O(1) JS Map.",
          expectedComplexity: "O(n)",
          rationale:
            "Any subarray nums[l..r] sums to target iff prefix[r+1] - prefix[l] === target. Counting prior occurrences of `prefix - target` in a Map works identically with negative numbers and zeros in strict O(n) time.",
          modelUsed: "gemini-3.5-flash",
        },
        equivalence: {
          passed: true,
          totalCases: 16,
          passedCases: 16,
        },
        afterPoints: [
          { n: 2000, time_ms: 0.14, status: "OK" },
          { n: 5000, time_ms: 0.36, status: "OK" },
          { n: 10000, time_ms: 0.72, status: "OK" },
          { n: 20000, time_ms: 1.46, status: "OK" },
          { n: 40000, time_ms: 2.98, status: "OK" },
        ],
        afterFit: {
          alpha: 1.02,
          r2: 0.9999,
          estimatedClass: "O(n)",
          validPoints: 5,
          tleTriggered: false,
          maxOkN: 40000,
          maxOkMs: 2.98,
        },
        speedup: 327.05,
        status: "blue_won",
      },
    ],
  },
];

export function getPresetById(id: string): PresetProblem {
  return PRESET_PROBLEMS.find((preset) => preset.id === id) ?? PRESET_PROBLEMS[0];
}
