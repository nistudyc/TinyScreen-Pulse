# MG01 硬件、首刷和恢复

[回到主页](../README.md) · [Agent 安装提示词](../docs/AGENT.md)

## 先核对实物

实测样机为 FuBoTV 小电视，ESP8266EX、4 MiB Flash、240 × 240、ST7789 系列、2.4 GHz Wi-Fi。样机的引脚判断来自原厂固件初始化和刷后显示验证，未读取面板 ID。MG01、SD2 及相同外壳可能有异版。刷写会覆盖原程序，未知板型请先查原理图或量通断。

| 屏幕信号 | ESP8266 GPIO | 备注 |
| --- | ---: | --- |
| SCLK | 14 | SPI 时钟 |
| MOSI | 13 | SPI 数据 |
| CS | 15 | 片选 |
| DC | 0 | 同时影响芯片启动模式 |
| RST | 2 | 屏幕复位 |
| BL | 5 | 低电平点亮 |

构建采用 [platformio.ini](platformio.ini) 中的 nodemcuv2、160 MHz、DOUT、ST7789_2_DRIVER、TFT_RGB、40 MHz SPI。上游硬件参考有 [SD2](https://oshwhub.com/q21182889/sd2)、[Tiny Screen](https://github.com/MakiseChris/Tiny-Screen) 和 [esp8266-ai 开发说明](https://github.com/pengchujin/esp8266-ai/blob/main/docs/DEVELOPMENT.md)。没有确认这些条件的板子不要写入。不同 ESP32 机型需要独立的屏幕驱动、分区和构建目标。

## 1. 只读核对和备份

先按[主页](../README.md)完成 setup 和 build:panel。所有命令均在项目根目录执行。用支持数据传输的 USB 线，只接目标板，退出串口监视器。以下使用 esptool 4.x。

```sh
source .venv/bin/activate
python -m serial.tools.list_ports -v
```

把下一行的示例端口替换成刚才列出的目标串口。拔插比对端口可以避免选错设备。确认输出为 ESP8266 和 4MB 后再继续。

```sh
PORT_NAME=/dev/cu.usbserial-EXAMPLE
python -m esptool --chip esp8266 --port "$PORT_NAME" flash_id
```

读取完整的 4 MiB，并与板上内容再比对一次。备份文件可能包含 Wi-Fi 密码或其他凭据，请另存一份到安全的位置。

```sh
umask 077
mkdir -p firmware/backups
BACKUP="firmware/backups/original-$(date +%Y%m%d-%H%M%S).bin"
python -m esptool --chip esp8266 --port "$PORT_NAME" --baud 460800 --after no_reset read_flash 0 0x400000 "$BACKUP" &&
test "$(stat -f%z "$BACKUP")" = 4194304 &&
python -m esptool --chip esp8266 --port "$PORT_NAME" --after no_reset verify_flash 0 "$BACKUP" &&
shasum -a 256 "$BACKUP"
```

如果读取、大小、比对任一项失败，请停止。可先降到 115200 波特重新读取。保留哈希和对应设备的记录。

## 2. 明确允许覆盖后再写入

程序镜像只属于生成它的这台 Mac。字体必须与程序对应。首刷同时写入下列两项，勿整片擦除。

| 偏移 | 文件 | 说明 |
| --- | --- | --- |
| 0x0 | firmware/.pio/build/mg01_private/firmware.bin | 含配对材料，禁止上传 |
| 0x140000 | firmware/private/cjk.bin | 由 atlas.bin 生成，当前为 394280 字节 |

以下命令会写入 Flash。保持 USB 供电，沿用刚核验过的端口和 BACKUP 变量。在同一终端逐步执行。

```sh
FW=firmware/.pio/build/mg01_private/firmware.bin
FONT=firmware/private/cjk.bin
test -s "$FW" && test "$(stat -f%z "$FONT")" = 394280 &&
test "$(stat -f%z "$BACKUP")" = 4194304 &&
python -m esptool --chip esp8266 --port "$PORT_NAME" --after no_reset verify_flash 0 "$BACKUP" &&
python -m esptool --chip esp8266 --port "$PORT_NAME" --baud 460800 --after no_reset write_flash --flash_size keep 0x0 "$FW" 0x140000 "$FONT" &&
python -m esptool --chip esp8266 --port "$PORT_NAME" verify_flash 0x0 "$FW" 0x140000 "$FONT"
```

## 3. 配网

1. 在 Mac 上运行 npm start，打开[本机连接页](http://127.0.0.1:18765/access.html)，核对局域网 IPv4、端口和访问码。
2. 连接小电视显示的 TinyScreen- 开头的临时热点。输入屏幕上的随机密码，保留无互联网连接，然后访问 [配网页](http://192.168.4.1/)。这一步仅在板子临时热点上进行。
3. 选择 Configure WiFi，输入 2.4 GHz Wi-Fi 信息。TinyScreen PC 填 Mac 的 IP 和端口，例如 192.168.1.10:18765，不含协议和路径。访问码填连接页上的 24 位小写十六进制值。请在本机输入，勿贴到聊天窗口。
4. 保存后切回日常网络。按[主页验收](../README.md#4-验收)。需要重配时，可在 115200 波特串口发送 setup 并换行，info 查询状态。后续无线升级用 npm run ota。

## 4. 仅在需要恢复原厂时使用

恢复会连同后来的配置一起覆盖，先核对这份备份属于当前设备，并与之前记录的 SHA-256 一致。不要用其他小电视的整片备份。重新打开终端后需再次设置 PORT_NAME 和 BACKUP。

```sh
shasum -a 256 "$BACKUP"
```

确认恢复后执行以下命令。

```sh
test "$(stat -f%z "$BACKUP")" = 4194304 &&
python -m esptool --chip esp8266 --port "$PORT_NAME" --baud 460800 --after no_reset write_flash --flash_size keep 0 "$BACKUP" &&
python -m esptool --chip esp8266 --port "$PORT_NAME" verify_flash 0 "$BACKUP"
```
