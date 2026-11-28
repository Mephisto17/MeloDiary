# 免费钢琴采样的选择与来源

调研日期：2026-11-28。本次为 MeloDiary 选择 **Salamander Grand Piano v3 的移动优化多力度版本**，用真实钢琴采样替代原合成声源。

**原始库为 16 力度层；本应用的移动版保留 4 个真实录制力度层，不是完整 16 层原库。** 原声、柔和、明亮三个预设均来自同一架采样钢琴，柔和／明亮通过滤波及力度映射调整，并非另外两架钢琴或两套独立采样库。

选择依据是钢琴的力度层数、来源与许可清晰度、公开采用情况，以及移动端体积控制。没有找到三种候选在同一平台、同一统计口径下的下载量或统一音质排名，因此本项目不宣称它是「下载第一」或「公认音质第一」。

## 三种候选

| 候选 | 原始采样与适用性 | 许可与 APK 再分发 | 原始下载页面／仓库 |
| --- | --- | --- | --- |
| **Salamander Grand Piano v3** | Alexander Holm 录制的 Yamaha C5；原版 16 力度层、48 kHz／24 bit，按小三度采样。多力度层适合把 p 至 ff 的变化做成音色差异。 | CC BY 3.0：允许复制、改作及商业再分发，须保留合适署名、许可链接并说明改动；可作为采样资源随 APK 分发。 | [FreePats 原始分发页](https://freepats.zenvoid.org/Piano/acoustic-grand-piano.html)、[作者原始 Archive.org 项目](https://archive.org/details/SalamanderGrandPianoV3)、[维护版 SFZ／样本仓库](https://github.com/sfzinstruments/SalamanderGrandPiano) |
| **FreePats Upright Piano KW** | Gonzalo 与 Roberto 录制、Roberto 编辑的 Kawai 立式钢琴；完整立体声版 2 力度层，也有小体积版本。更适合把安装包体积放在首位的方案。 | CC0 1.0：允许修改、嵌入与再分发，无强制署名条件；本项目仍会保留作者和来源。 | [FreePats 官方录音、许可与下载说明](https://freepats.zenvoid.org/Piano/acoustic-grand-piano.html) |
| **VSCO 2 Community Edition 的 Upright Piano** | Versilian Studios 开放管弦库中的立式钢琴，录制者为 Ivy Audio 的 Simon Dalzell。官方提供原始 WAV 与 SFZ；整套库约 3 GB，属于综合乐器库，并非专门的三角钢琴。 | 主仓库 CC0；该钢琴的作者说明另明确准许再分发、鼓励署名。可随 APK 嵌入分发，保留作者与 Versilian Studios 致谢。 | [厂商下载页](https://versilian-studios.com/vsco-community/)、[作者仓库](https://github.com/sgossner/VSCO-2-CE)、[该钢琴的录音与再分发说明](https://raw.githubusercontent.com/sgossner/VSCO-2-CE/master/Keys/Upright%20Piano/Info.txt) |

FreePats 页面中的 Salamander 是同一采样作品的分发版本，不另算一种钢琴。FreePats 也分发其他使用不同许可的音源；不能因下载站免费就假定所有资源均可嵌入应用。

## 热度证据如何使用

GitHub 公开 API 与仓库页面在调研日给出：

| 仓库 | Stars | Forks | 可说明什么 |
| --- | ---: | ---: | --- |
| [sfzinstruments/SalamanderGrandPiano](https://github.com/sfzinstruments/SalamanderGrandPiano) | 249 | 24 | 该钢琴维护版的开发者关注度。 |
| [sgossner/VSCO-2-CE](https://github.com/sgossner/VSCO-2-CE) | 707 | 93 | 整套管弦采样库的关注度，不能当作其中钢琴的下载次数。 |

这些数字会变化，Stars 与 Forks 都不是下载量或音质评分，两个仓库的内容范围也不同。Upright Piano KW 的官方分发页没有同口径的 GitHub 指标，因此不强行凑出名次。

Salamander 还有可直接核查的公开采用：Tone.js 官方的 [Sampler 示例源码](https://github.com/Tonejs/Tone.js/blob/dev/examples/sampler.html) 使用其 `audio/salamander/` 音符样本，[样本仓库](https://github.com/Tonejs/audio/tree/master/salamander) 公开可见。这说明它已有网页采样播放的实际应用；本项目选择多力度原始库，不把该示例的单套音符文件当作完整 16 层版本。

综合判断：VSCO 的整库关注度更高，但 MeloDiary 当前需要的是一架能表现逐音力度的钢琴。Salamander 的专门三角钢琴定位和明确的 16 层原始采样，更适合作为本次移动优化的起点。这是针对本项目的取舍，不是全网排名。

## 署名与许可保留

原作者：**Alexander Holm**。作品：**Salamander Grand Piano v3**。原采样许可：[Creative Commons Attribution 3.0 Unported](https://creativecommons.org/licenses/by/3.0/)；上游保留的 [完整许可](https://github.com/sfzinstruments/SalamanderGrandPiano/blob/master/LICENSE)。

CC BY 3.0 允许在任意媒介复制、再分发和改作，包括商业用途。MeloDiary 的样本资源应保留作品名、作者、来源、许可与移动优化改动说明；不能暗示原作者为应用背书，也不对这些资源附加妨碍原许可权利的限制。许可并不要求整个应用改用 CC BY，采样资源继续适用其原有许可。依据为 [Creative Commons 官方许可说明](https://creativecommons.org/licenses/by/3.0/)。

CC0 候选的无条件复制、修改与分发权限可核对 [Creative Commons 官方 CC0 说明](https://creativecommons.org/publicdomain/zero/1.0/)。VSCO 原 README 鼓励署名，MeloDiary 会尊重这一请求；这与 CC0 本身是否强制署名分开表述。

建议随资源及应用致谢保存的简短署名：

> Salamander Grand Piano v3 — Alexander Holm. CC BY 3.0. Source: FreePats／upstream repository. Modified for MeloDiary; see the processing record below.

本次实际选用的上游版本与改动见下方记录；资源自身同时保留许可与致谢。

## MeloDiary 移动优化记录

本次固定采用以下版本与移动处理参数。源文件和产物的逐文件哈希随资源清单保存，避免将上游原版规格与应用内的优化版混淆。

| 项目 | 本次移动版 |
| --- | --- |
| 固定上游版本 | [`sfzinstruments/SalamanderGrandPiano` commit `3382bf9496bba2486f5ab0de55a264d1dfc38404`](https://github.com/sfzinstruments/SalamanderGrandPiano/tree/3382bf9496bba2486f5ab0de55a264d1dfc38404) 的 FLAC 样本；每个文件的精确源 URL 见 `provenance.json`。 |
| 力度层 | 保留原始 `v2`、`v6`、`v10`、`v16` 四层；参考力度中心约为 30、49、77、124。原库其余力度层不打包。 |
| 根音与数量 | MIDI 21–108 每 3 个半音一个根音，共 30 个根音 × 4 层 = 120 个采样文件。其他音高由邻近根音重采样变调。 |
| 编码 | 原始 FLAC 转为单声道、32 kHz、MP3 CBR 96 kbps；这是有损的移动优化版，不保留原版立体声／48 kHz／24 bit 规格。 |
| 时长与电平处理 | 每个样本保留原长度与 12 秒中较短者；末尾 250 ms 淡出。不逐音响度归一化，以保留录音层间的力度关系。 |
| 校验与大小 | 120 个源文件与 120 个转码产物的来源、字节数和哈希记录于 `web/assets/piano/provenance.json`；以该文件中的实际生成值为准，不将估算大小写作实际大小。 |
| 资源与许可 | `web/assets/piano/manifest.json` 记录播放映射；同目录保留 `LICENSE`、`NOTICE.txt`、`provenance.json` 与采样文件。 |

保留四层能在手机安装包和真实力度音色之间取舍；单声道、有损编码和最长 12 秒裁切会减少原版空间感及长尾细节。原始完整音源仍可从上方源页面下载。应用的播放映射与处理参数来自本项目，不代表原作者为这些改动背书。
