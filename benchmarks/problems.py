"""WorstCaseBench-12. solve(x) takes a single JSON value."""
from dataclasses import dataclass
from textwrap import indent


@dataclass(frozen=True)
class Problem:
    id: str
    title: str
    category: str
    slow_code: str
    reference_fast_code: str
    scale_grid: list
    random_input_gen_code: str
    edge_cases: list
    red_code: str
    structure: str
    target_fn_name: str = "solve"


PROBLEMS = []


def add(pid, title, category, structure, random_body, attack, slow, fast,
        edges=None, grid=(250, 500, 1000, 2000, 4000)):
    def function(name, arg, body):
        return f"def {name}({arg}):\n" + indent(body.strip(), "    ") + "\n"

    PROBLEMS.append(Problem(
        pid, title, category, function("solve", "x", slow), function("solve", "x", fast),
        list(grid), "import random\n" + function("generate_random", "n", random_body),
        edges or [[], [1], [7]*6, [-1, 0, 3, -1]],
        function("generate_worst_case", "n", attack), structure))


nums = "return [random.randint(-n, n) for _ in range(n)]"
distinct = "return list(range(n))"

add("p01_sliding_dup", "Sliding Window Duplicate Check", "hash_set", "last index map",
    nums, distinct, """
k = len(x)//2
return any(v in x[max(0,i-k):i] for i,v in enumerate(x))
""", """
last = {}
for i,v in enumerate(x):
    if v in last and i-last[v] <= len(x)//2:
        return True
    last[v] = i
return False
""")

add("p02_logs", "Stable Log Deduplication", "hash_set", "ordered dict",
    "return [str(random.randrange(50)) for _ in range(n)]",
    "return [str(i) for i in range(n)]", """
seen = []
for s in x:
    if s not in seen:
        seen.append(s)
return seen
""", "return list(dict.fromkeys(x))", [[], ["a"], [""]*5, ["z","a","z"]])

add("p03_max", "Half-width Sliding Maximum", "window", "monotonic deque",
    nums, distinct, """
k = max(1,len(x)//2)
return [max(x[i:i+k]) for i in range(len(x)-k+1)]
""", """
from collections import deque
q, out = deque(), []
k = max(1,len(x)//2)
for i,v in enumerate(x):
    if q and q[0] <= i-k:
        q.popleft()
    while q and x[q[-1]] <= v:
        q.pop()
    q.append(i)
    if i >= k-1:
        out.append(x[q[0]])
return out
""")

add("p04_next", "Next Strictly Greater Value", "window", "monotonic stack",
    nums, "return list(range(n,0,-1))", """
out = []
for i,v in enumerate(x):
    for j in range(i+1,len(x)):
        if x[j] > v:
            out.append(x[j])
            break
    else:
        out.append(None)
return out
""", """
out, stack = [None]*len(x), []
for i,v in enumerate(x):
    while stack and x[stack[-1]] < v:
        out[stack.pop()] = v
    stack.append(i)
return out
""")

add("p05_zero", "Count Zero-sum Subarrays", "prefix", "prefix frequency map",
    nums, "return [0]*n", """
total = 0
for i in range(len(x)):
    s = 0
    for j in range(i,len(x)):
        s += x[j]
        total += s == 0
return total
""", """
freq = {0:1}
s = total = 0
for v in x:
    s += v
    total += freq.get(s,0)
    freq[s] = freq.get(s,0)+1
return total
""", grid=(160,320,640,1280,2560))

add("p06_bit", "Point Adds and Inclusive Prefix Queries", "prefix", "Fenwick tree",
    "return [[random.randrange(n),random.choice([None,-1,1])] for _ in range(n)]",
    "return [[n-1,1 if i%8==0 else None] for i in range(n)]", """
a, out = [0]*len(x), []
for i,v in x:
    if v is None:
        out.append(sum(a[:i+1]))
    else:
        a[i] += v
return out
""", """
a, out = [0]*(len(x)+1), []
for i,v in x:
    i += 1
    if v is None:
        s = 0
        while i:
            s += a[i]
            i -= i & -i
        out.append(s)
    else:
        while i < len(a):
            a[i] += v
            i += i & -i
return out
""", [[], [[0,None]], [[0,1]]*4, [[1,-2],[1,None],[0,None]]])

