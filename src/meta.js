export const createPluginBanner = (version) => `/**
 * @name        ChKSz 音源
 * @id          chksz.splayer-source
 * @version     ${version}
 * @description 为 SPlayer-Next 解析网易云 / QQ 音乐 / 酷狗音源：超清母带、Hi-Res、无损，默认波点（酷我接口）免费无损兜底，ChKSz 持久化熔断快速失败
 * @author      HSJ-BanFan
 * @homepage    https://github.com/HSJ-BanFan/splayer-chksz-plugin
 * @type        source
 * @grant       network
 * @apiLevel    2
 * @updateUrl   https://raw.githubusercontent.com/HSJ-BanFan/splayer-chksz-plugin/main/dist/chksz.splayer-source.js
 * @changelog   修复 Android WebView / Chromium 路由计时器触发 Illegal invocation，恢复播放地址、歌词、封面与搜索解析，兼容沙箱注入计时器
 */`;
