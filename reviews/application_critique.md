# WorstCaseDuel 申请包终审

**评委结论：可以演示原型，尚不能宣称对抗优化优于基线。** 最值得展示的是裁判如何拒绝一个具体错误，以及修复后如何复测。删掉任何让人误以为已有真实模型排名的表述。

审阅范围为 README.md、application/ 下全部三份 Markdown 和 benchmarks/results/summary.json。下文 PS、Summary、Tech 分别指 personal_statement.md、project_summary.md、technical_highlights.md。行号基于审稿快照。

## 一、数字与证据

数据快照为 2026-12-19T02:27:21.004224+08:00，schema_version 1.0.0，is_dry_run 为 true，两端均为 fixture。以下仅作核账，禁止摘作模型成绩。

| 方法 | 等价率 | 红队成功率 | 中位倍数 | 平均 α 前 → 后 | TLE 解决率 |
|---|---:|---:|---:|---:|---:|
| baseline_static | 12/12 | 无该项 | 472.142751 | 2.042760 → 1.023675 | null |
| baseline_random_fuzz | 12/12 | 无该项 | 509.165920 | 2.042760 → 1.016930 | null |
| worstcase_duel | 12/12 | 12/12 | 480.195521 | 2.042760 → 0.892511 | null |

没有原始 TLE，分母为零，不能填 0% 或 100%。三组使用内置答案，时间差不可解释为模型能力差。正文未找到已填的加速比、通过率或实测 α 和 JSON 数值冲突。占位符不能算证据。

| 文件与行号 | 数字逐项核对 | 判定 |
|---|---|---|
| README 17,69–79,88–89 | 12 题、三方法、1.0.0 | 匹配 aggregate、12 条明细及版本。所有实绩待填。 |
| PS 21，Summary 7,17,29，Tech 32,69–74 | 12 题，6 类，三组 | 匹配。graph_dp、hash_set、heap、prefix、strings、window 各 2 题。 |
| README 66，Summary 27，Tech 24 | 2 轮 | 12 个 rounds_used 均为 2。只支持本次配置。 |
| README 3,13–16，PS 11–19，Summary 7,13–17,23–29，Tech 21–24,42–59,65 | 2 个模型角色、三层、1 次修复、6 个回放、0 key、1500ms、2.0s、0.05ms、至少 2 点、1e-6、8/10 随机、3 个缩容、4 条防护 | 配置或流程，JSON 不含这些参数。6 个回放和 6 类离线题不是同一统计量。3 个缩容应注明每个生成器。R² 的 2 是符号。 |
| README 7,9；PS 3–7,13,21；Summary 21；Tech 11,63 | 10 元素、微秒、两种失败、第一学期、5–6 个测试、20 行、数千/4000 行、3 个 bug、2 个演示、3000 次查询、一次对数千次、32 位 | 个人叙述、例子或理论量级，JSON 均不能证实。经历须本人确认。没有采样记录就删精确耗时和迭代差距。pop(0) 和 O(n²)、O(n² log n) 不是实测指数。 |
| README 25,42,45,51,59,81,87；Tech 7,36 | Node 20+、Gemini 2.5、限额 20、端口 3000、Python 3.11+、Next 15、2017/2018 年 | 环境、候选模型与文献年份，不是结果字段。模型归属见下。 |
| Summary 5,9,19 | 100/250/500 词 | 按空白分词约 92/236/474，含占位符。若为上限均未超，替换后重数。章节与列表序号不作为实验数字。 |

### P0 · 提交前阻断

1. **README 81 的模型归属必须分栏。** 当前结果的 models 是 fixture / fixture，正文列出 deepseek-chat / gemini-2.5-flash。作为默认配置可以保留，作为本次结果归属则与 JSON 不一致。建议写 “The current report uses local fixtures. The planned live run pairs DeepSeek Chat with Gemini 2.5 Flash.”
2. **README 73–79、PS 21、Summary 3,7,17,29、Tech 3,32,73–76 不可带模板提交。** 缺现场数据时统一改为 “I ran the harness on 12 Python tasks using built-in solutions. I have not measured the live models yet.” Tech 76 还承诺单靠 summary 自动填全失败原因，该文件没有重试反例或每轮 API 错误。使用另附诊断记录，明确来源。
3. **Tech 32 的因果结论超过设计能力。** 统一终评只控制了测试输入。单次静态与两轮、可修复的对抗组同时改变预算和反馈。红队还可能在训练式反馈中展示了终评生成器。删除 isolates，加入同预算、隐藏生成器对照后再谈独立贡献。

