# TASK_FOR_CODEX — `WorstCaseDuel` 离线评测引擎与独立审计任务书

> **项目根目录**：`C:\Users\ALAN\.gemini\antigravity\scratch\worstcase-duel`  
> **你的身份**：独立算法评测工程师 & 红队代码审计员（与 Antigravity Swarm 并行协作）  
> **核心铁律**：你**只能创建和修改 `benchmarks/` 与 `reviews/` 目录内的文件**，严禁修改 `web/`、`DESIGN.md`、`README.md`、`docs/`、`application/` 或 `contracts/` 中的任何文件。

---

## 1. 背景与目标

`WorstCaseDuel` 是一个零插桩算法复杂度与数据结构红蓝对抗优化引擎：
- **红队（DeepSeek API）**：分析慢代码，编写参数化最坏情况毒瘤输入生成器 `generate_worst_case(n)`；
- **物理裁判（Deterministic Physical Oracle）**：隔离进程实测各规模耗时 $T(N)$、硬超时熔断 `TLE`、对数线性回归拟合经验复杂度 $\hat{\alpha}$、并在三类输入上做严格差分等价性校验 `old(x) == new(x)`；
- **蓝队（Gemini API）**：读取红队攻击和实测耗时曲线，替换底层数据结构/重构算法反杀红队，进入下一轮对抗。

你的任务分为 **3 个顺序阶段**（阶段 1 立即启动，阶段 2 与 3 等我通知或 `web/` / `application/` 就绪后触发）：

---

## 2. 阶段 1（立即执行）：构建 `benchmarks/` 离线消融评测套件

### 2.1 文件清单（全部放在 `benchmarks/` 下）
1. `benchmarks/requirements.txt`
   仅包含极轻依赖：`httpx>=0.27`, `pytest>=8.0`, `python-dotenv>=1.0`（直接用 `httpx` 调 DeepSeek OpenAI-compatible REST API 与 Gemini REST API，避免重型 SDK 版本冲突）。
2. `benchmarks/problems.py` — **`WorstCaseBench-12`（12 道真实易退化 Python 题集）**
   每道题是一个标准 dataclass / dict，必须包含：
   - `id`（如 `"p01_sliding_dup"`）、`title`、`category`（6 大类，每类 2 题）、`target_fn_name`（统一入口函数名，例如 `solve`）、`slow_code`（语法合法、通过普通测试但暗藏退化的真实代码）、`reference_fast_code`（仅用于校验题目本身可优化、绝不喂给模型）、`scale_grid`（如 `[100, 300, 800, 1600, 3200]`）、`random_input_gen_code`（合法随机输入生成器 `generate_random(n)`）、`edge_cases`（至少 3 组边界输入：空、单元素、全相同/极值）。
   - **必须覆盖的 6 大经典算法/数据结构退化类型（每类 2 题，共 12 题）**：
     1. **HashSet / HashMap 替代线性查重与配对**：(a) 两数/三数约束配对或子数组重复查找；(b) 长日志流中高频去重与成员检测（`list` `in` 退化 $O(n^2) \to O(n)$）。
     2. **滑动窗口 / 单调队列 / 单调栈**：(a) 滑动窗口最大值（$O(nk) \to O(n)$）；(b) 下一个更大元素 / 直方图最大矩形（$O(n^2) \to O(n)$）。
     3. **前缀和 / 差分数组 / Fenwick Tree (BIT)**：(a) 频繁静态区间和/子数组和等于 K（$O(n^2) \to O(n)$）；(b) 混合单点更新与前缀区间查询（$O(nq) \to O((n+q)\log n)$）。
     4. **Trie（前缀树）与字符串处理**：(a) 高频多模式前缀检索/自动补全计数（$O(nqL) \to O(L)$）；(b) 重复拼接字符串 / 朴素最长无重复子串（$O(n^2) \to O(n)$）。
     5. **堆（Heap）与有序结构**：(a) 流式动态 Top-K 维护（每次全排序 $O(n^2\log n) \to O(n\log k)$）；(b) 合并 K 个有序/频繁区间重叠调度（$O(n^2) \to O(n\log n)$）。
     6. **并查集（Union-Find）与图/DP 记忆化**：(a) 动态图连通性查询（每次 BFS/DFS $O(q(V+E)) \to O(q\alpha(V))$）；(b) DAG 最长路径或重叠子问题无记忆化递归（指数级/平方级 $\to O(V+E)$）。

