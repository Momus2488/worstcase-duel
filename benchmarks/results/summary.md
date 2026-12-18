## WorstCaseBench-12 / LIVE

| Problem | Static | Random fuzz | Duel |
|---|---:|---:|---:|
| Sliding Window Duplicate Check | 148.14× | FAIL | 224.16× |
| Stable Log Deduplication | 215.05× | 215.05× | 214.34× |
| Half-width Sliding Maximum | 67.44× | 65.42× | 52.06× |
| Next Strictly Greater Value | 315.19× | 299.12× | 304.45× |
| Count Zero-sum Subarrays | 541.90× | FAIL | FAIL |
| Point Adds and Inclusive Prefix Queries | FAIL | 37.58× | 102.65× |
| Autocomplete Counts | 80.93× | 73.65× | 467.77× |
| Longest Unique Substring | 4.71× | 5.57× | 8.94× |
| Streaming Tenth Largest | 85.06× | 125.20× | 155.56× |
| Peak Concurrent Half-open Meetings | 289.77× | FAIL | FAIL |
| Online Undirected Connectivity | 65.91× | 90.48× | 92.34× |
| Longest Path in a Forward DAG | N/A | N/A | N/A |

Speedup uses mean runtime across attacks at the largest scale. N/A means no comparable timing. Failed checks are excluded from speedups. A red win means original TLE or α ≥ 1.5. TLE resolution is null without original TLEs.

### Diagnostics

p01_sliding_dup

```json
[["baseline_random_fuzz", "JSONDecodeError"]]
```

p05_zero

```json
[["baseline_random_fuzz", "JSONDecodeError"], ["round 1 blue", "JSONDecodeError"], ["round 2 blue", "JSONDecodeError"]]
```

p06_bit

```json
[["baseline_static", "JSONDecodeError"]]
```

p10_rooms

```json
[["baseline_random_fuzz", "JSONDecodeError"], ["round 1 blue", "JSONDecodeError"], ["round 2 blue", "JSONDecodeError"]]
```

