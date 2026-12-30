# TinyScreen Pulse

让显示器下的小电视告诉你，哪一个 AI 对话需要你回来看看。Mac 读取本机会话状态，MG01 通过 Wi-Fi 收到状态后，在 240 × 240 的屏幕上绘制界面和动画。也可以先用浏览器体验。

![运行中、完成、佛山天气、四地时钟，使用虚构任务和示例天气](docs/pulse.png)

**macOS · MG01 / ESP8266 · 配对固件 5.3.7-sign**　[交给 Agent 安装](docs/AGENT.md) · [接线与 USB 首刷](firmware/README.md) · [隐私和安全](SECURITY.md) · [故障排查](#故障排查)

## 屏幕会显示什么

| 场景 | 显示和操作 |
| --- | --- |
| 多个对话同时跑 | 按报错、待确认、完成、运行中排序。同级每 5.5 秒轮换。运行页显示应用标志、对话名和三项指标，长标题自动翻页。 |
| 需要人处理 | 红色提示错误，黄色提示审核、选择或输入。请回原应用处理。点掉提醒不会审批、拒绝或取消任务。 |
| 本轮完成 | 切到应用底色，画出对勾，「已完成」柔和闪三次，标题保持清晰。默认 30 秒后回到剩余对话或待机。完成代表本轮结束，工作质量仍需验收。 |
| 没有任务 | 天气与世界时钟各 8 秒。默认天气城市为佛山，可在设置页修改。四地从西向东为洛杉矶、伦敦、肯尼亚、东京，日期以佛山为准。Mac 负责处理夏令时。没有可用天气数据时只显示时钟。 |

底部依次是本轮平均输出速度（tok/s）、已缓存输入占输入的比例、可用额度。优先显示 5 小时窗口，其次为本周窗口。没有可靠读数时显示长横线。页面不会推测任务百分比。

## 适用范围

| 项目 | 支持情况 |
| --- | --- |
| FuBoTV 小电视 | 已在一台 ESP8266EX、4 MiB Flash、ST7789 系列 240 × 240、RGB 色序、背光低电平的实机上验证配对版。 |
| MG01 / SD2 同类板 | 仅适用于芯片、Flash 布局、屏幕和引脚全部匹配的板子。SCLK 14、MOSI 13、CS 15、DC 0、RST 2、背光 5，均为 GPIO 编号。 |
| ESP32、其他分辨率、未知引脚 | 当前构建不支持直接刷入。请勿按外壳或商品名判断。 |
| Mac | 此分支的目标平台。建议使用 Node.js 24、Python 3.12 或 3.13、PlatformIO Core 6.2、OpenSSL、Xcode 命令行工具。保持 Mac 运行且可联网。 |
| 旧手机或浏览器 | 手机通过 HTTPS 查看状态和清除提醒。Mac 本机的 Pulse 工作台提供小屏同款预览。手机使用独立网页布局。 |
| Windows / Linux | 本分支的本地监控与构建流程面向 macOS。Windows 用户可参考[上游 Tiny Screen](https://github.com/MakiseChris/Tiny-Screen)。 |

### AI 数据来源

| 应用 | 本地来源 | 限制 |
| --- | --- | --- |
| Codex | ~/.codex/sessions 下的 rollout 日志，以及可用的线程数据库和写锁 | 本机多对话实测。能读到侧栏元数据时显示会话名和项目名，项目名在 Mac 工作台查看。 |
| Google Antigravity | ~/.gemini/antigravity 下的会话摘要和日志 | 依赖客户端的数据格式。额度需要可用的 agy 或兼容的 CodexBar 数据。 |
| DeepSeek Harness（DSH） | ~/.dsh/sessions 下的 session.v4.jsonl.zstd | 需要 zstd。状态、名称和用量以客户端提供的字段为准。 |

监控器约每两秒读取一次，客户端升级可能改变日志格式。后两种应用有适配代码，未在本次发布中逐一用真实任务验收。默认不改 AI 客户端的 hooks。Mac 工作台和配对屏会显示对话标题，请留意旁人可见的信息。

## 交给 Agent 安装

复制下面这段给有本机终端权限的 Codex 或其他编程 Agent。完整的首刷、升级和排障提示词见 [docs/AGENT.md](docs/AGENT.md)。

> 帮我在这台 Mac 上安装 https://github.com/nistudyc/TinyScreen-Pulse 。先读 README、SECURITY.md 和 firmware/README.md。检查是否已有安装、密钥和配对设备，保留原有配对。先跑通本地工作台和构建测试，报告能否识别当前任务。只在确认板型、GPIO、4 MiB Flash、串口、完整备份和我的写入授权后执行 USB 首刷。已有兼容配对时优先走加密 OTA。不要上传密钥、固件、会话记录或备份。完成后用设备回报核对固件指纹、TLS、中文字库、三次闪烁和四地时钟，区分实机结果和模拟预览。

## 手动安装

### 1. 准备 Mac

已装好的依赖可跳过。需要 Git、clang++、Node.js 22.15 以上或 24、Python 3.12+、OpenSSL 和 zstd。没有 clang++ 时运行 xcode-select --install。已使用 Homebrew 的用户可用 brew install node@24 python@3.13 openssl@3 zstd，并按 Homebrew 提示把对应版本放到 PATH。

```sh
git clone https://github.com/nistudyc/TinyScreen-Pulse.git
cd TinyScreen-Pulse
python3 -m venv .venv
source .venv/bin/activate
python -m pip install 'platformio==6.2.0' 'esptool>=4,<5' Pillow
npm ci --ignore-scripts
npm run setup
npm run build:panel
npm test
npm run test:native
npm start
```

如果 Mac 有多块网卡，改用 `npm run setup -- 192.168.1.10`，把示例地址换成小电视能访问的 Mac 私网 IPv4。建议在路由器上为 Mac 保留固定地址。setup 会在本机生成独立配对密钥、证书、手机访问码和默认配置。再次运行会核对原有证书。首次启动服务后，指定私网地址会开放 HTTPS/WSS 共享，可在连接页关闭。

构建会下载固定版本的 ESP8266 依赖，生成私有固件、独立中文字库和 Mac 原生预览程序，**不会自动写入设备**。程序空间已用约 99%，修改字体或增加功能后要重新检查容量。可自行准备有权使用的透明方形 PNG，放入 firmware/private/ 下并命名为 codex.png、antigravity.png、dsh.png，然后重新构建。默认使用本项目绘制的简洁标识。

### 2. 打开工作台

- [Mac 实时工作台](http://127.0.0.1:18765/pulse.html) 显示任务列表和本机渲染预览。没有小电视也能使用。
- [主题与轮播](http://127.0.0.1:18765/settings) 可设置亮度、夜间模式、天气城市和轮播时间。
- [连接设备](http://127.0.0.1:18765/access.html) 可查看手机二维码、访问码和证书指纹。用手机前先核对证书。管理页只接受本机访问。

上面的 HTTP 地址仅在 Mac 本机使用。局域网小电视使用 WSS，手机用 HTTPS/WSS。自签证书若无法核验，请先暂停手机接入。不要对公网开放端口。

### 3. 安装到小电视

首次安装需 USB 数据线。先看 [硬件核对、整片备份、写入和恢复](firmware/README.md)。程序写入 0x0，独立中文字库写入 0x140000，缺一不可。初次通过屏幕提供的临时热点配置 2.4 GHz Wi-Fi。之后日常只需供电，数据和升级都可走 Wi-Fi。Mac 休眠或服务退出时没有新的任务推送。

### 4. 验收

先在一个对话里运行任务，观察工作台是否出现真实标题。再开另一个对话，确认它们交替出现。以下命令只输出设备状态，不打印访问码或任务内容。

```sh
curl -fsS --noproxy '*' http://127.0.0.1:18765/manage/state | node -e '
let s="";process.stdin.on("data",b=>s+=b).on("end",()=>{
 const {linkState,device:d}=JSON.parse(s), l=d?.link;
 console.log({linkState,firmware:d?.firmware,sketch:d?.sketch,tls:d?.tls,cipher:d?.cipher,font:d?.font,mode:l?.mode,flashes:l?.flashes,worldRows:l?.worldRows,strip:l?.strip});
})'
```

应看到 push、已验证的 sketch、TLS 版本和 font 为 true。已配对且暂无错误或待处理提醒时，可试播约 25 秒。需要天气已有数据且天气和时钟页都已启用。

```sh
curl -fsS --noproxy '*' -H 'X-TinyScreen: settings' -H 'Content-Type: application/json' \
  -d '{}' 'http://127.0.0.1:18765/manage/test-scenes?theme=pulseLarge&pulseCheck=1'
```

试播期间在另一终端运行上面的状态查询。正常会看到完成页 flashes 为 3、天气 mode 为 6、时钟 mode 为 3 且 worldRows 为 4。真实提醒会中止试播。设备回报能说明固件执行了哪些绘制操作，面板偏色和亮度仍以肉眼为准。

### 5. 后续升级

保留 .runtime、firmware/private 和本机已验证的旧镜像。先备份，再在原目录更新代码。检查发行说明中的字库与分区兼容性。

```sh
git pull --ff-only
source .venv/bin/activate
npm ci --ignore-scripts
npm run build:panel
npm test
npm run test:native
```

停止旧版服务并用 npm start 启动新版，确认原设备已重新连接，在另一终端、同一项目目录运行 `npm run ota`。该命令会校验配对、镜像和重连后的固件指纹。OTA 只写程序，升级时不要断电。不要把别人构建的配对镜像刷入自己的设备。

## 故障排查

| 症状 | 检查方法 |
| --- | --- |
| 找不到当前任务 | 确认 npm start 所属用户就是运行 AI 的用户，任务仍活跃，数据目录存在。检查 zstd 和 Python 版本，避免用 sudo 启动。 |
| 只有时钟 | 天气来自 Open-Meteo。检查城市、网络和设置页数据源。获取不到数据时不会编造温度。 |
| 小电视离线 | 核对 2.4 GHz、Mac 私网 IP、端口、防火墙、网段隔离和证书。Mac 改 IP 后优先恢复原地址。 |
| 中文乱码或问号 | 检查 font 回报。字库缺失需 USB 重刷匹配字库。罕见字和部分 emoji 可能不在字库内。 |
| 红蓝互换或背光异常 | 先确认板型和引脚，当前为 TFT_RGB、低电平背光。异版面板请勿直接套用。 |
| 额度为长横线 | 额度与客户端登录、模型、可用数据和有效期有关，不代表额度为零。 |
| 手机浏览器提示证书不可信 | 对照 Mac 连接页和设备浏览器显示的指纹。无法核验时仅使用本机工作台。 |
| 更换电脑或遗失密钥 | 有备份时恢复原配对、证书及地址。没有备份时重新配对并 USB 首刷。 |

## 来源与许可

基于 [MakiseChris/Tiny-Screen](https://github.com/MakiseChris/Tiny-Screen) 的 MIT 代码开发，保留上游 [LICENSE](LICENSE) 和[第三方说明](THIRD-PARTY-NOTICES.md)。本分支增加 macOS 本地监控、加密配对、Pulse 导视页面、完成动效、四地时钟与 DSH 适配。硬件和应用商标属于各自权利人。天气来自 [Open-Meteo](https://open-meteo.com/)，使用前请了解其[许可与使用条件](https://open-meteo.com/en/terms)。本仓库不分发配对固件或原厂备份。
