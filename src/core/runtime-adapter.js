import { PLATFORMS, getMusicId } from "./platforms.js";
import { pluginError } from "./errors.js";

export const createRuntimeAdapter = (runtime) => ({
  register(metadata) {
    runtime.register(metadata);
  },
  bind({ musicUrl, musicLyric, musicPic, musicSearch }) {
    runtime.on("musicUrl", musicUrl);
    runtime.on("musicLyric", musicLyric);
    runtime.on("musicPic", musicPic);
    runtime.on("musicSearch", musicSearch);
  },
});
export const registration = {
  sources: Object.fromEntries(
    Object.entries(PLATFORMS).map(([source, { name }]) => [
      source,
      {
        name,
        actions: ["musicUrl", "musicLyric", "musicPic", "musicSearch"],
        qualities: ["lq", "sq", "hq", "lossless", "hi-res"],
      },
    ]),
  ),
  settings: [
    {
      key: "apiKey",
      type: "text",
      label: "ChKSz API Key",
      default: "",
      placeholder: "chksz_...",
      description:
        "可选；不配置时默认使用波点免费源兜底。仅保存在本机设置中，不要分享配置文件。",
    },
    {
      key: "crossPlatformFallback",
      type: "switch",
      label: "主渠道不可用时跨平台兜底",
      default: true,
      description:
        "按歌名、歌手和时长在其他平台匹配同一首歌，再使用目标平台自己的 ID 解析。ChKSz 匹配会消耗额外额度。",
    },
    {
      key: "thirdPartyFallback",
      type: "switch",
      label: "波点免费源兜底（酷我接口）",
      default: true,
      description:
        "默认开启。QQ / 酷狗优先走波点（酷我官方接口），网易云在 ChKSz 不可用或冷却时走波点，检索无损 FLAC / 320k MP3 且不消耗 ChKSz 额度；关闭后仅使用 ChKSz。",
    },
    {
      key: "fallbackChannelOrder",
      type: "text",
      label: "高级：渠道顺序",
      default: "",
      placeholder: "bodian",
      description:
        "逗号分隔渠道 ID；留空按注册顺序。仅在同一阶段、同一层级内重排。",
    },
    {
      key: "disabledChannels",
      type: "text",
      label: "高级：禁用渠道",
      default: "",
      placeholder: "bodian",
      description:
        "逗号或换行分隔渠道 ID；禁用后该渠道不会发送任何请求，包括元数据与初始化请求。",
    },
    {
      key: "directSearchFallback",
      type: "switch",
      label: "ChKSz 搜索不可用时改用 QQ 音乐公开搜索",
      default: true,
      description:
        "QQ 公开搜索找 mid，再交给 ChKSz 解析；公开搜索不消耗 ChKSz 额度。",
    },
    {
      key: "smartCache",
      type: "switch",
      label: "智能请求复用",
      default: true,
      description:
        "合并相同播放请求；缓存明确有效的地址与搜索结果，短暂跳过不可用音质。切换配置会清空。",
    },
    {
      key: "playableFirst",
      type: "switch",
      label: "可播放优先（母带档留到最后）",
      default: false,
      description:
        "网络或设备无法加载母带时，先取 hires、无损等通用档位，把网易云母带/音效档留到最后。",
    },
    {
      key: "verifyDelivery",
      type: "switch",
      label: "交付体检（返回前验证地址能拉流）",
      default: true,
      description:
        "先取播放地址的前几个字节确认可访问；CDN 请求不消耗 ChKSz 额度。",
    },
    {
      key: "economyMode",
      type: "switch",
      label: "省配额模式（减少音质与候选探测）",
      default: false,
      description:
        "仅尝试目标与标准音质；ChKSz 每个跨平台来源仅探测一个候选，最多四次请求。可能错过可播版本。",
    },
    {
      key: "metadataFallback",
      type: "switch",
      label: "允许为歌词和封面额外请求",
      default: true,
      description:
        "关闭后只使用已有缓存和供给的元数据，不为歌词、封面或宿主搜索额外请求。",
    },
  ],
};
export function bindRouter(runtime, router) {
  const adapter = createRuntimeAdapter(runtime);
  adapter.register(registration);
  adapter.bind({
    musicUrl: ({ source, quality, musicInfo }) =>
      router.resolve({
        source,
        quality,
        id: getMusicId(source, musicInfo),
        track: musicInfo,
      }),
    musicLyric: ({ source, musicInfo }) =>
      router.getLyric({ source, id: getMusicId(source, musicInfo) }),
    musicPic: ({ source, musicInfo }) => {
      if (!PLATFORMS[source])
        throw pluginError(
          "CHKSZ_SOURCE_UNSUPPORTED",
          `不支持的 SPlayer 音源：${String(source)}。`,
        );
      const supplied = [
        musicInfo?.cover,
        musicInfo?.picUrl,
        musicInfo?.album?.picUrl,
        musicInfo?.album?.cover,
      ].find(
        (value) => typeof value === "string" && /^https?:\/\//i.test(value),
      );
      return supplied
        ? Promise.resolve({ url: supplied })
        : router.getCover({ source, id: getMusicId(source, musicInfo) });
    },
    musicSearch: (task) => {
      if (!PLATFORMS[task.source])
        throw pluginError(
          "CHKSZ_SOURCE_UNSUPPORTED",
          `不支持的 SPlayer 音源：${String(task.source)}。`,
        );
      return router.searchMetadata(task);
    },
  });
}
