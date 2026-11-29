# ChKSz 音源 · SPlayer-Next 音源插件

[![CI](https://github.com/HSJ-BanFan/splayer-chksz-plugin/actions/workflows/ci.yml/badge.svg)](https://github.com/HSJ-BanFan/splayer-chksz-plugin/actions/workflows/ci.yml)
[![License](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)
[![Plugin](https://img.shields.io/badge/SPlayer--Next-source%20plugin-07c160.svg)](https://github.com/SPlayer-Dev/SPlayer-Next)

> **让 SPlayer-Next 把网易云音乐、QQ 音乐、酷狗音乐的歌放出来 —— 超清母带、Hi-Res、无损、320k，能拿多好拿多好；主渠道不可用时自动去别的平台找同一首。**

一个可导入 [SPlayer-Next](https://github.com/SPlayer-Dev/SPlayer-Next) 的原生 `source` 音源插件，基于 [ChKSz API](https://api.chksz.com/) 解析网易云（`wy`）、QQ 音乐（`tx`）、酷狗（`kg`）三平台的播放地址，并在内置歌词、封面没命中时兜底。

---

## 当前开发版：渠道模块化

入口改为独立核心与渠道模块，构建产物仍为单个脚本，保留 `0.9.0` 元数据版本。新增渠道只修改渠道目录和注册表。缺少或无效 ChKSz Key、账号或额度错误只跳过 ChKSz，已手动开启的免费渠道仍可运行。新开关 `thirdPartyFallback` 默认关闭；旧开关迁移采用下文的已验证宿主通知策略。每次配置通知都会隔离旧的异步请求，即使用户快速关闭再开启也不会恢复旧请求。

集中熔断支持单次半开探测、递增退避与可选持久化；候选缺失或校验失败保留服务故障历史。当前产物经过模块与 VM 验证，尚未安装到播放器或完成真实播放验收，详见 [Provider 指南](docs/providers.md)。

## v0.9.0 更新

- 新增**煎饼免费源兜底**（`thirdPartyFallback`，默认关闭）。手动开启后，ChKSz 主渠道无版权、上游故障或通道冷却时，先按同平台 ID 直查煎饼，再在 ChKSz 跨平台之后按歌名跨类型搜索。
- 开启第三方免费兜底会向 jbsou.cn 发送歌曲 ID 或歌名。免费渠道无需 ChKSz Key、不消耗其额度；默认关闭时没有这些请求。
- 煎饼候选没有时长字段。同平台歌名搜索和跨类型搜索都要求规范化标题严格相等、可解析歌手至少一位一致，不参与版本宽松匹配。
- 煎饼有独立请求预算与阶段时间上限。开启煎饼且 18 秒总解析预算仍有剩余时，ChKSz 用尽跨平台 8 次请求或 10 秒预算后继续尝试煎饼。
- [2026-10-14 真实验收记录](./docs/jianbin-validation.md)包含 QQ、酷狗 ID 直查和无版权跨类型路径的六条真机样本。此次修正产物尚未重跑真实网络或安装后的播放器验收。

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

| 你遇到的 | 插件怎么做 |
| --- | --- |
| 会员歌曲、Hi-Res 歌曲放不出来 | 按 ChKSz 原生档位逐级解析，`hi-res` 直达超清母带 / master |
| 网易云**没版权**的歌点了没反应 | 按歌名、歌手、时长去 QQ 音乐和酷狗找同一首，改用那边的地址播放 |
| 服务端给了地址，播放器却打不开 | **交付体检**：返回前先确认地址真能拉流，打不开就自动降一档 |
| 额度被浪费光，连续听几首就全挂 | 智能请求复用 + 429 限流冷却 + 上游通道熔断，停止无效请求 |
| 歌词、封面缺失 | 三平台歌词（含翻译、罗马音）与封面兜底 |

## 30 秒上手

1. 下载 [`dist/chksz.splayer-source.js`](./dist/chksz.splayer-source.js)（或从 [插件市场](https://github.com/SPlayer-Dev/plugins) 安装）
2. 打开 SPlayer-Next → **设置 → 插件管理 → 本地导入**，选择该文件
3. 配置 **ChKSz API Key**（到 <https://api.chksz.com/login> 获取，`chksz_` 开头），或了解隐私说明后手动开启 **第三方免费源兜底** 以使用无 Key 通道
4. 回搜索页，播放网易云 / QQ 音乐 / 酷狗歌曲即可

需要第三方免费兜底时，手动开启 **第三方免费源兜底**。默认关闭时不向 jbsou.cn 发送请求；在 `disabledChannels` 填写 `jianbin` 可禁用该渠道的解析、元数据和初始化请求。

> 插件不会改变 SPlayer-Next 的解析顺序：官方接口先解析，官方拿不到完整地址时才轮到本插件。详见 [何时会走插件](#何时会走插件)。

## 支持范围

| SPlayer 来源 | ChKSz 接口 | 平台 |
| --- | --- | --- |
| `wy` | `/api/163_music` | 网易云音乐 |
| `tx` | `/api/qq_music` | QQ 音乐（按 `mid` 解析） |
| `kg` | `/api/kugou_music` | 酷狗音乐（按 `id/hash` 解析） |

支持 `lq` / `sq` / `hq` / `lossless` / `hi-res` 五种 SPlayer 音质等级，映射到 ChKSz 原生参数：

| SPlayer 音质 | 网易云 `level` | QQ / 酷狗 `size` |
| --- | --- | --- |
| `hi-res` | `jymaster`（超清母带） | `master` |
| `lossless` | `lossless` | `flac` |
| `hq` / `sq` | `exhigh` | `320k` |
| `lq` | `standard` | `128k` |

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

| 层 | 取值 | 谁说了算 |
| --- | --- | --- |
| SPlayer 逻辑音质 | `lq` `sq` `hq` `lossless` `hi-res` | 播放器界面 |
| ChKSz 原生档位 | 网易云 `level`：`standard` `exhigh` `lossless` `hires` `jyeffect` `sky` `jymaster`；QQ / 酷狗 `size`：`128k` `320k` `flac` `hires` `master` | 接口文档 |
| CDN 实际交付 | 编码与码率（实测 128 / 320 kbps MP3、962 kbps FLAC、5667 kbps FLAC） | 响应体 `level`/`bitrate` 与文件头 |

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

| SPlayer 来源 | `source` | ChKSz 解析接口 | 平台 ID |
| --- | --- | --- | --- |
| NCM 网易云 | `wy` | `/api/163_music` | 网易云 `id` |
| QM QQ 音乐 | `tx` | `/api/qq_music` | QQ `mid` |
| KG 酷狗 | `kg` | `/api/kugou_music` | 酷狗 `id/hash` |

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

ChKSz 达到跨平台阶段上限后，已开启的免费渠道继续使用独立预算；各阶段仍受 18 秒总解析上限约束。免费兜底未成功时保留 ChKSz 阶段错误。宿主取消、配置变化和总解析超时终止整条管线；ChKSz 账户错误只冷却 ChKSz。

> 跨平台能否成功取决于目标平台的搜索和解析通道是否可用。QQ 搜索通道故障时插件仍可使用 QQ 音乐公开搜索拿 `mid`；网易云和酷狗搜索则使用 ChKSz 对应接口。若所有目标通道都不可用，插件抛出 `CHKSZ_CROSS_PLATFORM_UNAVAILABLE` 并列出真实状态，不会把服务端故障伪装成"没搜到这首歌"。

## 煎饼免费兜底（第三方免费源）

`thirdPartyFallback` 默认关闭，需手动开启。缺少或无效 Key、ChKSz 返回 `401`/`402`/`403`/`429`、主渠道无版权或上游故障时，已开启的免费渠道仍可继续。插件会向第三方免费解析站 [煎饼](https://www.jbsou.cn/)发送歌曲 ID 或歌名。免费渠道不需要 ChKSz Key。独立的 `directSearchFallback` 继续控制 ChKSz 内部 QQ 公开搜索，其结果仍需 ChKSz 按 mid 解析。

触发顺序（主渠道失败或冷却后）：

1. **煎饼同类型 ID 直查**：把原平台 ID 原样交给煎饼做 `filter=id` 精确查询（网易云数字 `id`、QQ `mid`、酷狗 32 位 `hash`），并校验返回的 `songid` 与输入一致。ID 形状不匹配时退回同平台歌名搜索，仍严格校验标题、版本与歌手。
2. **ChKSz 跨平台兜底**：原有逻辑不变（歌名、歌手、时长匹配 + 目标平台 ID 解析）。
3. **煎饼跨类型歌名搜索**：按各来源预设的跨类型顺序（都从 `kuwo` 开始）搜索，只接受规范化标题严格相等、歌手至少一位一致的候选，再逐个做交付体检。

匹配与音质限制：

- 煎饼搜索结果没有时长、没有专辑。同平台歌名搜索与跨类型搜索均不做版本宽松匹配，也不做时长校验。原曲或候选缺少可解析的歌手时，不接受歌名匹配。
- 候选条目或播放地址无效时跳过该候选，继续检查后续候选，不因此冷却整个服务。
- 煎饼交付约 320k mp3；插件固定上报 `hq`，不冒充无损或母带。播放地址按签名签发时间估算有效窗（约 28 分钟），缓存最多 5 分钟。
- 煎饼通道有独立预算（默认 6 次请求，省配额模式 3 次）与阶段时间上限（同类型 4 秒、跨类型 6 秒）。交付体检也受所在阶段的剩余时间限制。
- 服务故障使用集中熔断：2 分钟 → 10 分钟 → 30 分钟 → 最多 2 小时。Retry-After 支持秒数与 HTTP 日期，取与退避的较大值，最多 2 小时。半开时仅放行一个并发探测；成功恢复，候选失败不清空服务故障记录。

第三方免责声明：煎饼是社区免费服务，可能变更、限流或停止。关闭 `thirdPartyFallback`，或在 `disabledChannels` 中填写 `jianbin`，可停止该渠道的所有请求。

### 旧设置迁移

旧 `jianbinFallback` 不再注册。注册默认值前捕获新旧值：新值为 undefined/null/空串且旧值为 true 时，仅在已验证 SPlayer 1.2.1（API level 5）通知契约且挂载成功时迁移。其 keyed `onSettingChange(key, handler)` 同步挂载、更新缓存后通知；即使缓存中的新默认值已是 false，用户明确设置 false 仍会通知并撤销旧值迁移。新值启动时为 false、之后主动关闭、重载或切换其他配置，均不会重新启用旧值。

通知缺失、挂载失败或宿主版本尚未验证时，旧值迁移保持关闭并提示手动开启新开关；启动不会失败，显式新 true 仍能使用。安装宿主函数经过只读检查与合成记录复现，这不代表新版产物已经安装或实际播放成功。详见 [渠道生命周期与验证边界](docs/providers.md)。

## 省配额配置

| 配置 | 默认 | 行为与取舍 |
| --- | --- | --- |
| 智能请求复用（`smartCache`） | 开启 | 合并相同并发播放请求，复用有效地址、搜索结果和元数据，短暂跳过明确不可用的音质 |
| 交付体检（`verifyDelivery`） | 开启 | 返回地址前取前几个字节确认能拉流（CDN 请求，不消耗 ChKSz 额度）；打不开就降一档 |
| 可播放优先（`playableFirst`） | 关闭 | 默认母带优先；打开后先取 `hires`、无损等通用档位，把网易云母带/音效档排到最后 |
| 省配额模式（`economyMode`） | 关闭 | 只试目标音质与标准音质；跨平台每个平台最多一个候选，总共最多四次实际请求 |
| 允许为歌词和封面额外请求（`metadataFallback`） | 开启 | 关闭后只返回已有缓存里的歌词和封面，不再为这些动作单独调用接口 |
| 主渠道不可用时跨平台兜底（`crossPlatformFallback`） | 开启 | 主渠道无版权、音质不可用或上游故障时，搜索其他平台并用目标平台 ID 解析；关闭后只使用当前来源 |
| 第三方免费源兜底（`thirdPartyFallback`） | 关闭 | 手动开启后向免费渠道发送歌曲 ID 或歌名；不需 ChKSz Key，音质依渠道上限 |
| 高级渠道顺序（`fallbackChannelOrder`） | 空 | 逗号/换行分隔 ID；仅在同一阶段、同一隐私层级内重排 |
| 高级禁用渠道（`disabledChannels`） | 空 | 逗号/换行分隔 ID；该渠道不发送任何请求，包括元数据和初始化 |
| ChKSz 搜索不可用时改用 QQ 音乐公开搜索（`directSearchFallback`） | 开启 | ChKSz 的 QQ 搜索失败或无结果时，用 QQ 音乐公开接口找 `mid` 再交给 ChKSz 解析；不消耗 ChKSz 额度，但依赖第三方公开接口 |

更重视额度时，可打开省配额模式并关闭歌词/封面额外请求。省配额模式会跳过 `hires`、无损等中间探测档位，也可能跳过可播放的后续候选；它是显式取舍，不是"同样效果但保证更省"。

**智能请求复用的边界**

- 播放地址只有包含明确、有效的到期时间才缓存；在到期前 30 秒失效，最长保留 5 分钟。没有有效期的地址只合并并发请求，不用于后续播放缓存。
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

| 错误码 | 含义 |
| --- | --- |
| `CHKSZ_HTTP_401` | Key 缺失、无效或登录失效 |
| `CHKSZ_HTTP_402` | 额度耗尽；附响应头里的免费 / 付费剩余额度 |
| `CHKSZ_HTTP_403` | 访问被禁止 |
| `CHKSZ_HTTP_429` | 超过速率限制，并显示 `Retry-After` 和剩余额度 |
| `CHKSZ_HTTP_503` | 服务暂不可用 |
| `CHKSZ_RATE_LIMITED` | 处于限流冷却期，未发出请求，附带剩余秒数 |
| `CHKSZ_CHANNEL_COOLDOWN` | 某个平台处于上游故障冷却期，未发出该平台请求 |
| `CHKSZ_DELIVERY_UNUSABLE` | 整条阶梯的地址都通不过交付体检 |
| `CHKSZ_TRACK_UNAVAILABLE` | 至少一个平台真正搜索过，但没有匹配到同一首歌 |
| `CHKSZ_CROSS_PLATFORM_UNAVAILABLE` | 所有目标平台均未能完成搜索，附各通道故障或冷却状态 |
| `CHKSZ_DIRECT_SEARCH_FAILED` | QQ 公开搜索网络、HTTP、业务或响应结构失败，或处于独立冷却 |
| `CHKSZ_NETWORK_ERROR` / `CHKSZ_REQUEST_TIMEOUT` / `CHKSZ_RESOLUTION_TIMEOUT` | 网络异常 / 单次请求超时 / 整体解析超时 |
| `CHKSZ_CROSS_PLATFORM_LIMIT` | ChKSz 跨平台阶段达到请求或时间上限，且煎饼关闭或未能成功兜底 |
| `CHKSZ_CONFIG_MISSING` / `CHKSZ_CONFIG_INVALID` / `CHKSZ_CONFIG_CHANGED` | Key 缺失 / 格式错误 / 解析途中配置变化 |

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

| 测试文件 | 覆盖 |
| --- | --- |
| `test/plugin.test.js` | 请求参数、音质映射、歌词解析、错误处理 |
| `test/cross-platform.test.js` | 三个平台的跨平台匹配、候选校验与配置开关 |
| `test/source-routing.test.js` | 来源专用 ID 与接口路由 |
| `test/upstream-fallback.test.js` | 上游故障后的目标平台搜索与重新解析 |
| `test/compatibility-matrix.test.js` | 三来源 × 五音质、多歌手与上游超时场景 |
| `test/quota-routing.test.js` | 实际请求数、缓存失效、配置切换、并发复用、省配额模式 |
| `test/upstream-resilience.test.js` | 429 限流冷却、上游通道熔断、"服务端故障 vs 未匹配" |
| `test/metadata-search.test.js` | 独立歌曲封面、宿主搜索动作、平台 ID、毫秒时长、缓存与元数据开关 |
| `test/direct-search.test.js` | Lite 请求和候选校验、三类冷却隔离、缓存、取消与超时、Key 脱敏 |
| `test/delivery-probe.test.js` | 交付体检：降级、缓存、关闭、宿主不支持时放行 |
| `test/jianbin-fallback.test.js` | 煎饼默认关闭、严格歌名匹配、候选容错、Cookie 并发与续签、阶段预算、退避、取消与 ChKSz 阶段上限后的兜底 |
| `test/fallback-coordinator.test.js` | 兜底阶段调度：provider 注册顺序、启用开关、结果采纳与三类失败分流 |
| `test/provider-routing.test.js` | 无 Key 兜底、401/402/403/429 隔离、默认值插入与旧开关迁移、隐私关闭与配置代际 |
| `test/unit/` | matcher、router、session、熔断半开并发、候选不重置、持久化缺失/失败/过期数据与预算隔离 |

## 发布到 SPlayer 插件市场

官方市场投稿入口是 [SPlayer-Dev/plugins 新建插件 Issue](https://github.com/SPlayer-Dev/plugins/issues/new?template=new-plugin.yml)。投稿时选择 `source`，填写 `chksz.splayer-source`，上传 `dist\chksz.splayer-source.js`，并确认自己对脚本内容和合法性负责。机器人校验通过后会自动创建 Pull Request，维护者审核通过后才会进入市场。

## 许可与免责声明

本项目代码采用 [MIT 许可证](./LICENSE)。本项目是社区插件，与 SPlayer-Next、ChKSz、网易云音乐、QQ 音乐和酷狗音乐均无官方隶属或背书关系；音乐内容和 ChKSz API 的使用需遵守相应平台的服务条款及当地法律法规。

<sub>关键词：SPlayer-Next 插件 · 音源插件 · source plugin · 网易云音乐 · QQ 音乐 · 酷狗音乐 · 超清母带 jymaster · Hi-Res · 无损音乐 lossless · FLAC · 播放地址解析 · 无版权歌曲跨平台匹配 · ChKSz API · music source plugin · NetEase Cloud Music · QQMusic · Kugou · JavaScript</sub>
