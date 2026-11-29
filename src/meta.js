export const createPluginBanner = (version) => `/**
 * @name        ChKSz 音源
 * @id          chksz.splayer-source
 * @version     ${version}
 * @description 为 SPlayer-Next 解析网易云 / QQ 音乐 / 酷狗音源：超清母带、Hi-Res、无损，无版权歌曲自动跨平台兜底
 * @author      HSJ-BanFan
 * @homepage    https://github.com/HSJ-BanFan/splayer-chksz-plugin
 * @type        source
 * @grant       network
 * @apiLevel    2
 * @updateUrl   https://raw.githubusercontent.com/HSJ-BanFan/splayer-chksz-plugin/main/dist/chksz.splayer-source.js
 * @changelog   模块化渠道管线；第三方免费兜底需手动开启，支持无 Key 解析、渠道排序与禁用、服务熔断恢复
 */`;
