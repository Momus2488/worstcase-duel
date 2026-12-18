# WorstCaseDuel Web 独立审计

只读静态审查，行号相对 web/src。复现为本地单测设计，没有运行浏览器、请求服务或进行负载测试。优先阻断错误胜负，再开放共享额度。对照 benchmarks/results/summary.json 的 1.0.0 dry-run 快照。

## P0 · 必须修复

### 01 · 整数错误能通过差分裁判

- File:Line — lib/sandbox-logic.ts:148–161，workers/py-sandbox.worker.ts:51–63。
- Concrete Reproduction — 分别让两个同步函数返回 [1000000] 和 [1000001]。两个实现都把允许误差放大到约 1.000001，判等。Python 还会将任意精度整数先转为 float。两个 NaN 也被接受，和离线裁判冲突。
- Minimal Fix — Python 的 bool、int 按类型精确比较，JS 安全整数严格相等，超出安全范围约定 BigInt 或字符串。先拒绝非有限数，再给有限浮点绝对误差 1e-6。把嵌套值、NaN、无穷和大整数放入跨语言回归测试。

### 02 · 大规模执行错误能被算成解除超时

- File:Line — lib/duel-runner.ts:134–144,386–389,420，lib/complexity.ts:53–64。
- Concrete Reproduction — 传入等价通过、before 最后一档 TLE、after 同档 ERROR 且无其他 TLE、speedup 为 null。resolvedTle 为真，结果 blue_won。小规模正确、大规模抛异常即可出现此状态。
- Minimal Fix — 判胜前先检查 after 的 ERROR、缺档和回归。首个实际超时规模必须有同一输入的 OK 点。仅在有效配对上比较速度与指数，禁止把失败版本带入下轮。

## P1 · 强烈建议修复

### 03 · 原版与优化版分别生成输入

- File:Line — lib/duel-runner.ts:230–239,373–383，workers/js-sandbox.worker.ts:138–147，workers/py-sandbox.worker.ts:153–162。
- Concrete Reproduction — 用含随机选择的生成器，对同一份输入敏感代码进行前后测速。两次请求只传生成器和 n，各调用一次，无法保证数组内容相同。
- Minimal Fix — 每轮每档在隔离环境生成一次并保存快照，前后各取独立深拷贝，记录输入摘要。重启后须能恢复同一份快照。

### 04 · 超时熔断正常，普通任务之间仍有共享状态

- File:Line — lib/sandbox-client.ts:106–140,160–205，workers/js-sandbox.worker.ts:56,105，workers/py-sandbox.worker.ts:128,136,363–370,446–450。
- Concrete Reproduction — 在本地单测中让一个正常结束的 Python 任务设置 random 的种子，下一任务读取首个随机数。复用的解释器保留模块状态。JS 也复用同一 Worker。删除请求参数不能重置运行环境。Worker 超时保护不提供权限隔离。
- Minimal Fix — 至少在不同对局之间销毁和重建。对不可信代码使用独立受限来源与网络策略，禁止访问应用凭据。增加正常完成、超时和手动停止后的状态隔离测试。

### 05 · 共享额度依赖代理配置和单实例内存

- File:Line — lib/rate-limit.ts:33,142–181，app/api/red-team/route.ts:35–43,79,93–103，app/api/blue-team/route.ts:57–65,103,114–121。
- Concrete Reproduction — 单测中创建两个限流器，对同一身份分别消耗额度，各自都拥有完整配额。代理未规范化时首个转发地址没有可信来源保证。请求中的 model 也能覆盖共享密钥的默认模型。
- Minimal Fix — 在可信入口规范化身份，用共享原子计数器执行用户和全局预算，限制共享模式可选模型、输出 token 和并发数。自带密钥不回退到共享密钥的现有逻辑应保留。

### 06 · 解析请求体早于大小限制