3. `benchmarks/sandbox_runner.py` — **独立子进程物理裁判**
   - 必须使用 `subprocess.run([sys.executable, "-I", "-c", ...], timeout=timeout_sec)` 隔离运行每次测速与等价检查，严禁在主进程直接 `exec` 模型生成的代码。
   - **计时规范**：预热 1 次小规模，随后对 `scale_grid` 逐档测量 `time.perf_counter()`（返回毫秒 `ms`）；一旦某档超过 `timeout_sec`（默认 `2.0s`），记录 `status: "TLE"` 且跳过更大规模。
   - **经验复杂度拟合**：`fit_empirical_exponent(points)`
     - 仅对 `status == "OK"` 且 `time_ms > 0.05`（过滤极小噪声底噪）的点取对数做最小二乘线性回归 $\ln T = \hat{\alpha} \ln N + b$；
     - 有效点 `< 2` 时安全降级返回 `alpha = None, r2 = None`（严禁 `math.log(0)` 或除零崩溃！）；
     - 同时返回 `estimated_class`（如 `O(1)/O(log n)`、`O(n) / O(n log n)`、`O(n^2)`、`O(n^3+)`、`TLE`）。
   - **三层差分等价校验**：`verify_equivalence(original_code, optimized_code, fn_name, edge_cases, random_gen_code, red_gen_code, timeout_sec=3.0)`
     - 层 1：全部 `edge_cases`；
     - 层 2：10 组随机小规模输入（`n in [5, 15, 30]`）；
     - 层 3：3 组缩容版红队毒瘤输入（`n in [10, 25, 50]`）；
     - 严格比对返回值（浮点允许 `1e-6` 容差，其它严格相等），只要任意 1 组不等或异常，立即返回 `passed: false` 与失败反例摘要 `first_counterexample`。

4. `benchmarks/run_duel_bench.py` — **3 组消融实验主程序**
   - 支持 CLI 参数：
     - `--dry-run`：不调用外部 API，用内置确定性红/蓝示例验证全链路跑分、JSON 导出、错误处理（必须在 JSON 写入 `"is_dry_run": true`）。
     - `--live`：从根目录 `.env.local` 或环境变量读取 `DEEPSEEK_API_KEY` 和 `GEMINI_API_KEY`（绝不打印 Key！），支持 `--problems p01,p02` 子集调试与 `--rounds 2`（默认红蓝对抗 2 轮）。
     - `--red-model`（默认 `deepseek-chat`，可选 `deepseek-reasoner`）与 `--blue-model`（默认 `gemini-2.5-flash`，可选 `gemini-2.5-pro`）。
   - **3 组消融对照（每题必跑）**：
     1. `baseline_static`：单次静态 Prompt 让蓝队直接优化代码（无红队输入、无实测耗时反馈）；
     2. `baseline_random_fuzz`：仅喂给蓝队随机输入下的耗时表现（无红队语义最坏输入）；
     3. `worstcase_duel`：完整红蓝对抗（DeepSeek 红队造毒瘤输入 $\to$ 物理裁判测速 $\to$ Gemini 蓝队重构 $\to$ 差分等价校验失败则带反例重修最多 1 次 $\to$ 红队第 2 轮追杀）。
   - **公平终评铁律**：3 种方法产出的最终优化代码，最后必须统一放在**同一套“红队最坏毒瘤输入集”**上跑最终实测耗时与等价校验，避免裁判偏置！
   - 导出 3 个产物到 `benchmarks/results/`：
     - `summary.json`（严格遵守下方第 3 节 JSON Schema）
     - `summary.md`（可直接嵌入 `README.md` 的干净 Markdown 对比表）
     - `presets_export.json`（精选 4–6 道高加速比真实对战记录，供 Web 端做 Instant Replay 回放）

5. `benchmarks/test_sandbox.py` — **自动化单元测试（`pytest`）**
   - 测试 1：所有 12 道题的 `slow_code` 与 `reference_fast_code` 均满足等价性且存在显著耗时差；
   - 测试 2：`fit_empirical_exponent` 对合成 $O(n)$（误差 `<0.05`）、$O(n^2)$（误差 `<0.05`）、零值/单点输入均稳定无异常；
   - 测试 3：死循环代码在 `timeout_sec` 内可靠返回 `TLE` 且不残留僵尸进程；
   - 测试 4：故意破坏语义的优化代码 100% 被 `verify_equivalence` 拦截并返回失败反例；
   - 测试 5：`run_duel_bench.py --dry-run` 完整跑通并产出通过 Schema 校验的 JSON。

---

## 3. 冻结数据契约（`benchmarks/results/summary.json` Schema）

Web 端 `/benchmark` 页面与 `README.md` 将直接消费该文件，字段名**严禁擅自更改**：

