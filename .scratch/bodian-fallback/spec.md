# Spec: 波点（酷我官方接口）兜底通道替换煎饼（v0.10.0）

Status: done

## 背景与目标

1. 截至 2026-12-15 实测，ChKSz 网易云接口（`/api/163_music`）稳定可用，但 ChKSz 的 QQ 音乐（`/api/qq_music`）与酷狗（`/api/kugou_music`）上游持续返回 HTTP 502/503（`上游连续失败，链路正在熔断恢复`）。
2. 原内置第三方免费兜底「煎饼（`jbsou.cn`）」是个人免费聚合代理站：需要抓取首页 `mk_visit` Cookie、无时长字段、音质上限仅 320k MP3（`hq`）、单曲解析耗时 2 秒以上（叠加 ChKSz 冷探测 502 时《珊瑚海》实测 5.17 秒），且缺乏长期稳定性与维护保障。
3. 本版本定位为个人与 GitHub 仓库直下使用（不走 SPlayer 官方插件市场）。目标是用**波点 / 酷我官方移动端 HTTPS 接口**（`search.kuwo.cn` + `bd-api.kuwo.cn`）彻底替换煎饼：
   - 彻底移除 `src/providers/jianbin/` 与所有煎饼代码/测试/配置引用；
   - 新增 `src/providers/bodian/` 模块化渠道，作为默认开启的 `same/thirdParty` 兜底（顺序：`ChKSz 原平台` → `波点` → `ChKSz 跨平台`）；
   - 收紧 ChKSz 非网易冷探测单次请求超时，降低首次 502/503 延迟；
   - 保持 `dist/chksz.splayer-source.js` 单文件 IIFE 产物、零运行时外部依赖、全量离线门禁与真实网络验证通过。

## 已核实的外部协议事实（2026-12-15 真网实测，勿臆造）

1. **搜索接口（HTTPS GET）**：
   ```
   https://search.kuwo.cn/r.s?correct=1&vipver=1&stype=comprehensive&encoding=utf8&rformat=json&mobi=1&show_copyright_off=1&searchapi=6&all=<encodeURIComponent(keyword)>
   ```
   - 响应为 JSON；列表通常在 `body.content[1].musicpage.abslist`（兼容遍历 `body.content` 查找首个含 `Array.isArray(item?.musicpage?.abslist)` 的元素）。
   - 单条字段：`MUSICRID`（如 `"MUSIC_118983"` → 提取纯数字 `rid = "118983"`）、`SONGNAME`（歌名，可能含 HTML 实体如 `&amp;`/`&apos;`/`&nbsp;`）、`ARTIST`（多歌手用 `&` 连接，如 `"周杰伦&Lara梁心颐"`）、`DURATION`（时长秒数字符串或数字，如 `"255"`）。
   - 实测耗时：63–185 ms。

2. **会话解锁接口（HTTPS POST，30 分钟有效）**：
   ```
   POST https://bd-api.kuwo.cn/api/service/advert/watch?uid=-1&token=&timestamp=1724306124436&sign=15a676d66285117ad714e8c8371691da
   ```
   - 请求头：
     - `user-agent`: `"Dart/2.19 (dart:io)"`
     - `plat`: `"ar"`
     - `channel`: `"aliopen"`
     - `devid`: 当前会话生成的随机数字字符串（11 位，与 `audioUrl` 请求共享同一 `devid`）
     - `ver`: `"3.9.0"`
     - `qimei36`: `"1e9970cbcdc20a031dee9f37100017e1840e"`
     - `content-type`: `"application/json; charset=utf-8"`
   - 请求体：`JSON.stringify({ type: 5, subType: 5, musicId: 0, adToken: "" })`
   - 响应：`{ code: 200, msg: "success", data: { expireTime: 1800, ... } }`（`expireTime` 单位为秒，实测 1800 秒即 30 分钟）。
   - 未解锁或解锁过期时，`audioUrl` 接口返回 `{ code: 20018, msg: "没有解锁付费歌曲" }`。
   - 实测耗时：~224 ms（每会话仅需一次，不必每首歌重复请求）。

