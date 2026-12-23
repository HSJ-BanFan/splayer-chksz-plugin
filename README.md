# ChKSz 音源 · SPlayer-Next 音源插件

[![CI](https://github.com/HSJ-BanFan/splayer-chksz-plugin/actions/workflows/ci.yml/badge.svg)](https://github.com/HSJ-BanFan/splayer-chksz-plugin/actions/workflows/ci.yml)
[![License](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)
[![Plugin](https://img.shields.io/badge/SPlayer--Next-source%20plugin-07c160.svg)](https://github.com/SPlayer-Dev/SPlayer-Next)

> **让 SPlayer-Next 把网易云音乐、QQ 音乐、酷狗音乐的歌放出来 —— 超清母带、Hi-Res、无损、320k，能拿多好拿多好；主渠道不可用时自动去别的平台找同一首。**

一个可导入 [SPlayer-Next](https://github.com/SPlayer-Dev/SPlayer-Next) 的原生 `source` 音源插件，基于 [ChKSz API](https://api.chksz.com/) 解析网易云（`wy`）、QQ 音乐（`tx`）、酷狗（`kg`）三平台的播放地址，并在内置歌词、封面没命中时兜底。

---

## 用安卓移动端快速体验

**只想先体验，不想手动导入插件？** 可以直接安装
[SPlayer-Next 安卓社区版（内置 ChKSz）](https://github.com/HSJ-BanFan/splayer-next-mobile-chksz)。
这是基于 SPlayer-Next-Mobile 的独立社区构建，已内置并默认启用本插件，不是上游官方安装包。

1. [下载最新正式版 APK](https://github.com/HSJ-BanFan/splayer-next-mobile-chksz/releases/latest)：大多数手机选择 **arm64-v8a**，不确定时选择 **universal**；[架构与安装指南](https://github.com/HSJ-BanFan/splayer-next-mobile-chksz/blob/main/README.zh-CN.md#安装) 中有固定下载链接，后续无需跟着版本号修改地址
2. 安装后进入 **设置 → 插件**，确认 ChKSz 已启用；无需另行下载或导入本仓库的 `.js` 脚本
3. 可先不填写 Key，保留默认开启的 **波点免费源兜底（酷我接口）**，在播放器的内置平台搜索页找到网易云 / QQ 音乐 / 酷狗曲目并尝试播放
4. 要使用 ChKSz API 的解析、搜索等功能，再到 <https://api.chksz.com/login> 获取个人 Key，并在插件设置填写 **ChKSz API Key**；移动端不附带共享 Key

**这两个项目各做什么？** 本仓库维护音源插件，移动端仓库提供播放器、界面与安卓安装包；
把插件内置只是省去手动安装步骤，不改变「官方取址优先、插件兜底」的播放流程，也不会强制每首歌都经过插件。
插件可在移动端停用；不使用插件仍可听本地音乐或连接自己的流媒体服务器。
内置脚本通常随移动端应用更新，其版本不一定与本仓库最新提交同步。

> 无 Key 可尝试免费兜底，不代表所有歌曲、全部音质或插件搜索都免 Key 可用。
> 能否播放仍取决于匹配结果、第三方渠道、网络与播放器解码；仅播放你有权访问的内容。
> 波点开启时会向酷我发送歌名、歌手及匹配后的歌曲 ID，不需要该渠道时可在插件设置关闭。
> 若手机已安装上游官方版，因签名不同不能直接覆盖；请先备份重要数据，并阅读移动端安装指南中的签名说明。

桌面端或需要自行导入脚本的用户，继续看 [30 秒上手](#30-秒上手桌面端手动导入)。

## v0.10.2 更新：修复 Android WebView 计时器调用

修复 Android WebView / Chromium 中路由计时器触发 `TypeError: Illegal invocation`，导致播放地址、歌词、封面与搜索解析失败的问题；同时保持与 SPlayer 沙箱注入计时器的兼容性。

## v0.10.1 更新：兼容 ChKSz 搜索响应结构

修复 ChKSz `/api/163_search` 返回 `data.songs`、`artists`、`picUrl` 与毫秒 `duration` 时搜索被判为空的问题；`musicSearch` 现在能正常返回网易云歌曲 ID、歌手、专辑、时长与封面。

## v0.10.0 更新：波点免费无损兜底

构建产物仍为单个 ES2022 IIFE 脚本，版本为 `0.10.0`，适合个人使用或从 GitHub 直接下载导入。新增波点（酷我官方移动端 HTTPS 接口）免费无损兜底，`thirdPartyFallback` 默认开启；缺少 ChKSz Key 也能检索并解析。显式关闭始终保持关闭。每次配置通知都会隔离旧的异步请求，即使快速关闭再开启也不会恢复旧请求。

集中熔断支持单次半开探测、递增退避与可选持久化；候选缺失或校验失败保留服务故障历史。当前产物经过模块与 VM 验证，尚未安装到播放器或完成真实播放验收，详见 [Provider 指南](docs/providers.md)。

- 解析顺序：**网易云为 ChKSz 原平台 → 波点 → ChKSz 跨平台；QQ / 酷狗为 波点 → ChKSz 原平台 → ChKSz 跨平台**，命中即停止后续请求。
- 波点通过 `search.kuwo.cn` 检索歌名、歌手与时长，再通过 `bd-api.kuwo.cn` 解锁会话并签名请求直链，支持无损 FLAC / 320k MP3，不消耗 ChKSz 额度。
- ChKSz QQ / 酷狗单次请求默认最多 8 秒，网易及其他接口最多 12 秒，均受剩余阶段预算与 18 秒总解析上限约束。持久化熔断让冷却中的原平台快速跳过。
- 会话解锁复用并合并并发请求，20018 自动重解锁并重试一次；服务故障与候选失配分别处理，敏感设备标识和签名脱敏。

## v0.8.2 更新

- 注册宿主可调用的 `musicSearch`，返回平台原生 ID、完整版本标题、歌手、专辑与 `durationMs`；QQ 搜索复用 Lite 兜底及搜索冷却。
- 网易云封面不再通过音频解析获取：优先使用传入封面、已有元数据缓存，再查询公开歌曲详情；不发送 ChKSz Key、不消耗 ChKSz 解析额度。
- `metadataFallback=false` 时不新增元数据搜索或详情请求，已有封面仍可直接使用。元数据搜索只提供第一页、最多 10 条、10 秒预算，不做后台翻页。
- 已验证网易云原曲 `108390` 的歌曲详情与封面图片均 HTTP 200。封面回归及全量测试通过；安装后的宿主封面验收仍需导入新版后完成。

## v0.8.1 更新

- QQ 备用搜索改为已验证的匿名 QQ Lite JSON POST；不读取用户 Cookie、不向 QQ 发送 ChKSz Key。
- 同时校验 HTTP、内外层业务码和歌曲列表；保留完整版本标题，避免误选 Live / Remix。
- ChKSz 搜索、QQ 公开搜索、播放解析分别冷却；搜索故障不再封掉按 `mid` 解析。
- 双重搜索失败保留两层错误；公开搜索最多一次、最多 4 秒，并服从跨平台 10 秒和总解析 18 秒预算。
- [修复验收记录](./docs/qq-lite-validation.md)：《说谎》从网易云自动兜底到 QQ，320k / FLAC 解析及 Range 体检均通过；不等同于宿主完整播放验证。

## 它解决什么问题

| 你遇到的                       | 插件怎么做                                                     |
| ------------------------------ | -------------------------------------------------------------- |
| 会员歌曲、Hi-Res 歌曲放不出来  | 按 ChKSz 原生档位逐级解析，`hi-res` 直达超清母带 / master      |
| 网易云**没版权**的歌点了没反应 | 按歌名、歌手、时长去 QQ 音乐和酷狗找同一首，改用那边的地址播放 |
| 服务端给了地址，播放器却打不开 | **交付体检**：返回前先确认地址真能拉流，打不开就自动降一档     |
| 额度被浪费光，连续听几首就全挂 | 智能请求复用 + 429 限流冷却 + 上游通道熔断，停止无效请求       |
| 歌词、封面缺失                 | 三平台歌词（含翻译、罗马音）与封面兜底                         |

## 30 秒上手（桌面端手动导入）

1. 从 GitHub 下载 [`dist/chksz.splayer-source.js`](./dist/chksz.splayer-source.js)
2. 打开 SPlayer-Next → **设置 → 插件管理 → 本地导入**，选择该文件
3. 可选配置 **ChKSz API Key**（到 <https://api.chksz.com/login> 获取，`chksz_` 开头）；**波点免费源兜底（酷我接口）** 默认开启，无 Key 也能使用
4. 回搜索页，播放网易云 / QQ 音乐 / 酷狗歌曲即可

波点会向酷我服务发送歌名、歌手检索词及匹配后的酷我歌曲 ID。关闭 **波点免费源兜底（酷我接口）**，或在 `disabledChannels` 填写 `bodian`，即可停止该渠道的全部请求。

> 插件不会改变 SPlayer-Next 的解析顺序：官方接口先解析，官方拿不到完整地址时才轮到本插件。详见 [何时会走插件](#何时会走插件)。

## 支持范围

| SPlayer 来源 | ChKSz 接口         | 平台                          |
| ------------ | ------------------ | ----------------------------- |
| `wy`         | `/api/163_music`   | 网易云音乐                    |
| `tx`         | `/api/qq_music`    | QQ 音乐（按 `mid` 解析）      |
| `kg`         | `/api/kugou_music` | 酷狗音乐（按 `id/hash` 解析） |

支持 `lq` / `sq` / `hq` / `lossless` / `hi-res` 五种 SPlayer 音质等级，映射到 ChKSz 原生参数：

| SPlayer 音质 | 网易云 `level`         | QQ / 酷狗 `size` |
| ------------ | ---------------------- | ---------------- |
| `hi-res`     | `jymaster`（超清母带） | `master`         |
| `lossless`   | `lossless`             | `flac`           |
| `hq` / `sq`  | `exhigh`               | `320k`           |
| `lq`         | `standard`             | `128k`           |

接口文档：[网易云音乐](https://api.chksz.com/docs/163_music.html) · [QQ 音乐](https://api.chksz.com/docs/qq_music.html) · [酷狗音乐](https://api.chksz.com/docs/kugou_music.html)

## 音质：默认取最好，交付自验兜底

默认按**最佳音质**解析：`hi-res` 先取网易云的 `jymaster`（超清母带）、QQ/酷狗的 `master`，逐档向下直到命中。

但"服务端返回了地址"不等于"这个地址能播"——SPlayer-Next 在播放失败时**只会换音源、不会降音质**（[`src/core/player/index.ts`](https://github.com/SPlayer-Dev/SPlayer-Next/blob/dev/src/core/player/index.ts) 的重试状态只记录要跳过的音源，音质档位全程不变）。所以插件自己补上这一层：**拿到地址后先取前几个字节确认真的能拉流**，打不开就继续降一档。

```text
请求 hi-res
  └─ 母带档 → 拿到地址 → 交付体检（Range: bytes=0-3，CDN 请求，不消耗 ChKSz 额度）
       ├─ 可访问（2xx）        → 返回，音质最好
       └─ 被拒 / 打不开 / 超时 → 降一档重试（宿主永远不会做的事）
```

- 体检结果按地址缓存 5 分钟；`verifyDelivery` 关闭后直接返回解析结果。
- 老版本宿主若不支持自定义请求头或二进制响应，体检按"无法判定"处理，**不会因此降级**。

### 音质是怎么定的

「音质」在三层里含义不同，而且**不是一一对应**：

| 层               | 取值                                                                                                                                        | 谁说了算                          |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------- |
| SPlayer 逻辑音质 | `lq` `sq` `hq` `lossless` `hi-res`                                                                                                          | 播放器界面                        |
| ChKSz 原生档位   | 网易云 `level`：`standard` `exhigh` `lossless` `hires` `jyeffect` `sky` `jymaster`；QQ / 酷狗 `size`：`128k` `320k` `flac` `hires` `master` | 接口文档                          |
| CDN 实际交付     | 编码与码率（实测 128 / 320 kbps MP3、962 kbps FLAC、5667 kbps FLAC）                                                                        | 响应体 `level`/`bitrate` 与文件头 |

映射是多对一的：`hq` 与 `sq` 共用 `exhigh` / `320k`；`hi-res` 对应 `jymaster`（网易云）/ `master`（QQ、酷狗）/ `hires` / `sky` / `jyeffect` 五个不同事实。因此：

- **请求**档位由 SPlayer 音质按上面的映射表决定；
- **上报**的 `quality` 取自响应体里服务端实际交付的档位（`level` / `bitrate` / `format`），响应体没有该字段时才退回请求档位。实测请求 `hires` 时服务端会静默返回 `lossless`（`br` 与 lossless 完全一致），此时插件上报 `lossless`，不会把已经降级的地址标成 `hi-res`；
- 网易云的 `sky` / `jyeffect` 两档插件不使用；由于 `hq` / `sq` 共用一个原生档位，`sq` 请求成功时上报 `hq`，这是能给出的最精确答案；
- 接口文档声明「服务端不做别名或降级映射」，但实测存在静默降级，所以不要用请求档位推断实际交付的档位。

### 可播放优先（可选）

母带档实测交付 192kHz/24-bit FLAC，单曲 46–150MB（同一位歌手 6 首里 4 首是母带档，最大一首 150MB）。网络或设备吃不下这么大的文件时，打开 **`playableFirst`**（默认关闭）：

```text
hires → lossless → exhigh → standard → jymaster（母带档兜底）
```

其它档位全部不可用时仍会回头尝试母带档；想换回母带优先就关掉它。

## 来源路由与跨平台兜底

SPlayer 的搜索结果会携带来源标识，插件不会根据歌名或 ID 猜平台：

| SPlayer 来源 | `source` | ChKSz 解析接口     | 平台 ID        |
| ------------ | -------- | ------------------ | -------------- |
| NCM 网易云   | `wy`     | `/api/163_music`   | 网易云 `id`    |
| QM QQ 音乐   | `tx`     | `/api/qq_music`    | QQ `mid`       |
| KG 酷狗      | `kg`     | `/api/kugou_music` | 酷狗 `id/hash` |

直接解析优先使用当前平台的精确 ID。ChKSz 文档规定：网易云使用 `id + level`，QQ 使用 `mid + size`，酷狗使用 `id + size`；QQ/酷狗的 `size` 不做别名或自动降级映射，因此音质降级由插件显式完成。详见 [网易云解析](https://api.chksz.com/docs/163_music.html)、[QQ 音乐](https://api.chksz.com/docs/qq_music.html)、[酷狗音乐](https://api.chksz.com/docs/kugou_music.html)。

当主渠道明确表示当前音质不可用，或 ChKSz 返回 `502/503/504` 上游故障时，且 `crossPlatformFallback` 开启，插件会按以下流程兜底：

1. 用去掉版本标记的歌名、第一位歌手和时长信息搜索目标平台；
2. 网易云搜索读取 `data[].id`，QQ 搜索读取 `list[].mid`，酷狗搜索读取 `list[].id`；
3. 按歌名、歌手和时长校验候选，避免把 Live、Remix 或其他版本当成原曲；QQ/酷狗必须有可校验的详情时长，网易云搜索接口不保证时长，版本宽松匹配在缺少时长时会被拒绝；
4. 使用目标平台自己的 ID 调用对应解析接口，而不是复用原平台 ID；
5. 所有候选仍受 18 秒总解析时间、8 次跨平台请求和每个平台最多 3 个候选的限制。

候选歌名必须在规范化后相同（忽略大小写、空白和标点）。这里有一个**单向**的宽松匹配：如果**原曲自己的标题带版本标记**（如 `My jealousy (Original ver.)`、`世界末日(Live)`），而候选是干净标题（`My jealousy`），则视为同一首歌；反向不成立——原曲标题干净时，带 `(Live)`、`(Remix)` 等标记的候选仍会被拒绝，避免用别的版本顶替原曲。

如果原曲带歌手信息，候选也必须提供至少一位规范化后完全相同的歌手；若原曲带时长，候选时长相差不得超过 20 秒，QQ 音乐还必须以详情接口返回的 `interval` 参与校验。匹配成功时在 SPlayer 日志中记录改用的平台；两个平台都没有匹配时抛出 `CHKSZ_TRACK_UNAVAILABLE`。

时间与请求预算：整个 `musicUrl` 解析共享约 18 秒；默认跨平台阶段每个平台最多探测 3 个候选，共享最多 8 次 ChKSz 请求和 10 秒。省配额模式将候选上限改为每个平台 1 个、请求上限改为 4 次；缓存命中不计入网络请求数。

波点在 ChKSz 跨平台之前使用独立预算；波点未命中或处于冷却时继续 ChKSz 跨平台，各阶段仍受 18 秒总解析上限约束。免费兜底未成功时保留 ChKSz 阶段错误。宿主取消、配置变化和总解析超时终止整条管线；ChKSz 账户错误只冷却 ChKSz。

> 跨平台能否成功取决于目标平台的搜索和解析通道是否可用。QQ 搜索通道故障时插件仍可使用 QQ 音乐公开搜索拿 `mid`；网易云和酷狗搜索则使用 ChKSz 对应接口。若所有目标通道都不可用，插件抛出 `CHKSZ_CROSS_PLATFORM_UNAVAILABLE` 并列出真实状态，不会把服务端故障伪装成"没搜到这首歌"。

## 波点免费兜底（酷我接口）

`thirdPartyFallback` 默认开启。缺少或无效 Key、ChKSz 返回 `401`/`402`/`403`/`429`、主渠道无版权或上游故障时，波点仍可继续。搜索使用 `search.kuwo.cn` HTTPS 接口；会话解锁和播放直链使用 `bd-api.kuwo.cn` HTTPS 接口。原平台 ID 不会当作酷我 ID；通过严格匹配取得的数字 `rid` 才用于请求直链。

- 顺序：网易云为 ChKSz 原平台 → 波点 → ChKSz 跨平台；QQ / 酷狗为波点 → ChKSz 原平台 → ChKSz 跨平台。波点命中即停止；未匹配、关闭或冷却时回退 ChKSz 原平台与跨平台。没有歌名时不发波点请求。
- 匹配检查标题、歌手和已有时长（最多偏差 20 秒），拒绝 Live / Remix 顶替原曲。高分优先，同分保留服务端顺序，最多 3 个候选，省配额模式只取 1 个。
- `lossless` / `hi-res` 依次尝试 `2000kflac`、`320kmp3`，其他音质直接尝试 `320kmp3`。响应 `format=flac` 或 `bitrate>=1000` 报 `lossless`，其他有效音质字段报 `hq`；绝不上报 `hi-res`。
- 优先 HTTPS 直链；返回前严格体检 `bytes=0-3`。无直链、网页或空数据可继续降音质或下个候选。未提供 `expire` 时不伪造有效期，波点直链缓存最多 5 分钟；有效空搜索缓存 60 秒。
- 11 位设备 ID 会话内稳定，解锁有效窗最多约 29 分钟，并发共享一次解锁。遇到 20018 重解锁并重试一次，仍失败时进入服务冷却。
- 波点阶段最多 5 秒，默认 6 次实际网络请求，省配额模式最多 4 次；每次网络请求同时扣全局预算，缓存命中不计费但仍检查会话与时间。
- 服务退避为 2 分钟 → 10 分钟 → 30 分钟 → 最多 2 小时，支持有界 Retry-After 和单次半开探测。设备 ID、qimei、签名与 token 在日志中脱敏。

显式 `thirdPartyFallback=false` 或禁用 `bodian` 会停止全部波点流量。可用的 `onSettingChange` 对全部设置挂载监听，任一通知立即失效旧会话；挂载失败或没有通知时仍用配置签名检测变化。独立的 `directSearchFallback` 控制 ChKSz 内部 QQ 公开搜索，其结果仍需 ChKSz 按 mid 解析。详见 [Provider 指南](docs/providers.md)。

## 省配额配置

| 配置                                                             | 默认 | 行为与取舍                                                                                                            |
| ---------------------------------------------------------------- | ---- | --------------------------------------------------------------------------------------------------------------------- |
| 智能请求复用（`smartCache`）                                     | 开启 | 合并相同并发播放请求，复用有效地址、搜索结果和元数据，短暂跳过明确不可用的音质                                        |
| 交付体检（`verifyDelivery`）                                     | 开启 | 返回地址前取前几个字节确认能拉流（CDN 请求，不消耗 ChKSz 额度）；打不开就降一档                                       |
| 可播放优先（`playableFirst`）                                    | 关闭 | 默认母带优先；打开后先取 `hires`、无损等通用档位，把网易云母带/音效档排到最后                                         |
| 省配额模式（`economyMode`）                                      | 关闭 | 只试目标音质与标准音质；跨平台每个平台最多一个候选，总共最多四次实际请求                                              |
| 允许为歌词和封面额外请求（`metadataFallback`）                   | 开启 | 关闭后只返回已有缓存里的歌词和封面，不再为这些动作单独调用接口                                                        |
| 主渠道不可用时跨平台兜底（`crossPlatformFallback`）              | 开启 | 波点未成功时，搜索其他 ChKSz 平台并用目标平台 ID 解析；关闭后跳过 ChKSz 跨平台阶段                                    |
| 波点免费源兜底（`thirdPartyFallback`）                           | 开启 | 向酷我发送歌曲检索词及匹配 ID；不需 ChKSz Key，支持无损 FLAC / 320k MP3                                               |
| 高级渠道顺序（`fallbackChannelOrder`）                           | 空   | 逗号/换行分隔 ID；仅在同一阶段、同一隐私层级内重排                                                                    |
| 高级禁用渠道（`disabledChannels`）                               | 空   | 逗号/换行分隔 ID；该渠道不发送任何请求，包括元数据和初始化                                                            |
| ChKSz 搜索不可用时改用 QQ 音乐公开搜索（`directSearchFallback`） | 开启 | ChKSz 的 QQ 搜索失败或无结果时，用 QQ 音乐公开接口找 `mid` 再交给 ChKSz 解析；不消耗 ChKSz 额度，但依赖第三方公开接口 |

更重视额度时，可打开省配额模式并关闭歌词/封面额外请求。省配额模式会跳过 `hires`、无损等中间探测档位，也可能跳过可播放的后续候选；它是显式取舍，不是"同样效果但保证更省"。

**智能请求复用的边界**

- ChKSz 播放地址只有明确、有效的到期时间才缓存，到期前 30 秒失效，最长 5 分钟；无有效期只合并并发请求。波点直链即使未提供有效期也最多缓存 5 分钟，不伪造返回的 `expire`。
- 按接口、平台 ID 和原生音质区分缓存，不会把低音质地址冒充高音质。网易云与 QQ/酷狗的 ID 不混用。
- 明确表示"该音质不可用"的 404 只记住 60 秒；网络故障、取消、普通 404 和账号/额度错误不缓存为歌曲不可用。
- 网易云整条音质阶梯都返回"该音质不可用"时，按歌曲记住 5 分钟（省配额模式不记）；期间同一首歌直接进入跨平台匹配，不再重跑阶梯。
- `401`/`402`/`403`/`429` 触发 ChKSz 账户熔断，期间不发送 ChKSz 请求；已开启且未禁用的免费渠道仍可继续。最短退避 2 分钟，较长 Retry-After 可以延长，最多 2 小时。
- `502`/`503`/`504` 分别冷却平台播放、搜索通道；搜索故障不影响已知 ID 的播放解析，QQ 仍可改用独立的 Lite 搜索。更换 Key 或相关配置会隔离旧账户冷却。
- 同一平台的 ChKSz 搜索对 3 个不同关键词连续返回 `404` 视为搜索通道故障，进入 2 分钟搜索冷却；有备用搜索的平台改走备用搜索，没有的跳过该平台。
- QQ Lite 网络、HTTP 或业务错误只触发独立的 2 分钟公开搜索冷却；跳过请求不会延长冷却，ChKSz 搜索和按 ID 解析仍独立运行。
- 搜索结果缓存 5 分钟、有效空搜索结果缓存 60 秒（公开搜索的结果同样如此）；公开搜索失败不缓存为空结果，缓存键不包含随机 `search_id`；跨平台仍执行歌名、歌手、时长匹配，不把搜索命中直接当作可播放。
- 歌词、封面等元数据最多复用 5 分钟；QQ/酷狗同时请求歌词和封面时共享详情请求。音频 URL 的有效期独立检查，元数据缓存不会延长其有效期。
- 每张缓存表及在途请求表最多 128 项，存于内存；重载或更换相关配置后失效。宿主支持 storage 时，仅异步保存熔断次数、截止时间和配置指纹；不保存 Key。没有 storage 或读写失败时降级为内存。

若 CDN 地址提前失效或需要立即重新探测，可关闭"智能请求复用"后重试；重新开启会建立新缓存。插件不预解析整个歌单，也不会为了刷新缓存主动发起后台请求。

## 常见问题

**为什么有些歌还是放不出来？**
三类原因：① 当前平台没有版权，或目标平台搜索不到同一首歌（插件会明确报 `CHKSZ_CROSS_PLATFORM_UNAVAILABLE` 或 `CHKSZ_TRACK_UNAVAILABLE`）；② 额度受限（返回 `CHKSZ_HTTP_429`，按提示等待熔断恢复）；③ 地址本身可拉流、但客户端解码失败——插件拿到的是完全正常的响应，这种情况插件日志不会报错。ChKSz 返回 `502/504` 时表示上游连接失败或超时，插件会尝试其他平台，但所有平台都故障时仍需稍后重试。

**怎么判断一首歌到底有没有经过插件？**
看 SPlayer 主日志（`app-data/logs/<日期>.log`）里带 `[plugin:chksz.splayer-source]` 的行：解析成功会有一行 `《歌名》已由 ChKSz 网易云解析，交付音质 …`，失败会有 `resolveUrl rejected`。两种都没有，说明官方接口已经给出可用地址、宿主根本没调用插件，此时播放失败与插件无关，请改看 `app-data/logs/native/audio-engine.<日期>.log` 里的解码记录。

**为什么显示的音质和我选的不一样？**
ChKSz 会静默降级（例如请求 `hires` 实际给 `lossless`），插件按**服务端实际交付**的档位上报告诉你真相，而不是照抄你选的档位。

**会不会很费额度？**
免费额度实测约 20 请求/分钟。一首无版权歌在"网易云阶梯 + 跨平台探测"下最多十余次请求，因此插件内置了缓存、限流冷却和通道熔断。可打开省配额模式进一步压低。

**API Key 安全吗？**
Key 只保存在 SPlayer 本机设置里，插件不会输出到日志或错误信息（已做脱敏）。请不要把 Key 提交到 Git、写进脚本、放进公开链接或截图。

**这个插件是 Navidrome 服务器吗？需要配置媒体源吗？**
都不是。它不替换 SPlayer 的搜索源，只负责给已有的三平台曲目提供播放地址，因此不需要在"媒体源配置"里添加 Navidrome。

## 解析流程

```text
SPlayer 内置搜索结果
        ↓
source key: wy / tx / kg
        ↓
本插件读取配置、渠道顺序与禁用列表
        ↓
同平台主渠道 → 同平台第三方 → 跨平台主渠道 → 跨平台第三方
（跳过未启用或被禁用渠道；解析后交付体检）
        ↓
返回 { url, quality, expire? }
```

### 何时会走插件

SPlayer-Next 的解析顺序由宿主决定，插件无法改变：官方接口先解析；取得完整、非试听的地址就直接播放，只有官方接口返回不可用、仅 VIP 或仅试听时才调用音源插件。因此"非会员但有版权"并不是是否调用插件的判断条件：关键是官方接口是否返回了可用的完整地址。如果官方已返回低音质完整地址，插件不会被调用，也就无法升级音质。参见 [SPlayer 音源解析实现](https://github.com/SPlayer-Dev/SPlayer-Next/blob/dev/src/services/audioSource.ts)。

插件按这个顺序设计：它只在被调用时才发起 ChKSz 请求，成功会写一行 `已由 … 解析` 的日志。日志里没有任何 `[plugin:chksz.splayer-source]` 行，说明这首歌根本没经过插件。

### 在 SPlayer-Next 中安装（手动配置 Key）

如果插件卡片没有显示配置按钮，可以在 SPlayer-Next DevTools 控制台中执行下面的命令（把占位符替换为你自己的 Key）：

```js
await window.api.plugins.setSetting(
  "chksz.splayer-source",
  "apiKey",
  "chksz_你的个人Key",
);
```

SPlayer 的插件设置保存在本机，修改设置后无需重新导入插件。

## 错误处理

插件会检查 HTTP 状态和 JSON 响应体中的 `code`，并转换为 SPlayer 插件错误。HTTP 状态或响应体 `code` 在 `400`–`599` 时使用 `CHKSZ_HTTP_<code>`，其他非 `200` 响应体代码使用 `CHKSZ_API_<code>`；HTTP 成功但没有播放地址时使用 `CHKSZ_NO_URL`：

| 错误码                                                                       | 含义                                                         |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------ |
| `CHKSZ_HTTP_401`                                                             | Key 缺失、无效或登录失效                                     |
| `CHKSZ_HTTP_402`                                                             | 额度耗尽；附响应头里的免费 / 付费剩余额度                    |
| `CHKSZ_HTTP_403`                                                             | 访问被禁止                                                   |
| `CHKSZ_HTTP_429`                                                             | 超过速率限制，并显示 `Retry-After` 和剩余额度                |
| `CHKSZ_HTTP_503`                                                             | 服务暂不可用                                                 |
| `CHKSZ_RATE_LIMITED`                                                         | 处于限流冷却期，未发出请求，附带剩余秒数                     |
| `CHKSZ_CHANNEL_COOLDOWN`                                                     | 某个平台处于上游故障冷却期，未发出该平台请求                 |
| `CHKSZ_DELIVERY_UNUSABLE`                                                    | 整条阶梯的地址都通不过交付体检                               |
| `CHKSZ_TRACK_UNAVAILABLE`                                                    | 至少一个平台真正搜索过，但没有匹配到同一首歌                 |
| `CHKSZ_CROSS_PLATFORM_UNAVAILABLE`                                           | 所有目标平台均未能完成搜索，附各通道故障或冷却状态           |
| `CHKSZ_DIRECT_SEARCH_FAILED`                                                 | QQ 公开搜索网络、HTTP、业务或响应结构失败，或处于独立冷却    |
| `CHKSZ_NETWORK_ERROR` / `CHKSZ_REQUEST_TIMEOUT` / `CHKSZ_RESOLUTION_TIMEOUT` | 网络异常 / 单次请求超时 / 整体解析超时                       |
| `CHKSZ_CROSS_PLATFORM_LIMIT`                                                 | ChKSz 跨平台阶段达到请求或时间上限，且波点关闭或未能成功兜底 |
| `CHKSZ_CONFIG_MISSING` / `CHKSZ_CONFIG_INVALID` / `CHKSZ_CONFIG_CHANGED`     | Key 缺失 / 格式错误 / 解析途中配置变化                       |

错误和日志会隐藏 API Key。插件不会对 `401`、`402`、`403`、`429` 无限重试。三个平台仅对明确表示音质不可用的 `404` 尝试较低音质，逻辑降级顺序为 `hi-res` → `lossless` → `hq` → `sq` → `lq`；由于 ChKSz 将 `hq` 和 `sq` 映射到同一个原生音质，相同的 API 音质不会重复请求。

## 当前限制

- SPlayer-Next 必须支持原生插件 API；如果应用版本过旧导致插件加载失败，请先升级 SPlayer-Next。
- ChKSz 返回的播放地址可能有时效；没有明确到期时间、已过缓存期或关闭智能复用时，重新解析仍需调用 API。
- 实际接口请求可能消耗 ChKSz 配额，请避免批量预解析；智能复用只能减少重复请求，不能改变服务端计费规则。
- 跨平台匹配按歌名、歌手和时长判断，仍可能匹配到现场版、翻唱或不同混音；匹配错误时可关闭开关并反馈歌曲 ID。
- 跨平台会保留每个平台自己的 ID：网易云使用 `id`，QQ 使用 `mid`，酷狗使用 `id/hash`，不会把一个平台的 ID 直接发给另一个平台。
- 跨平台依赖目标平台的搜索与解析通道。QQ 搜索通道故障时插件会改用 QQ 音乐公开搜索，但按 `mid` 解析仍需 ChKSz；搜索与播放解析返回 `502/503/504` 时分别进入短暂冷却，不把搜索故障扩大为整个播放平台故障。
- QQ Lite 公开搜索是第三方接口，可能随时变动或限流；失败时保留 ChKSz 与公开搜索的错误信息，不把 HTTP 200 但业务失败当作正常空结果。公开搜索一次最多 4 秒，不自动重试。
- ChKSz 免费额度实测限制约 20 请求/分钟。连续试听多首无版权歌会触发限流；插件会用限流冷却与通道熔断止损，但仍建议连续失败时按提示等待熔断恢复。
- 网易云返回的播放地址本身可拉流时，插件不保证其容器与声明一致（实测出现 `Content-Type: audio/mpeg` 的 FLAC）。这类播放失败发生在客户端解码阶段，插件日志不会报错。
- 仅使用你有权访问和播放的音乐，并遵守 ChKSz、音乐平台及当地法律法规。

## 开发与测试

需要 Node.js 20 或更高版本。入口是 `src/index.js`，核心与渠道为独立 ESM 模块；esbuild 仅用于构建，产物不依赖 Node、npm 包或 polyfill。新增、替换或下线渠道只修改渠道目录和注册表，详见 [Provider 指南](docs/providers.md)。

```powershell
npm ci            # 安装锁定的构建依赖
npm test          # 直接模块测试 + dist 产物的最小 VM 宿主
npm run build     # 把 ESM 入口打包为 dist\chksz.splayer-source.js
npm run check     # 语法检查
npm run check:dist     # 内存重打包与已提交产物字节一致
npm run check:artifact # 产物在最小 VM 中注册并解析
```

| 测试文件                            | 覆盖                                                                                             |
| ----------------------------------- | ------------------------------------------------------------------------------------------------ |
| `test/plugin.test.js`               | 请求参数、音质映射、歌词解析、错误处理                                                           |
| `test/cross-platform.test.js`       | 三个平台的跨平台匹配、候选校验与配置开关                                                         |
| `test/source-routing.test.js`       | 来源专用 ID 与接口路由                                                                           |
| `test/upstream-fallback.test.js`    | 上游故障后的目标平台搜索与重新解析                                                               |
| `test/compatibility-matrix.test.js` | 三来源 × 五音质、多歌手与上游超时场景                                                            |
| `test/quota-routing.test.js`        | 实际请求数、缓存失效、配置切换、并发复用、省配额模式                                             |
| `test/upstream-resilience.test.js`  | 429 限流冷却、上游通道熔断、"服务端故障 vs 未匹配"                                               |
| `test/metadata-search.test.js`      | 独立歌曲封面、宿主搜索动作、平台 ID、毫秒时长、缓存与元数据开关                                  |
| `test/direct-search.test.js`        | Lite 请求和候选校验、三类冷却隔离、缓存、取消与超时、Key 脱敏                                    |
| `test/delivery-probe.test.js`       | 交付体检：降级、缓存、关闭、宿主不支持时放行                                                     |
| `test/bodian-fallback.test.js`      | 波点默认开启、严格匹配、FLAC / MP3 梯队、会话解锁并发与重试、缓存、预算、退避、取消及 ChKSz 超时 |
| `test/unit/bodian-md5.test.js`      | RFC 1321 向量、UTF-8 与纯 JS 最小 VM、波点查询排序签名                                           |
| `test/fallback-coordinator.test.js` | 兜底阶段调度：provider 注册顺序、启用开关、结果采纳与三类失败分流                                |
| `test/provider-routing.test.js`     | 无 Key 默认兜底、401/402/403/429 隔离、默认值插入、显式关闭与配置代际                            |
| `test/unit/`                        | matcher、router、session、熔断半开并发、候选不重置、持久化缺失/失败/过期数据与预算隔离           |

## 分发方式

本插件已在 SPlayer 官方插件市场上架，也支持从 GitHub 下载脚本后自行导入。
也可安装 [内置 ChKSz 的安卓社区版](https://github.com/HSJ-BanFan/splayer-next-mobile-chksz/releases/latest) 快速体验，
无需手动导入；内置插件随该移动端应用分发与更新，相关许可见移动端的
[第三方声明](https://github.com/HSJ-BanFan/splayer-next-mobile-chksz/blob/main/THIRD_PARTY_NOTICES.md)。

## 许可与免责声明

本项目代码采用 [MIT 许可证](./LICENSE)。本项目是社区插件，与 SPlayer-Next、ChKSz、网易云音乐、QQ 音乐和酷狗音乐均无官方隶属或背书关系；音乐内容和 ChKSz API 的使用需遵守相应平台的服务条款及当地法律法规。

<sub>关键词：SPlayer-Next 插件 · 音源插件 · source plugin · 网易云音乐 · QQ 音乐 · 酷狗音乐 · 超清母带 jymaster · Hi-Res · 无损音乐 lossless · FLAC · 播放地址解析 · 无版权歌曲跨平台匹配 · ChKSz API · music source plugin · NetEase Cloud Music · QQMusic · Kugou · JavaScript</sub>