```json
{
  "schema_version": "1.0.0",
  "generated_at": "2026-12-19T06:00:00+08:00",
  "is_dry_run": false,
  "models": {
    "red_team": "deepseek-chat",
    "blue_team": "gemini-2.5-flash"
  },
  "aggregate": {
    "total_problems": 12,
    "methods": {
      "baseline_static": {
        "equivalence_pass_rate": 0.75,
        "median_speedup": 4.2,
        "mean_alpha_before": 1.98,
        "mean_alpha_after": 1.54,
        "tle_resolution_rate": 0.42
      },
      "baseline_random_fuzz": {
        "equivalence_pass_rate": 0.83,
        "median_speedup": 9.8,
        "mean_alpha_before": 1.98,
        "mean_alpha_after": 1.38,
        "tle_resolution_rate": 0.58
      },
      "worstcase_duel": {
        "equivalence_pass_rate": 0.92,
        "red_hack_success_rate": 0.92,
        "median_speedup": 86.5,
        "mean_alpha_before": 1.98,
        "mean_alpha_after": 1.06,
        "tle_resolution_rate": 0.92
      }
    }
  },
  "problems": [
    {
      "id": "p01_sliding_dup",
      "title": "Sliding Window Duplicate Check",
      "category": "hash_set",
      "original": {
        "alpha": 2.01,
        "r2": 0.996,
        "max_n_ms": 642.5,
        "tle_triggered": false,
        "points": [
          { "n": 100, "time_ms": 0.8, "status": "OK" }
        ]
      },
      "methods": {
        "baseline_static": {
          "equivalence_passed": true,
          "alpha": 1.95,
          "max_n_ms": 590.1,
          "speedup": 1.09,
          "data_structure_used": "list comprehension"
        },
        "baseline_random_fuzz": {
          "equivalence_passed": true,
          "alpha": 1.42,
          "max_n_ms": 112.4,
          "speedup": 5.72,
          "data_structure_used": "sorted list"
        },
        "worstcase_duel": {
          "equivalence_passed": true,
          "rounds_used": 2,
          "alpha": 1.03,
          "r2": 0.991,
          "max_n_ms": 1.4,
          "speedup": 458.9,
          "data_structure_used": "HashSet + Two Pointers",
          "red_attack_summary": "All-unique prefix with late collision forces O(n^2) inner scan",
          "points": [
            { "n": 100, "time_ms": 0.08, "status": "OK" }
          ]
        }
      }
    }
  ]
}
```

---

## 4. 阶段 2（等通知后执行）：`web/` 独立红队代码审计

- **输出文件**：`reviews/web_audit_report.md`
- **必查 6 大维度**：
  1. **沙箱隔离与死循环熔断**：JS Worker / Pyodide Worker 是否真正隔离、超时后是否真杀线程且能恢复下一次运行；
  2. **数学拟合鲁棒性**：`complexity.ts` 对 $T=0$、`TLE` 点、单点、`NaN`/`Infinity` 的边界处理；
  3. **差分等价性漏洞**：是否存在深拷贝缺失（原函数原地修改输入数组导致后续对比失真！）、浮点精度误判、对象键序误判；
  4. **API 安全与成本防护**：服务端是否泄露 Key、是否校验输入长度防超大 payload 刷爆额度、限流是否生效；
  5. **LLM 输出解析健壮性**：模型返回带 Markdown 代码块或半截 JSON 时是否优雅降级不崩前端；
  6. **性能与 TypeScript 严谨度**：无未捕获 Promise、无内存泄漏（未回收 Worker）。
- **报告格式**：每条问题必须标明 `Severity (P0/P1/P2)`、`File:Line`、`Reproduction`、`Minimal Fix`。

---

## 5. 阶段 3（等通知后执行）：峰会评委视角审稿

- **输出文件**：`reviews/application_critique.md`
- **核查要点**：对照 `benchmarks/results/summary.json` 逐个核对 `README.md` 与 `application/` 中引用的每一个数字是否 100% 真实一致；揪出任何空洞吹嘘词（AI slop）、大一学生人设违和点、以及评委最可能追问的致命漏洞。

---

## 6. 严禁事项复查（Red Lines）

- ❌ 严禁编辑 `web/`、`README.md`、`DESIGN.md`、`docs/`、`application/`；
- ❌ 严禁伪造实验数据或隐藏失败用例（如实记录等价失败与未收敛案例，真实度比虚高 100% 更有说服力）；
- ❌ 严禁在任何代码或提交物中硬编码或打印 API Key；
- ❌ 严禁引入重型 ML/容器框架。