3. **播放直链接口（HTTPS GET）**：
   ```
   GET https://bd-api.kuwo.cn/api/play/music/v2/audioUrl?br=<br>&musicId=<rid>&timestamp=<ms>&sign=<md5>
   ```
   - `br` 取值：`"2000kflac"`（无损 FLAC，对应逻辑音质 `"lossless"`）、`"320kmp3"`（高品 MP3，对应逻辑音质 `"hq"`）。
   - 签名算法（纯 JS UTF-8 MD5，**禁止**依赖 `node:crypto`、`TextEncoder` 或 `splayer.utils.crypto`，确保兼容所有 API Level 2 宿主与最小 VM 沙箱）：
     1. 构造不含 `sign` 的 URL：`https://bd-api.kuwo.cn/api/play/music/v2/audioUrl?br=${br}&musicId=${rid}&timestamp=${timestamp}`；
     2. 取 `?` 之后的查询字符串，移除所有非 `[a-zA-Z0-9]` 字符，拆成单字符按默认字典序 `.sort()` 后拼接为 `sorted`；
     3. 计算 `md5("kuwotest" + sorted + "/api/play/music/v2/audioUrl")`（32 位小写十六进制）；
     4. 追加 `&sign=${md5}`。
   - 请求头：上述公共头（`user-agent`、`plat`、`channel`、`devid`、`ver`）+ `"X-Forwarded-For": "1.0.1.114"`。
   - 响应：`{ code: 200, data: { audioUrl, audioHttpsUrl, format, duration, bitrate, size, ... } }`。
     - 优先使用合法的 `https://` `audioHttpsUrl`，否则回退合法 `https?://` `audioUrl`；
     - 实际交付音质判断：`format` 为 `"flac"` 或 `Number(bitrate) >= 1000` 时报 `"lossless"`，否则报 `"hq"`（绝不冒充 `"hi-res"`）；
     - 若响应返回无 `expire` 字段，返回结果不伪造 `expire`。
   - 实测耗时：48–88 ms，CDN `Range: bytes=0-3` 体检 9–37 ms，返回真 `fLaC`（26–53 MB）或 `ID3`（~10 MB）。

## 架构与详细设计

### 1. 移除煎饼渠道（无残留）
- 删除 `src/providers/jianbin/index.js`（及目录）。
- 删除 `test/jianbin-fallback.test.js`。
- `src/providers/registry.js`：移除 `createJianbinProvider` / `jianbinRedactionRules`，替换为 `createBodianProvider` / `bodianRedactionRules`。
- 全仓库代码与配置不再保留 `jianbinFallback` / `jbsou.cn` / `mk_visit` 运行时逻辑（历史文档 `docs/jianbin-validation.md` 与 `.scratch/jianbin-fallback/` 可保留作为历史记录，不引用到现行文档或代码）。

### 2. 新增 `src/providers/bodian/`
建议拆分为两个清晰小模块：
- `src/providers/bodian/md5.js`：纯 JS 标准 RFC 1321 MD5（内部自实现 UTF-8 字节编码，零外部依赖，兼容仅提供 ES2022 内置对象的最小 VM 上下文）。
- `src/providers/bodian/index.js`：导出 `bodianRedactionRules` 与 `createBodianProvider(runtime, sessions, { probe })`。

Provider 契约字段：
- `id: "bodian"`
- `name: "波点"`
- `tier: "thirdParty"`
- `stages: ["same"]`（配合 `DEFAULT_ROUTES` 与 `SOURCE_ROUTES`：网易云 `wy` 为 `ChKSz 原平台 → 波点 → ChKSz 跨平台`，QQ / 酷狗 `tx`/`kg` 为 `波点 → ChKSz 原平台 → ChKSz 跨平台`；每轮解析波点只运行一次，QQ / 酷狗命中波点时零 ChKSz 探测、零 502 等待，未命中或关闭时保留 ChKSz 原平台与跨平台兜底）
- `supportedSources: ["wy", "tx", "kg"]`
- `redactionRules: bodianRedactionRules`（脱敏 `devid`、`qimei36`、`sign`、`token`）
- `createState()`:
  ```js
  () => ({
    deviceId: generateDeviceId(), // 11 位数字字符串，会话内稳定
    unlockUntil: 0,
    unlockPending: null,
    responses: new Map(), // 搜索与直链缓存
  })
  ```
- `checkAvailability: () => ({ ok: true })`（服务级冷却统一由 router 的 `state.breaker` 按 `"bodian"` 管理）
- `capabilities: { resolveUrl(task, context) }`

