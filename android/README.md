# 雀阵前线 · Android APK 构建（无 Gradle）

把 `..\雀阵前线-单文件版.html` 打成一个可安装的 APK。
全程用 SDK build-tools 手工拼：`aapt2` → `javac` → `d8` → `zipalign` → `apksigner`。

## 怎么用

```powershell
# 一键（推荐）
.\build.cmd

# 或者
powershell -ExecutionPolicy Bypass -File .\build-apk.ps1

# 或者直接
node build-apk.js

# 指定要打包的 HTML（默认取最新修改的那个）
node build-apk.js --source "D:\project\Mahjong Frontline\dist\雀阵前线.html"

# 指定 SDK 路径
node build-apk.js --sdk "D:\project\.android-sdk"
```

产物：`dist\雀阵前线.apk`

## 依赖

| 东西 | 位置 |
| --- | --- |
| Android SDK | `D:\project\.android-sdk`（`ANDROID_SDK_ROOT` 可覆盖） |
| build-tools | `34.0.0` |
| platform | `android-34`（`android.jar`） |
| JDK | 21（`javac` / `keytool` / `java` 在 PATH） |
| Node | 24 |

SDK 是手工装的（没有 Gradle、没有 Android Studio）：

```powershell
$env:ANDROID_SDK_ROOT = "D:\project\.android-sdk"
& "$env:ANDROID_SDK_ROOT\cmdline-tools\latest\bin\sdkmanager.bat" "platform-tools" "platforms;android-34" "build-tools;34.0.0"
```

`build-tools\dl.js` 是当初下载 `commandlinetools-win-*.zip` 用的分块并行下载器
（官方 CDN 单连接会卡死）。只有重装 SDK 时才需要。

## 工程结构

```
android/
├── AndroidManifest.xml              包名 com.mjf.frontline，minSdk 24 / targetSdk 34
├── res/values/strings.xml           app_name = 雀阵前线
├── res/mipmap-*/ic_launcher.png     5 档密度图标（make-icon.js 生成）
├── assets/index.html                构建时从单文件版复制，不手改
├── java/com/mjf/frontline/MainActivity.java
├── build-apk.js                     全部构建逻辑
├── build-apk.ps1                    PowerShell 入口（纯 ASCII）
├── build.cmd                        双击用
├── build-tools/
│   ├── make-icon.js                 纯手写 PNG 编码画图标（无第三方依赖）
│   ├── verify-apk.js                检查条目、对齐、assets 与源码是否字节一致
│   └── dl.js                        SDK 分块下载器
├── debug.jks                        自签证书（storepass/keypass=android，alias=mjf，CN=MJF）
├── build/                           中间产物，每次构建重建
└── dist/雀阵前线.apk                 产物
```

## 游戏是怎么跑起来的

游戏是纯 `Canvas + localStorage` 的单文件页面。为了**让存档能持久化**，
不能用 `file://`（origin 是 null，localStorage 行为不可靠），所以：

- 页面从 `https://mjf.local/index.html` 加载，这是个不存在的域名；
- `WebViewClient.shouldInterceptRequest` 把发往 `mjf.local` 的请求全部从
  `assets/` 里读出来返回，按扩展名给 MIME 和 `charset=utf-8`；
- 于是页面处在一个正常的 https 安全上下文里，`localStorage` 按 origin 存，重启不丢。

配套细节：

- 全屏沉浸式：`onWindowFocusChanged` 里设 `systemUiVisibility`（老 API，但 API 24–34 都吃）
- 刘海屏：API 28+ 设 `LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES`
- 不锁屏幕方向；游戏自己监听 `resize` 重绘，竖屏时会提示转横屏
- 返回键：先 `webView.canGoBack()`，否则 `finish()`
- `onPause/onResume` 里 `onPause()+pauseTimers()` / `resumeTimers()+onResume()`
- 没有任何权限（不需要 INTERNET，请求根本不出进程）

## 版本号

`build-apk.js` 从 HTML 顶部抓 `VERSION = '1.28'`，换算成
`versionName=1.28` / `versionCode=12800`（`major*10000 + minor*100 + patch`），
通过 `aapt2 link --version-code/--version-name` 写进包。
**所以 `AndroidManifest.xml` 里故意不写 versionCode/versionName**，写了会盖掉命令行的值。

## 踩过的坑

1. **build-tools 34.0.0 自带的 d8 编译不了匿名内部类**
   `lib\d8.jar` 是 `D8 8.2.2-dev`，遇到 `MainActivity$1.class` 这种会抛
   `NullPointerException: Cannot invoke "String.length()" because "<parameter1>" is null`，
   连 `new Object(){}` 都过不去。
   脚本会按顺序试：`build-tools\34.0.0\lib\d8.jar` → `cmdline-tools\latest\lib\r8.jar`
   （后者是 `D8 8.2.33`，正常）。日志里那行 WARN 就是这个，不是错误。

2. **给 JVM 传含中文的绝对路径会直接崩**
   `java -jar apksigner.jar sign --out D:\...\dist\雀阵前线.apk ...` 会让 JVM
   以 `0xC0000409`（STATUS_STACK_BUFFER_OVERRUN）fast-fail，还会把父进程 node 一起带走。
   所以脚本先签到 `build\signed.apk`（纯 ASCII），验完再在 Node 里 `copyFileSync` 成中文名。

3. **删 `dist\雀阵前线.apk` 也会让 node 崩**
   同样的 `0xC0000409`，多半是杀软/文件过滤驱动拿着句柄。
   所以脚本**不删**目标文件，直接覆盖写。

4. **javac / keytool 在管道下按 GBK 写中文**
   直接 inherit 到控制台是乱码。`tryRun()` 统一捕获字节，先判断是不是合法 UTF-8，
   不是就按 GBK 解码再打印。

5. **d8 不接受目录作为输入**
   必须逐个传 `.class` 文件，给目录会报 `Unsupported source file type`。

6. **输出目录必须提前存在**
   `d8 --output` 指向不存在的目录会报 `Invalid output`。

## 验证

```powershell
# APK 结构 / 对齐 / assets 字节一致性
node build-tools\verify-apk.js "dist\雀阵前线.apk"

# 签名
java -jar "$env:ANDROID_SDK_ROOT\build-tools\34.0.0\lib\apksigner.jar" verify --verbose --print-certs "build\signed.apk"

# 包信息（注意用 ASCII 路径，别直接把中文名传进去）
& "$env:ANDROID_SDK_ROOT\build-tools\34.0.0\aapt2.exe" dump badging "build\signed.apk"
& "$env:ANDROID_SDK_ROOT\build-tools\34.0.0\aapt2.exe" dump xmltree "build\signed.apk" --file AndroidManifest.xml
```

每次构建都会把 `aapt2 dump badging` 的结果写到 `build\badging.txt`。

## 注意

- `debug.jks` 是自签证书，只适合自己侧载安装，不能上架。
- 换机器/换 JDK 后如果想换证书，删掉 `debug.jks` 重新构建即可（`keytool` 会自动重建）。
- 覆盖安装要求签名一致：保留同一个 `debug.jks`。
