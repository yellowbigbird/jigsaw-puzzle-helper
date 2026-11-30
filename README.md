# 拼图有方

一个离线运行的安卓拼图助手，同时支持实体拼图找位置和数字／图片滑块拼图求解。中文界面，无账号、无服务器、无运行时第三方依赖。

## 安装

将 `artifacts/piecewise-debug.apk` 发送到安卓手机，打开文件安装。需要 Android 8.0 或更高版本，以及较新的 Android System WebView。首次安装时，按手机提示允许当前文件管理器安装应用。

这是本地测试签名的 APK，可以直接试用，尚未作为应用商店正式版本发布。

## 实体拼图

1. 导入或拍摄完整参考图，可裁剪掉盒面边框和文字。
2. 导入或拍摄散片照片。散片放在与拼图颜色不同的纯色背景上，彼此分开，尽量正面拍摄。
3. 自动分离出散片后，选择其中一块。若识别不完整，可调整背景分离强度并重新识别，或用「手动选块」框选一块。若这块对照小图能看出平直的边（边缘/角块），可在下方手动勾选对应方向，比自动检测更可靠。
4. 点击「寻找拼图位置」，查看参考图上的位置标记、旋转方向和相似度。

内置「试用示例」，无需准备照片即可体验完整流程。照片、进度和最多 50 条求解记录保存在设备本地；记录列表记录结果摘要，滑块记录可以重新打开原始局面。

当前实体匹配采用背景颜色分离、连通区域检测和带透明遮罩的多尺度、多角度颜色模板搜索。若散片轮廓上自动检测到平直的边，会据此对候选位置做偏向参考图边框的重新排序，但不会排除颜色上明显更优的候选——自动检测基于照片轮廓，可能受光照、分离精度影响而不够可靠。手动勾选直边则是强约束：候选位置必须贴近参考图边框**且与该边框大致平行**（不是歪斜地用一个角蹭到边框），即便颜色匹配稍差也优先于不满足这个约束的结果。它是**有参考图的逐块位置辅助**，不会无参考图自动重建整幅实体拼图，也不会同时求出所有块的唯一排列。相似度不是正确概率。复杂背景、碎片重叠、重复纹理、色差、阴影、拍摄透视、大量纯色区域或小尺寸散片都会降低匹配可靠性；真实拼图照片的准确率尚未经过样本集评估。

## 滑块拼图

- 支持 3×3 和 4×4；点击空位相邻的方块移动。
- 可输入实际游戏的数字排列，按从左到右、从上到下的顺序填写，0 表示空位。
- 可导入图片作为方块背景；编号表示其在原图中的位置，右下角留空。当前不自动识别游戏截图中的数字，需要手动输入排列。
- 自动检查有无解，使用 IDA* 和曼哈顿距离搜索最短还原路线；支持下一步、上一步、自动演示和暂停。
- 计算在独立 Worker 中运行，允许取消。默认限制约 12 秒／400 万搜索节点，4×4 深度乱序可能超过限额，此时会明确提示，不会返回伪造路线。

## 开发与验证

需要 Node.js（建议 20+）、Python 3、JDK 17、Android SDK Platform 34 和 Build Tools。不依赖 npm 包，`npm install` 不是必需步骤。

```sh
npm start              # 浏览器预览 http://127.0.0.1:4173
npm test               # 核心算法测试
npm run build:android  # 构建并校验 APK 签名
```

构建脚本优先使用 `ANDROID_HOME` 或 `ANDROID_SDK_ROOT`，否则使用 macOS 默认路径 `~/Library/Android/sdk`。可用 `JAVA_HOME` 指定 JDK。SDK 工具须事先安装；构建不下载 Gradle 或 Maven 依赖。构建过程使用官方 aapt2 → javac → d8 → zipalign → apksigner 工具链。

首次构建会在 `.keys/debug.keystore` 生成本项目的测试密钥，该目录已被忽略。保留该文件可继续覆盖安装当前测试版本。正式发布前应使用独立的发布签名流程、更新目标 SDK，并完成实机和照片样本验证。