#### 波点 `resolveUrl` 详细流程
1. **前置校验**：
   - 若 `!task.track?.name`（无歌名无法检索），直接返回 `null`（零请求，不触发服务熔断）。
2. **私有预算与时间窗口**：
   - `stageDeadline = Math.min(context.deadline, clock() + 5_000)`（5 秒阶段上限）
   - 独立预算：`budget = { remaining: economyMode ? 4 : 6, deadline: stageDeadline, code: "BODIAN_BUDGET_EXHAUSTED" }`
   - 每次实际网络请求同时扣减 `budget` 与 `context.globalBudget`（通过 `spendBudget`）；缓存命中不扣网络请求预算但仍检查 `stageDeadline` / `context.deadline` 与 `assertCurrentSession(state)`。
   - 单步超时：搜索 `3_500ms`、解锁 `3_000ms`、直链 `3_500ms`，均取 `min(stepTimeout, stageDeadline - now, deadline - now)`。
3. **搜索与严格匹配**：
   - 关键词：`trackMatcher.keyword(task.track)`。
   - `smartCache` 开启时按 `bodian:search:v1:${keyword}` 读/写缓存（命中 `CACHE_TTL` 5 分钟，有效空列表 `UNAVAILABLE_TTL` 60 秒）。
   - 对 `abslist` 解析 `rid`（`/^\d+$/`）、解码常见 HTML 实体（`&amp;` `&lt;` `&gt;` `&quot;` `&#39;` `&apos;` `&nbsp;`）得到 `name`/`singer`、解析 `interval = Number(item.DURATION) || undefined`。
   - 评分过滤：
     ```js
     const trackHasDuration = parseDurationSeconds(track.interval) > 0;
     const score = trackMatcher.score(track, candidate, {
       requireDuration: trackHasDuration,
       requireDurationForRelaxed: trackHasDuration,
     });
     ```
     仅保留 `score > 0`，按 `score` 降序（同分保留服务端顺序），取前 `economyMode ? 1 : CROSS_PLATFORM_MAX_CANDIDATES`（最多 3 个候选）。
4. **会话解锁（`ensureUnlocked`）**：
   - 若 `bodian.unlockUntil > clock()`，直接放行（0 请求）。
   - 否则并发合并到 `bodian.unlockPending`（与会话隔离绑定，遵循 `assertCurrentSession(state)`；类似原共享引导机制，宿主取消发起者时等待者可用自身剩余预算重试，且超时受调用方 `stageDeadline`/`deadline` 约束）。
   - 校验 HTTP 2xx 且 JSON `code === 200`；读取 `expireTime = Number(body?.data?.expireTime) || 1800`，限制在 `[120, 1800]` 秒区间，设置 `unlockUntil = clock() + expireTime * 1000 - 60_000`。
   - 失败抛出 `BODIAN_UNLOCK_FAILED`（归类为 `service` 错误）。
5. **音质梯队与直链获取**：
   - 目标梯队：
     - `task.quality === "hi-res" || task.quality === "lossless"` → `[{ br: "2000kflac", quality: "lossless" }, { br: "320kmp3", quality: "hq" }]`
     - `hq` / `sq` / `lq` → `[{ br: "320kmp3", quality: "hq" }]`
   - `smartCache` 命中 `bodian:url:v1:${rid}:${br}` 时直接返回拷贝（TTL `CACHE_TTL` 5 分钟）。
   - 请求 `audioUrl`：
     - 若业务码 `code === 20018`：
       - 若本轮尚未重试解锁（`!ctx.unlockRetried`），置 `ctx.unlockRetried = true`，仅当 `bodian.unlockUntil === usedUnlockUntil` 时清零 `bodian.unlockUntil = 0`（防并发竞态），重新 `ensureUnlocked` 并重发该 `audioUrl` 请求一次；
       - 若重试后仍返回 `20018`，抛 `BODIAN_UNLOCK_FAILED`（`service` 错误）。
     - 若 HTTP 非 2xx：429 / 5xx 抛 `BODIAN_HTTP_<status>`（提取 `Retry-After` 到 `error.retryAfterSeconds`，归类为 `service`）；其他 4xx 若为非 404 服务拒绝按 `service`，缺直链按 `candidate`。
     - 若返回的 `audioHttpsUrl` / `audioUrl` 非 `^https?://` 或为空，抛 `BODIAN_NO_URL`（`candidate` 错误，继续降级下一音质或下一个候选）。
   - **交付体检**：
     - 若 `state.config.verifyDelivery` 为真，调用 `probeDelivery(url, state, Math.min(ctx.stageDeadline, ctx.deadline), { strict: true, globalBudget: ctx.globalBudget })`；体检不通过则抛 `BODIAN_DELIVERY_UNUSABLE`（`candidate` 错误），自动降级下一音质或下一个候选。
   - **音质上报与日志**：
     - 按响应 `data.format` / `data.bitrate` 如实决定 `quality`（`flac` 或 `>=1000` 为 `"lossless"`，否则 `"hq"`，未提供时回退当前梯队逻辑音质）；
     - 写入 `smartCache` 并记录 info 日志：`《${task.track.name || task.id}》已由波点兜底解析（来源 ${task.source}，rid ${rid}），交付音质 ${resolution.quality}。`
