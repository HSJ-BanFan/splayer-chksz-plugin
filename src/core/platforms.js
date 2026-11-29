import { pluginError } from "./errors.js";
import { isRecord } from "./utils.js";

export const PLATFORMS = {
  wy: { name: "ChKSz 网易云", ids: ["id", "songId", "songmid"] },
  tx: { name: "ChKSz QQ 音乐", ids: ["songmid", "mid", "id", "songId"] },
  kg: { name: "ChKSz 酷狗", ids: ["hash", "id", "songId"] },
};
export function getMusicId(source, musicInfo) {
  if (!PLATFORMS[source])
    throw pluginError(
      "CHKSZ_SOURCE_UNSUPPORTED",
      `不支持的 SPlayer 音源：${String(source)}。`,
    );
  if (!isRecord(musicInfo))
    throw pluginError("CHKSZ_TRACK_INVALID", "SPlayer 未提供有效的歌曲信息。");
  for (const key of PLATFORMS[source].ids) {
    const value = musicInfo[key];
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number" && Number.isFinite(value))
      return String(value);
  }
  throw pluginError("CHKSZ_TRACK_INVALID", "歌曲缺少平台 ID，无法请求音源。");
}
