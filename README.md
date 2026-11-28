# MeloDiary

把一闪而过的旋律，留在五线谱上。

MeloDiary 是一个面向安卓横屏手机的音乐灵感记录应用。本项目的第一阶段实现离线首页与基础五线谱编辑，不包含账号登录、论坛分享或声音播放。

## 第一阶段

- 首页新建乐谱、打开文件与继续最近作品。
- 默认钢琴大谱表，上方高音谱号、下方低音谱号，可调整谱表数量。
- 音符、休止符、附点、变音记号、常用连音组、倚音和小音符。
- 谱号、踏板、八度、小节线、延音线与连音线等基础标记。
- 力度、速度与自定义文字。
- 本地保存、文件备份、撤销与重做。

它适合短旋律草稿与初等记谱。本阶段采用单声部时间线，不包含完整多声部排版、出版级制谱、MusicXML 互换或播放解释器。具体语义与验收流程见 [设计与验收](docs/design.md)。

## 在电脑上预览

安装 Node.js 22 或更高版本。预览不需要安装 npm 依赖。

```sh
node scripts/serve.mjs
```

在浏览器打开 <http://127.0.0.1:4173>。以手机横屏尺寸查看最接近应用的界面。网页预览中的旋转提示不能代替 Android 系统的方向锁定。

运行数据模型和谱面测试：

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

第一版不需要账号，不将乐谱上传到服务器。作品保存在设备本地；导出的 MeloDiary JSON 文件可作为备份。清除应用数据、清除浏览器存储或卸载应用，可能移除仅保存在内部存储中的作品。

Android 外壳不申请网络或整个存储空间的访问权限。文件导入与导出通过系统文件选择器进行。

网页预览和 Android 应用是各自独立的存储环境，需要通过文件备份转移作品。本阶段没有云同步。

## 目录

```text
web/          界面、数据模型与 SVG 五线谱渲染
android/      Android 原生外壳与构建配置
scripts/      本地预览工具
tests/        数据模型与谱面验证
docs/         设计说明与验收流程
.github/      APK 构建工作流
```

谱面使用离线 SVG 矢量绘制，不依赖远程字体或图片。Android 设备需使用支持现代网页功能的 Android System WebView。