```sh
adb install -r artifacts/piecewise-debug.apk
```

## 在 Mac 上启动和调试

快速调试界面和算法：

```sh
npm start
```

在浏览器打开 <http://127.0.0.1:4173>，使用开发者工具查看 Console、在 Sources 中给 `app.js` / `algorithms.js` 设置断点。求解在 Worker 中运行，需要选择对应 Worker 的执行上下文。修改 `web/` 文件后刷新页面即可，没有热更新。

默认端口 4173 被占用时，会自动尝试后续端口，请使用终端输出的实际地址。也可以用 `PORT=4174 npm start` 指定端口；显式指定的端口被占用时会给出错误提示。在 WebStorm 中点击停止按钮（或终端按 Ctrl+C）结束当前预览服务。

启动安卓开发版：

```sh
npm run android
# 多个模拟器运行时，显式选择目标
npm run android -- --serial emulator-5582
# 可指定本机已有的虚拟设备
npm run android -- --avd YOUR_AVD_NAME
```

脚本会构建 `artifacts/piecewise-dev.apk`，复用已启动的模拟器，或启动本机已有的 AVD，再安装并打开 App。不会默认选择真实手机；调试实机时显式传入 `--serial`。脚本启动的模拟器采用只读 AVD，本轮数据在关闭模拟器后不保留。

在 Mac 的 Chrome 中打开 `chrome://inspect/#devices`，找到「拼图有方」下的 `appassets.androidplatform.net`，点击 **inspect**，即可调试真实安卓 WebView 的 DOM、CSS、JavaScript 和 Worker。该入口需要开启 USB devices 检测。[Chrome 官方调试说明](https://developer.chrome.com/docs/devtools/remote-debugging/webviews)。

开发 APK 开启 `android:debuggable`，并仅在该标记开启时启用 WebView 调试。普通 `npm run build:android` 生成的测试签名包关闭调试。安卓包内的文件不会随浏览器预览自动更新；修改后重新执行 `npm run android`。

查看安卓日志：

```sh
~/Library/Android/sdk/platform-tools/adb -s emulator-5582 logcat -s Piecewise AndroidRuntime:E
```

## 项目结构

```text
web/                       中文响应式界面、照片处理、Worker、核心算法
android/app/src/main/      Android Activity、相册／拍照接口、限定 URI 的照片 Provider
scripts/build_android.py   无 Gradle 下载的 Android 构建脚本
scripts/serve.mjs          仅绑定本机地址的开发预览
tests/                    求解正确性、最短路径、奇偶性、超限和图像匹配测试
artifacts/                可安装 APK 和界面预览
```

Android 容器仅加载 APK 内的本地资源，不声明网络、相册读取或相机权限。相册通过系统文档选择器获取用户选中的文件，拍照通过系统相机和临时授权 URI 完成。完整照片处理和算法在设备上执行。清空求解记录不会删除当前照片；若需移除全部照片和进度，可在安卓系统应用设置中清除本应用数据。

## 当前验证范围

- 11 项自动化测试通过，包含 31 步最难 3×3 局面、两种尺寸的随机局面回放、无解与搜索上限、背景分离、旋转模板定位、直边检测、自动贴边重排序、手动确认直边在大量干扰候选下仍能找到正确贴边位置，以及拒绝只用一个角斜贴边框的伪贴边候选。
- 浏览器中验证了散片示例的识别与位置显示、3×3 自动演示还原、4×4 求解、重复数字输入校验和无解提示，以及刷新后的本机进度恢复。
- Android 14 / Pixel 3a 模拟器中验证了 APK 安装启动、散片分离与匹配标记、模式切换、系统相机拍摄和照片回传。
- APK 的 v2 / v3 签名已校验；尚未在真实安卓手机上测试，实体照片识别准确率尚无实物样本集评估。

Android 构建参考：[AAPT2](https://developer.android.com/tools/aapt2)、[系统照片与相机 Intent](https://developer.android.com/guide/components/intents-common)、[WebChromeClient 文件选择接口](https://developer.android.com/reference/android/webkit/WebChromeClient)。