- File:Line — app/api/red-team/route.ts:58–68，app/api/blue-team/route.ts:80–90，lib/prompts.ts:10,61,82–95。
- Concrete Reproduction — 用本地模拟请求给合法短代码添加超出预定字节预算的无关字段。request.json() 仍先分配并解析整个对象。已有 12000 字符代码上限能挡超长代码进入模型，不能限制总解析成本。
- Minimal Fix — 网关和路由均设总字节上限，分块读取累计超限返回 413，再执行现有字段验证。不要只信 Content-Length。

### 07 · 页面数据源和空值语义脱节

- File:Line — app/benchmark/page.tsx:25–32,94–136,206–214,433–453，lib/types.ts:118–135，data/benchmark-results.json:1–10。
- Concrete Reproduction — 当前页面静态文件 total_problems 为 1，problems 为空，离线产物为 12 行。方法名、原始指标、逐题字段均对应，但离线无 TLE 时 tle_resolution_rate 为 null，TS 要求 number，乘 100 显示 0%。均值和加速比也有 ?? 0。卡片显示破折号而图表显示零。
- Minimal Fix — 构建时校验并同步同一份结果，校验总数、版本和模式，去掉双重类型断言。把无分母值声明为可空，图表保留缺失并说明原因。dry-run 标志继续醒目展示。

### 08 · 未实测的档位参与加速比

- File:Line — lib/sandbox-client.ts:254–262，lib/complexity.ts:189–230，lib/duel-runner.ts:139–144。
- Concrete Reproduction — 原版第二档超时，第三档被跳过却也记为 TLE。新版完成第三档后，算法可使用第三档超时预算计算倍数。另有 1ms 对 0ms 时用 0.01ms 作分母得到 100 倍。
- Minimal Fix — 区分 skipped 与实际 TLE，后者只显示下界。底噪以内优先批量重测，仍不可分辨则不给精确倍数和胜负。

## P2 · 可延后优化

### 09 · 低于底噪被归类为常数或对数

- File:Line — lib/complexity.ts:19–29,69–83,109–127。
- Concrete Reproduction — 单点 0ms 或全部 0.02ms 时 alpha、r2 为 null，分类却显示 O(1) / O(log n)。全 TLE 返回 TLE，单个正常点返回证据不足，常规零值未见 log(0)。
- Minimal Fix — 低于分辨率单独标注，增加规模或重复测量后再分类。

### 10 · 上游 JSON 外壳没有完整运行时验证

- File:Line — app/api/blue-team/route.ts:43–53,169–179，app/api/red-team/route.ts:145–155，lib/prompts.ts:126–172，app/page.tsx:260–265。
- Concrete Reproduction — 用 mock 返回合法 JSON null，或 Gemini parts 为 [null]。类型断言后访问属性可能抛错，绕过预期的 502 JSON。现有围栏提取、截断文本校验和页面 catch 能处理常见失败，未确认白屏。
- Minimal Fix — 对外层响应先做 Zod 校验，提取放进统一错误边界。对外只发固定错误码和请求标识，避免转发供应商错误原文。未见直接把服务端 key 放入成功响应。

### 11 · Map 深比较与测试口径

- File:Line — lib/sandbox-logic.ts:3–4,106–111,228,254–263,482–483，workers/py-sandbox.worker.ts:36–37,309–311。
- Concrete Reproduction — 两个结构相同、对象键各自创建的 Map 因 has(k) 比较引用而判不同。普通对象按键查找，不依赖顺序。两端确实各自深拷贝，普通原地修改不会污染后一次调用。Web 随机 8 组、红队 10/20/35，离线随机 10 组、红队 10/25/50。
- Minimal Fix — 限定 JSON 域或实现对象键结构匹配。给 Web 和离线协议加版本并明确组数，避免把不同实验的通过率直接对比。

## 熔断验收范围

lib/sandbox-client.ts:106–182 的主线程计时器直接 terminate、清空引用并拒绝 pending，下次 ensureReady 重建。app/page.tsx:86–90,151–152 在卸载和停止时清理。未见在主线程直接执行用户算法。仍建议用浏览器自动化分别对 JS 与 Pyodide 验证超时后正常任务、连续停止、页面卸载、旧队列失效和 Worker 数量回落。静态审查无法证明实际内存峰值、CDN 可用性或零泄漏。