6. **错误分类（`classifyError`）**：
   - `terminal`：`isTerminalError(error)`（宿主取消、`CHKSZ_RESOLUTION_TIMEOUT`、`CHKSZ_CONFIG_CHANGED`）
   - `service`：`BODIAN_UNLOCK_FAILED`、`BODIAN_NETWORK_ERROR`、`BODIAN_INVALID_RESPONSE`、`BODIAN_HTTP_429`、`BODIAN_HTTP_5xx`、`CHKSZ_REQUEST_TIMEOUT`
   - `candidate`：`BODIAN_NO_URL`、`BODIAN_INVALID_CANDIDATE`、`BODIAN_DELIVERY_UNUSABLE`、`BODIAN_BUDGET_EXHAUSTED`、其他候选级错误

### 3. 设置默认值与会话管理简化
- `src/core/runtime-adapter.js`：
  - `thirdPartyFallback` 默认值改为 **`true`**；
  - 文案更新：
    - `label`: `"波点免费源兜底（酷我接口）"`
    - `description`: `"默认开启。ChKSz 原平台不可用或冷却时，使用波点（酷我官方接口）检索无损 FLAC / 320k MP3，不消耗 ChKSz 额度；关闭后仅使用 ChKSz。"`
  - `apiKey` description 更新为说明可选配置（不配置时默认使用波点兜底）。
  - `fallbackChannelOrder` / `disabledChannels` 的 `placeholder` 从 `"jianbin"` 改为 `"bodian"`。
- `src/core/session.js`：
  - 移除 `jianbinFallback` 旧开关迁移分支；
  - `thirdPartyFallback: flag("thirdPartyFallback", true)`（未设置/空值默认 `true`，显式设置 `false` 时严格保持关闭！）；
  - 保留 `onSettingChange` 监听所有设置（含 `thirdPartyFallback`），任一设置变更立即 `invalidate()` 会话，隔离在途异步请求并清空旧缓存与熔断作用域（注意：在 `runtime.onSettingChange` 可用时直接安全挂载，不限死 `appVersion === "1.2.1"`，挂载失败时 `try/catch` 兜底由 `readConfig()` 签名检测兜底）。

### 4. ChKSz 冷探测超时收紧（降低首次 502/503 等待）
- `src/providers/chksz/policies.js`：
  - 新增导出常量：
    - `DEFAULT_REQUEST_TIMEOUT = 12_000`（网易云主请求默认 12 秒，仍受总解析 18 秒上限约束）
    - `UPSTREAM_DEGRADED_REQUEST_TIMEOUT = 8_000`（非网易 `/api/qq_music`、`/api/kugou_music` 单次请求默认 8 秒，避免首次遇到 Cloudflare 502/慢挂起时白等 20 秒）
- `src/providers/chksz/client.js`：
  - `performRequestJson` 根据 `endpoint` 选用默认超时（`/api/qq_music` 与 `/api/kugou_music` 使用 `8_000`，其余使用 `12_000`），并照旧与 `budget.deadline`、`deadline` 取最小值。

### 5. 版本号、构建产物与文档同步
- `package.json`: `"version": "0.10.0"`
- `src/meta.js`: 更新 `@changelog` 与 `@description` 反映波点（酷我接口）免费无损兜底与 ChKSz 持久化熔断快速失败。
- `npm run build` 重新生成 `dist/chksz.splayer-source.js`。
- 更新 `README.md`、`docs/providers.md`、`.agents/skills/splayer-mcp-debug/references/feature-map.md`（同步 F10 符号引用、测试路径与 `thirdPartyFallback` 默认 `true`，确保 Feature Map reference check 脚本文本与断言完全通过）。

