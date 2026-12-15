export const bodianSearch = (list) => ({ status: 200, body: { content: [
  { type: "other" }, { musicpage: { abslist: list } },
] } });
export const bodianUnlock = { status: 200, body: { code: 200, data: { expireTime: 1800 } } };
export const bodianAudio = (data = {}) => ({ status: 200, body: { code: 200, data: {
  audioHttpsUrl: "https://cdn.example.test/bodian.flac", format: "flac", bitrate: 2000, ...data,
} } });
export const bodianTrack = (fields = {}) => ({ MUSICRID: "MUSIC_186109",
  SONGNAME: "晴天", ARTIST: "周杰伦", DURATION: "269", ...fields });
export const makeBodianResponse = ({ list = [bodianTrack()], audio = bodianAudio(), unlock = bodianUnlock } = {}) =>
  (url) => url.host === "search.kuwo.cn" ? bodianSearch(list)
    : url.pathname.endsWith("/watch") ? unlock : audio;
