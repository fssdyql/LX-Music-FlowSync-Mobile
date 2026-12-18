# 构建 FS Music

Android 工程从根目录的 `package.json` 读取版本。发布目标为 arm64-v8a，包名为 `io.github.fssdyql.fsmusic`。建议使用较短的本地路径。

## 准备工具

使用 Node.js 22、Git、JDK 17、Android SDK Platform 36、Build Tools 35.0.0 和 NDK 26.1.10909125。设置 `ANDROID_HOME`，或在本机的 `android/local.properties` 指定 `sdk.dir`。

在项目根目录运行：

```sh
npm ci --ignore-scripts --legacy-peer-deps --no-audit --no-fund
npm run fs:prepare
npm run typecheck
node scripts/release-notes.cjs
```

`fs:prepare` 检查 Git 依赖的入口，必要时按锁定提交获取源码，再应用 Android 播放器补丁。每次重装依赖后都要执行。MusicFree 运行库已随源码提供。

## Release

在 Linux 或 macOS 使用 `./android/gradlew`，Windows 使用 `android\gradlew.bat`。本地构建不含签名的 Release：

```sh
./android/gradlew -p android :app:assembleRelease -PfsUnsignedRelease=true -PreactNativeArchitectures=arm64-v8a
```

输出目录为 `android/app/build/outputs/apk/release/`。未签名 APK 不可直接安装。签名构建请移除 `-PfsUnsignedRelease=true`，并在本机私有 Gradle 配置或安全环境中设置 `MYAPP_UPLOAD_STORE_FILE`、`MYAPP_UPLOAD_STORE_PASSWORD`、`MYAPP_UPLOAD_KEY_ALIAS` 和 `MYAPP_UPLOAD_KEY_PASSWORD`。不得提交密钥、口令或本机配置。

[发布工作流](../.github/workflows/release.yml) 使用 GitHub Actions Secrets：`ANDROID_KEYSTORE_BASE64`、`ANDROID_KEYSTORE_PASSWORD`、`ANDROID_KEY_ALIAS`、`ANDROID_KEY_PASSWORD`。签名证书应长期保持不变。发布前检查应用版本、ABI、签名证书、资源完整性和 SHA-256。更新版本时同步增加 `versionCode`，在更新日志的上游历史之前添加 `## [主版本.次版本.修订号] FS Music - YYYY-MM-DD` 标题。发布说明只提取当前 FS Music 版本。