## 测试计划与验收标准

### 1. 测试宿主与新增/更新用例
- `test/plugin-host.js`：
  - 将 `jianbinResponse` / `jianbinRequests`（`www.jbsou.cn`）替换为 `bodianResponse` / `bodianRequests`（匹配 `search.kuwo.cn` 与 `bd-api.kuwo.cn`；Range 体检请求仍走 `deliveryProbes`）；
  - 默认 `bodianResponse === undefined` 时返回快速 `{ status: 503, body: "" }`，保证既有 ChKSz 测试在不模拟波点时走完整 ChKSz 跨平台与错误断言，不受影响。
- 新增 `test/bodian-fallback.test.js`，至少覆盖：
  1. `wy` 主渠道 404 无版权时命中波点返回 `lossless`（`2000kflac`），优先 `audioHttpsUrl`；
  2. `tx`（QQ）主渠道 503 冷却后，第 2 首 QQ 歌曲 0 次 ChKSz 请求直接命中波点；
  3. `kg`（酷狗）主渠道 503 失败后命中波点；
  4. 路由顺序验证：`ChKSz 原平台` → `波点` → `ChKSz 跨平台`（波点命中时不耗 ChKSz 跨平台请求；波点未命中或失败冷却时继续走 ChKSz 跨平台）；
  5. 会话级解锁复用：同会话连续两首歌只调用 1 次 `advert/watch`；并发两首歌共享同一次 `advert/watch`；
  6. `code === 20018` 时自动重解锁并重试一次；再次 `20018` 报 `BODIAN_UNLOCK_FAILED` 并触发 `bodian` 服务熔断；
  7. 音质降级：`2000kflac` 无直链或交付体检失败时自动降级到 `320kmp3`（上报 `hq`）；请求 `hq`/`lq` 直接查 `320kmp3`；`hi-res` 请求最多上报 `lossless`（绝不虚报 `hi-res`）；
  8. 严格匹配：拒绝标题不匹配、歌手不匹配、Live/Remix 顶替原曲、时长偏差超 20 秒的候选；正确解码 `&amp;` / `&apos;` / `&nbsp;` HTML 实体；
  9. 纯 JS MD5 签名向量与波点签名算法一致性验证（含参数去符号排序 + `kuwotest` 前缀 + pathname）；
  10. `thirdPartyFallback: false` 或 `disabledChannels: "bodian"` 时发出 0 个波点请求（含搜索与解锁）；无 `apiKey` 时默认开启波点可直接解析；
  11. 预算上限、阶段超时（5s）、宿主取消、配置变更中途隔离、429 `Retry-After` 退避冷却、敏感字段（`devid`/`qimei36`/`sign`）脱敏；
  12. ChKSz 非网易请求超时验证（`<= 8_000ms`）。
- 同步更新受影响的既有测试：`test/provider-routing.test.js`、`test/fallback-coordinator.test.js`、`test/l3-remediation.test.js`、`test/unit/session.test.js`、`test/unit/router.test.js`、`test/unit/pipeline-isolation.test.js`（以及任何因 `thirdPartyFallback` 默认 `true` 或错误详情文案受影响的断言，保持各测试原有意图不变）。

### 2. 必须全部通过的离线门禁
1. `npm run build`
2. `npm test`（0 失败 / 0 跳过）
3. `npm run check`
4. `npm run check:dist`
5. `npm run check:artifact`
6. `.agents/skills/splayer-mcp-debug/references/feature-map.md` 内嵌的 Node reference check 脚本通过（exit code 0）
7. `git diff --check` 无空白/格式问题

### 3. 验收边界（由协调者执行）
- 代码审查（Diff 逐文件审查、协议/签名/竞态/熔断/脱敏/错误分类边界）；
- 全量离线门禁复跑确认；
- 使用构建后的 `dist/chksz.splayer-source.js` 在最小 VM 中注入真实 `fetch`，实测《珊瑚海》（`tx`）等真网解析链路（记录脱敏耗时与 Range 206 交付结果，不修改用户本机已安装的 SPlayer 插件，除非用户另行确认）。