## 二、英文逐句修改

未检出 revolutionary、groundbreaking、seamlessly、game-changing。更明显的问题是把经验测试写成保证，把工程判断写成普遍规律。

| 位置 | 问题 | 可直接替换的英文 |
|---|---|---|
| README 3,98；Summary 7,13,23 | deterministic physical oracle 暗示计时可重复且等价可证明 | I time both functions and compare their outputs on selected inputs. I report the fitted slope with the measurement points. |
| README 7,9；Summary 11,21 | frequently、rarely 和微秒断言没有分母 | A list membership check inside a loop can pass every small test and still take quadratic time on distinct inputs. |
| PS 5,9,23 | 4000 行卡死缺环境记录，prove 和 trust 过强 | I traced the slowdown to repeated list scans. Now I check the outputs before I look at the speedup. |
| PS 13–15 | 深拷贝比泛泛的成长感悟更有说服力 | My first checker let one function change the other function’s input. I fixed it by copying the arguments twice. |
| Summary 15,27；Tech 44 | exact counterexample 和 identical inputs 要求完整样本与确定性 | The browser sends a summary of the first mismatch. In the offline comparison, I reuse the same generated inputs across methods. |
| Tech 11 | 一次生成胜过数千次变异没有同预算实测 | The generator describes a family of inputs. I haven’t compared its search cost with mutation-based fuzzing. |
| Tech 32,36 | isolates、breaks that symmetry 暗示已验证因果 | I used different models for the two roles. I still need a same-model control to measure whether that choice helps. |
| Tech 46 | zero variance 含糊，恒定耗时与相同规模混淆 | I skip the fit if fewer than two distinct input sizes survive filtering. A flat timing curve can still have a slope of zero. |
| README 100；Tech 49 | 绝对安全、publication-grade 均缺证据 | A timeout stops a stalled worker. I would run untrusted Python in a disposable environment with restricted permissions. |

## 三、五个评委追问

1. **“If I give Gemini the same number of calls without a red team, what do you still gain?”** Tech §3–4 未答。按 token、费用和尝试次数配平，加同模型对照。每题公开配对结果、失败数和成本。没有这些结果就明确只比较完整流程。
2. **“Which part would I lose if I replaced your generator with SAFuzz or SlowFuzz?”** Tech §1–2 部分回答。标题提 SAFuzz，正文转去讲 CodeHacker。[SAFuzz 原文](https://arxiv.org/abs/2602.11209)涵盖语义引导、针对问题的裁判和自适应资源分配。[SlowFuzz 原文](https://arxiv.org/abs/1708.08437)以资源使用反馈驱动演化搜索。可主张的贡献是把规模曲线、修复、反例重试和复测串在一起。没有同任务实验就不声称检测更强、更省钱。
3. **“Your optimizer saw the generator. What happens on next month’s traffic?”** Tech §3、§6 未答。将攻击家族按形状留出，改变重复率、区间长度及更新查询比例，另报常规负载退化、最坏尾延迟和跨分布失败。对未知生产分布不做外推。
4. **“How stable is the slope when you drop the largest point or censor a timeout?”** Tech §5 部分回答。过滤和预热不是误差区间。要求独立多次运行、随机化方法顺序、报告原始点与有效点数，比较删最大点前后斜率。超时保留删失标记，不把预算当实测耗时。
5. **“Can a faster patch pass small tests and fail only at large N?”** Tech §6 有边界意识，§7 缺实例。加一个只在大规模出错的负对照，解释为何小样本会漏检，给出大规模抽检或不变量验证方案。单独列出等价失败、运行异常、超时和缺测，不让中位数掩盖失败。

**建议开场** — “I built a checker that made a mistake of its own. It let one implementation mutate the input before the other ran. Fixing that bug changed what I wanted from an AI optimizer. I want to see the input, the timing curve, and the first output that disagrees.” 仅在本人确认这段开发经历属实后使用。