add("p07_trie", "Autocomplete Counts", "strings", "prefix trie",
    """words = [''.join(random.choices('abcd',k=6)) for _ in range(n)]
return [words,[w[:random.randrange(7)] for w in words]]""",
    "return [['prefix'+str(i) for i in range(n)],['prefix']*n]", """
words, queries = x
return [sum(w.startswith(q) for w in words) for q in queries]
""", """
root = {}
for w in x[0]:
    node = root
    for c in w:
        node = node.setdefault(c,{})
        node[None] = node.get(None,0)+1
out = []
for q in x[1]:
    node = root
    for c in q:
        node = node.get(c,{})
    out.append(node.get(None,0) if q else len(x[0]))
return out
""", [[[],[]],[[""],[""]],[["a"]*3,["a","ab",""]]], (100,200,400,800,1600))

add("p08_unique", "Longest Unique Substring", "strings", "last position window",
    "return ''.join(random.choices('abcdefgh',k=n))",
    "return ''.join(chr(1000+i) for i in range(n))", """
best = 0
for i in range(len(x)):
    seen = set()
    for j in range(i,len(x)):
        if x[j] in seen:
            break
        seen.add(x[j])
    best = max(best,len(seen))
return best
""", """
last = {}
left = best = 0
for i,c in enumerate(x):
    left = max(left,last.get(c,-1)+1)
    last[c] = i
    best = max(best,i-left+1)
return best
""", ["","x","aaaa","abba"], (100,200,400,800,1600))

add("p09_top", "Streaming Tenth Largest", "heap", "bounded min heap",
    nums, "return [(i*7919)%10007 for i in range(n)]", """
return [sorted(x[:i])[-10] for i in range(10,len(x)+1)]
""", """
import heapq
h, out = [], []
for v in x:
    heapq.heappush(h,v)
    if len(h)>10:
        heapq.heappop(h)
    if len(h)==10:
        out.append(h[0])
return out
""", [[],[0],[7]*12,list(range(15))], (160,320,640,1280,2560))

add("p10_rooms", "Peak Concurrent Half-open Meetings", "heap", "end-time heap",
    "return [[i,i+random.randint(1,n)] for i in random.choices(range(n),k=n)]",
    "return [[i,n+1] for i in range(n)]", """
return max((sum(a<=s<b for a,b in x) for s,e in x),default=0)
""", """
import heapq
h, best = [], 0
for a,b in sorted(x):
    while h and h[0]<=a:
        heapq.heappop(h)
    heapq.heappush(h,b)
    best = max(best,len(h))
return best
""", [[],[[0,1]],[[0,1]]*5,[[2,3],[0,2]]], (120,240,480,960,1920))

add("p11_graph", "Online Undirected Connectivity", "graph_dp", "union by size",
    "return [[random.randrange(2),random.randrange(n),random.randrange(n)] for _ in range(n)]",
    """k = n//2
return [[0,i,i+1] for i in range(k)] + [[1,0,n-1] for _ in range(n-k)]""", """
g, out = [[] for _ in x], []
for query,a,b in x:
    if not query:
        g[a].append(b)
        g[b].append(a)
    else:
        seen, stack = {a}, [a]
        while stack and b not in seen:
            for v in g[stack.pop()]:
                if v not in seen:
                    seen.add(v)
                    stack.append(v)
        out.append(b in seen)
return out
""", """
p, out = [-1]*len(x), []
def find(i):
    if p[i]<0:
        return i
    p[i] = find(p[i])
    return p[i]
for query,a,b in x:
    a,b = find(a),find(b)
    if query:
        out.append(a==b)
    elif a!=b:
        if p[a]>p[b]:
            a,b = b,a
        p[a] += p[b]
        p[b] = a
return out
""", [[],[[1,0,0]],[[0,0,0]]*4,[[0,0,1],[1,1,0]]], (160,320,640,1280,2560))

add("p12_dag", "Longest Path in a Forward DAG", "graph_dp", "reverse DAG DP",
    "return [[random.randrange(i+1,n)] if i+1<n and random.randrange(2) else [] for i in range(n)]",
    "return [[i+1] for i in range(n-1)]+[[]] if n else []", """
best = 0
for start in range(len(x)):
    dist = {start:0}
    for i in range(start,len(x)):
        if i in dist:
            for j in x[i]:
                dist[j] = max(dist.get(j,0),dist[i]+1)
    best = max(best,max(dist.values()))
return best
""", """
dp = [0]*len(x)
for i in reversed(range(len(x))):
    for j in x[i]:
        dp[i] = max(dp[i],dp[j]+1)
return max(dp,default=0)
""", [[],[[]],[[]]*5,[[1,2],[2],[]]], (80,160,320,640,1280))
