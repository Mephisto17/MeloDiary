# MeloDiary

把一闪而过的旋律，留在五线谱上。

MeloDiary 是一个面向安卓横屏手机的音乐灵感记录应用。v0.3 使用 Salamander Grand Piano 真实钢琴采样，支持离线五线谱编辑、钢琴播放与逐音力度调整；账号登录和论坛分享留待后续版本。

## 下载安装

- **[下载 Android APK · v0.3.0 预览版](https://github.com/Mephisto17/MeloDiary/releases/download/v0.3.0-preview/MeloDiary-0.3.0-preview.apk)**
- [查看发布说明和所有下载文件](https://github.com/Mephisto17/MeloDiary/releases/tag/v0.3.0-preview)
- [下载源码备份](https://github.com/Mephisto17/MeloDiary/releases/download/v0.3.0-preview/MeloDiary-0.3.0-source.zip)

需要 Android 8.0 或更高版本及较新的 Android System WebView。钢琴采样已内置，安装后可离线播放，不用另装音色包。当前是调试预览版，尚未完成安卓真机验收；此处下载的 APK 与此前提供的本地 0.1/0.2 APK 使用同一调试签名，可覆盖升级。安装或卸载前建议导出重要作品备份。

## v0.3 功能

- 首页新建乐谱、打开文件与继续最近作品。
- 默认钢琴大谱表，上方高音谱号、下方低音谱号，可调整谱表数量。
- 音符、休止符、附点、变音记号、常用连音组、倚音和小音符。
- 谱号、踏板、八度、小节线、延音线与连音线等基础标记。
- 力度、速度与自定义文字。
- 离线钢琴播放，播放中的音符高亮；默认 Salamander 采样钢琴，柔和与明亮预设使用同一套真实采样调整音色。
- 点选或拖动框选多个音符，通过数字、滑块或力度预设统一设置 MIDI 力度；可恢复「随谱面」并撤销修改。
- 本地保存、文件备份、撤销与重做。

在编辑页打开上方「播放」分区，会自动进入多选模式。点按音符可加入或移出选择，拖出矩形可选择一片音符；随后修改 1–127 的力度数值，或使用 p、mp、mf、f、ff 预设。点击播放键试听整首乐谱，再次点击停止。

它适合短旋律草稿与初等记谱，每个谱表采用单声部时间线。钢琴播放解释速度、时值、休止符、附点、连音组、延音线、踏板、八度与基本反复；不包含完整多声部排版、出版级制谱或 MusicXML 互换。具体操作见 [播放与力度](docs/playback.md)，设计范围与验收流程见 [设计与验收](docs/design.md)。

## 钢琴音色来源与下载

本版选择 **Salamander Grand Piano / Alexander Holm**，原始音源为 Yamaha C5、16 层力度采样，以 **CC BY 3.0** 授权。应用内使用经过选层、下混、重采样和压缩的手机版本，保留逐音力度与踏板控制。

- [原始音源介绍与官方下载（FreePats）](https://freepats.zenvoid.org/Piano/acoustic-grand-piano.html#SalamanderGrandPiano)
- [Salamander 音源仓库与原始文件](https://github.com/sfzinstruments/SalamanderGrandPiano)
- [下载本应用使用的手机音色包](https://github.com/Mephisto17/MeloDiary/releases/download/v0.3.0-preview/MeloDiary-Salamander-mobile-0.3.0.zip)（已包含在 APK 内，无须重复安装）
- [选型比较、热度指标与音色修改说明](docs/piano-source.md)
- [CC BY 3.0 许可说明](https://creativecommons.org/licenses/by/3.0/)

没有可靠的统一下载量榜单，本项目依据采样细节、许可、公开采用和手机体积综合选择，不把其他产品的下载量或整个管弦库的热度当作钢琴排名。作者署名、来源、修改说明和许可随应用与音色包保留；本版不包含 Keyscape 采样。

## 在电脑上预览

安装 Node.js 22 或更高版本。预览不需要安装 npm 依赖。

```sh
node scripts/serve.mjs
```

在浏览器打开 <http://127.0.0.1:4173>。以手机横屏尺寸查看最接近应用的界面。网页预览中的旋转提示不能代替 Android 系统的方向锁定。

运行数据模型、谱面、播放时间线与采样器测试：

```sh
node --test tests/*.test.mjs
```

## Android 与 APK

`android/` 提供原生 Android 外壳，将 `web/` 的本地资源装入 WebView；应用核心编辑不依赖远程网页。原生外壳负责横屏、应用生命周期及与系统文件交互的适配。

运行环境为 Android 8.0 或更高版本，应用包名为 `com.melodiary.app`。本地构建需要 JDK 17 与 Android SDK 35：

```sh
./gradlew assembleDebug
```

Windows 使用 `gradlew.bat assembleDebug`。首次构建需要下载 Gradle 与 Android 构建依赖。APK 位于 `android/app/build/outputs/apk/debug/app-debug.apk`。构建时会将 `web/` 同步为应用内资源。

GitHub Actions 工作流用于构建可下载的 APK。构建结果以实际工作流运行记录和产物为准；源码中的设计说明本身不代表已经完成 Android 实机验收。调试 APK 适合首轮安装测试；面向正式发布时应配置独立且稳定的发布签名。

## 数据与隐私

当前版本不需要账号，不将乐谱上传到服务器。作品保存在设备本地；导出的 MeloDiary JSON 文件可作为备份。清除应用数据、清除浏览器存储或卸载应用，可能移除仅保存在内部存储中的作品。

v0.3 继续使用 schema 1，兼容原有 `.melo.json` 乐谱。旧音符没有单独力度值时，仍跟随谱面力度标记；旧文件没有音色设置时使用默认采样钢琴。

Android 外壳不申请网络或整个存储空间的访问权限。文件导入与导出通过系统文件选择器进行。

网页预览和 Android 应用是各自独立的存储环境，需要通过文件备份转移作品。本阶段没有云同步。

## 目录

```text
web/          界面、数据模型、SVG 五线谱、播放时间线与钢琴采样器
web/assets/   手机钢琴采样、许可、来源与哈希清单
android/      Android 原生外壳与构建配置
scripts/      本地预览工具
tests/        数据模型、谱面、播放与采样器验证
docs/         设计说明与验收流程
.github/      APK 构建工作流
```

谱面使用离线 SVG 矢量绘制，不依赖远程字体或图片。Android 设备需使用支持现代网页功能的 Android System WebView。
