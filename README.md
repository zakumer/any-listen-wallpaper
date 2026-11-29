# any-listen 壁纸引擎

把 Wallpaper Engine 的**场景**、**网页**、**视频**和**图片**壁纸放到 [any-listen](https://github.com/any-listen/any-listen) 桌面版界面之后，并给界面加上液态玻璃、暗幕、点击涟漪、拖尾和 3D 视差。功能对齐 DSH 的 `dsh-plugin-wallpaper-engine`（吉祥物、会话头像、桌宠等 DSH 专属特性不移植）。

> any-listen 本身是 AGPL-3.0 + 禁止商业使用；本项目是对**已安装客户端**的本地增强补丁，不分发 any-listen 代码。使用前请遵守 any-listen 的许可。

- 不是 `.alix` 扩展：any-listen 的扩展 API 只有资源解析、命令、设置和 `node:vm` 隔离区，没有 UI/主题/DOM 注入点，无法渲染壁纸；因此采用「解包 asar + 注入」的方式，并且**完全可逆**。
- 不修改 Wallpaper Engine：只读取本机 WE 工程目录与创意工坊内容，不写入。
- 所有功能在本机离线运行：没有账号、没有遥测，宿主 HTTP 只监听 `127.0.0.1`。

## 效果

- 场景壁纸：内置 WebWallGL 实时渲染，支持 `scene.pkg`、松散工程目录、SceneScript、用户属性
- 网页壁纸：以 `project.json` + 入口 HTML 运行
- 视频壁纸：`<video>` 直接播放，支持音量/静音/倍速
- 图片壁纸：单图或按 WE `preset` 的幻灯片目录轮播
- 壁纸库：自动扫描本机 Wallpaper Engine（Steam 库 + 创意工坊 431960）、添加自定义文件夹、导入图片/视频、预览图、类型筛选、搜索、隐藏/恢复
- 外观：壁纸主题（独立调色板：深/浅/跟随主题、界面遮罩、面板透明度、文字阴影）、液态玻璃（模糊/饱和度/染色/描边）、壁纸亮度/对比度/饱和度/模糊/翻转
- 播放联动：把当前歌曲名、歌手、专辑、封面、进度推给支持 `MediaSource` 的场景；音频可视化（`AudioSource`）
- 轮播：定时/随机切换，可指定分组
- 后台省内存：最小化或被完全遮挡 30 秒后自动卸载场景/网页/视频，恢复可见时重新加载；失焦时自动降帧、降渲染分辨率
- 预设：整套外观导出/导入 JSON
- 入口：默认右侧贴边、自动隐藏；鼠标靠近右缘才展开按钮栏，点击把手或 `Ctrl+Shift+W` 打开抽屉面板。可在外观设置里切换「自动隐藏 / 固定 / 完全隐藏」与左右停靠
- 快捷键：`Ctrl+Shift+W` 打开/关闭面板，`Ctrl+Alt+N` 下一张，`Esc` 关闭面板/收起按钮栏

## 壁纸主题

v1.4.0 起，「背景透出」和「液态玻璃」是两件独立的事：

- **壁纸主题**始终保留 any-listen 的透明外壳，并在内置主题的 232 个 `--color-*` 基础上，重写文字、面板、按钮、边框等语义变量，因此无论当前选的是深色还是浅色主题，文字都保持可读。
- **液态玻璃**只负责模糊、饱和度和染色。关掉玻璃不会再露出原生主题的背景图，只会失去磨砂效果。
- 配色可选「跟随主题 / 深色 / 浅色」；「界面遮罩」「背景不透明度」「面板不透明度」「文字阴影」用来按壁纸明暗微调。浅色模式会自动把面板加实（约 1.5×）、把白色遮罩减弱（约 0.25×），避免整窗发灰发白。
- 关掉「启用壁纸主题」会逐个移除注入的变量，界面完整恢复 any-listen 原生主题与背景。
- 所有开关都在「外观 → 壁纸主题」。

实现上不写入 any-listen 的主题数据，也不修改 `theme_images`；主题切换时应用会重写自己的 `:root` 样式表，而插件的行内变量优先级更高，所以不会被覆盖。

## 性能与内存

动态壁纸（尤其 4K 场景和视频）主要吃显存与 renderer 进程内存。v1.3.0 起，插件在窗口最小化或被完全遮挡时不再只是「暂停」，而是按设置延迟卸载资源：

| 状态（场景壁纸，1114×728） | 总内存 | renderer | GPU |
| --- | --- | --- | --- |
| 可见、场景渲染中 | 约 1435 MB | 495 MB | 371 MB |
| 最小化 25s（v1.2 仅暂停） | 1313 MB | 476 MB | 444 MB |
| 最小化 42s（v1.3.0 释放后） | 1212 MB | 380 MB | 385 MB |

- 默认「后台释放资源」开启，延迟 30 秒：短暂 Alt-Tab 不会触发重载。
- 恢复可见后通常 0.2–1 秒重新挂载；当前壁纸、手动暂停状态、轮播配置都会保留。
- 失焦降帧：窗口可见但失去焦点时降到 30fps、75% 渲染比例，聚焦自动恢复。
- 所有开关在「播放 → 性能 / 后台」里；关闭「后台释放资源」即回到旧行为（只暂停）。
- 与「最小化暂停」的关系：关闭「最小化暂停」表示希望后台继续渲染，此时不会释放资源。

> GPU 进程内存由显卡驱动延迟回收，任务管理器里 GPU 列可能不会立刻下降；以 renderer/总内存为准。

## 系统要求

| 项目 | 要求 |
| --- | --- |
| 系统 | Windows 10 / 11（x64） |
| any-listen | 桌面版 0.10.x（安装了 `resources/app.asar` 的版本） |
| Node.js | 22+（仅安装/卸载脚本需要；也可以临时用 any-listen 自带的 Electron 以 `ELECTRON_RUN_AS_NODE=1` 执行） |
| Wallpaper Engine | 可选；没有 WE 时仍可导入本地图片/视频，或用「添加文件夹」指定壁纸目录 |
| 磁盘 | 约 60 MB（解包后的 `resources/app`，另需 `app.asar.bak` 备份） |

## 安装

> 安装会改动 any-listen 的安装目录：把 `resources/app.asar` 解包成 `resources/app`，原文件保留为 `app.asar.bak`。请先关闭 any-listen（含托盘），并确认你知道如何卸载还原（见下文）。

前置：Windows，any-listen 桌面版 0.10.x 已安装，Node 22+（仅在安装脚本里用，可临时借用 any-listen 自带的 Electron）。

```bash
# 在仓库根目录
node scripts/install.mjs --root "<any-listen 安装目录>" --dry-run   # 先看目标
node scripts/install.mjs --root "<any-listen 安装目录>"             # 安装/刷新
```

`--root` 指向 any-listen 的安装目录（含 `any-listen.exe` 与 `resources/` 的那一层），例如 `D:/Apps/any-listen`。也可以设 `ANY_LISTEN_ROOT` 环境变量后省略 `--root`。

安装脚本会：

1. 校验 `resources/app/package.json` 的 `name === "any-listen"`；
2. 首次安装：把 `resources/app.asar` 解包到 `resources/app`，原 asar 改名为 `app.asar.bak`；
3. 给 `dist/electron/main.js` 顶部注入 `require("./wallpaper-host")`，并把主窗口的 `webgl: false` 改成 `webgl: true`（桌面歌词窗不动）；
4. 给在线歌单同步加保护补丁（`/*we-sync-guard*/`）：同步后保留线上没有的本地歌曲，并修正 `songCount`，避免启动时整表覆盖导致丢歌；
5. 给 `dist/view-main/index.html` 注入 token、`wallpaper/early.js`、`wallpaper/style.css`、`wallpaper/main.js`；
6. 复制宿主与渲染端文件到 `resources/app/dist/...`；
7. 写 `resources/wallpaper-engine-install.json` 记录安装信息。

装完**完全退出 any-listen 再启动**（托盘也要退出）。

> 如果用 `ELECTRON_RUN_AS_NODE=1` 的环境变量跑过脚本，启动 GUI 前要清掉它，否则 any-listen 会以 Node 模式静默退出。

### 刷新（改了宿主/渲染端代码）

```bash
node scripts/install.mjs --root "<any-listen 安装目录>"
```

### 卸载/还原

```bash
node scripts/install.mjs --root "<any-listen 安装目录>" --uninstall
```

删除 `resources/app` 并把 `app.asar.bak` 改回 `app.asar`。

### 校验

```bash
node scripts/install.mjs --root "<any-listen 安装目录>" --verify
```

## 歌单保护与恢复

any-listen 0.10.1 在启动并加载扩展后，会对所有 `type: online` 的在线歌单做一次同步：用线上列表**整表覆盖**本地列表。当线上接口返回的歌曲变少（改版、分页、地区限制等），本地歌曲就会被静默删掉，而 `meta.songCount` 仍是旧值，于是就出现「歌单数字没变、歌却少了」。

安装本插件时会给同步函数打一个 `/*we-sync-guard*/` 补丁：

- 保留线上列表的顺序和新歌；
- 把线上没有、但本地有的歌曲追加到列表末尾（不删任何本地歌曲）；
- 同步后把 `meta.songCount` 修正为真实行数。

如果之前已经丢过歌，可以用 `.alcfg` 备份恢复（备份里没有的现有歌曲会保留）：

```bash
# 先完全退出 any-listen，并备份 AnyListenDatas 下的 .db / -wal / -shm
py -3 tools/restore-playlists.py \
  --backup "C:/Users/you/Downloads/any-listen.backup.alcfg" \
  --db "%APPDATA%/any-listen/AnyListenDatas/anylisten.data.db"

# 先看 dry-run 报告，确认后再加 --apply 写库
py -3 tools/restore-playlists.py ... --apply
```

脚本按歌单 id 对齐，只补不删，并重排 `my_list_music_info_order`、更新 `songCount`。恢复后重新打开 any-listen 即可看到完整歌单。

## 数据目录

`%APPDATA%\any-listen\AnyListenDatas\wallpaper-engine\`

| 文件 | 说明 |
| --- | --- |
| `config.json` | 外观/播放/轮播等设置 |
| `library.json` | 导入的媒体、额外文件夹、自定义标题 |
| `media/` | 导入的图片/视频 |
| `thumbs/` | 视频/图片缩略图缓存 |
| `presets/` | 导出/导入的外观预设 |
| `logs/wallpaper.log` | 宿主与渲染端日志（排障先看这里） |
| `runtime.json` | 端口、pid、版本 |
| `token.txt` | 宿主 HTTP 鉴权 token（同时复制到 `dist/view-main/wallpaper/token.txt`） |

便携版 any-listen 使用 exe 旁的 `portable/userData`。

宿主 HTTP 只监听 `127.0.0.1:43180-43189`，所有请求带 `x-we-token`（`<img>/<video>` 用 `?token=`）。

## 架构

```
any-listen 主进程
  └─ dist/electron/main.js  ← 注入 require("./wallpaper-host")
       └─ wallpaper-host（CJS）
            ├─ config.js    配置读写（原子写 + 版本迁移）
            ├─ scan.js      WE 工程扫描 / 媒体导入 / 缩略图
            ├─ server.js    127.0.0.1:43180+ HTTP（状态、库、文件、代理、预设、日志、eval）
            └─ index.js     菜单元数据、数据目录、启动/退出

渲染端 dist/view-main/wallpaper/
  ├─ early.js     经典脚本：探测端口、截获 IPC client、AudioContext、mediaSession
  ├─ main.js      组装 store/theme/glass/player/wallpaper/effects/settings
  ├─ theme.js     壁纸主题：读取内置主题调色板、注入/还原 CSS 变量
  ├─ theme-palette.js 纯函数：主题色 → 语义变量（可单测）
  ├─ wallpaper.js 场景/网页/视频/图片四种渲染器 + 轮播 + 暂停规则
  ├─ player.js    mediaSession → WebWallGL MediaSource，音频 → AudioSource
  ├─ glass.js     玻璃模糊/染色 + 几何识别玻璃面板（不再管理壁纸可见性）
  └─ settings.js  右侧入口栏与抽屉面板（壁纸库/外观/播放/特效/关于）
```

为什么不是 `.alix` 扩展：any-listen 的扩展 API（`resource`/`commands`/`settings`/`listProviders` + `isolate_context` 的 `node:vm`）没有任何 UI、主题或 DOM 注入点，无法实现壁纸渲染，所以采用「解包 asar + 注入」的方式，并且完全可逆。

## 开发

```bash
# 单元测试（用 any-listen 自带的 Electron 当 Node；node --test 在 Electron 下会 spawn EPERM）
ELECTRON_RUN_AS_NODE=1 "<any-listen 安装目录>/any-listen.exe" test/host.test.mjs

# 只跑安装校验
node scripts/install.mjs --root "<any-listen 安装目录>" --verify
```

目录：

- `src/host/` 宿主（CommonJS，有独立 `package.json`）
- `src/renderer/` 渲染端（ESM，原生 DOM，无构建步骤）
- `src/renderer/vendor/webwallgl.global.min.js` vendor 的 WebWallGL 3.0.3（MIT）
- `scripts/asar.mjs` asar 读取/解包
- `scripts/patch.mjs` 主进程与 index.html 补丁（幂等）
- `scripts/install.mjs` 安装/刷新/卸载/校验

## 排障

- 没有入口 / 没有壁纸：入口默认贴右缘自动隐藏，鼠标移到窗口右缘或按 `Ctrl+Shift+W`；仍无则看 `logs/wallpaper.log`（渲染端错误也会写 `[renderer] ...`）
- 场景 403：确认 `dist/view-main/wallpaper/token.txt` 与 `runtime.json` 同 token；WebWallGL 的 `httpSource` 必须带 `x-we-token` 头
- 界面发白：调高「外观 → 背景暗幕」，或降低壁纸亮度
- 启动即退出：确认没有 `ELECTRON_RUN_AS_NODE=1`；确认 `app.asar` 已改名且 `app/` 完整
- 原生模块报错：确认 `resources/app/dist/electron/native/better_sqlite3.node` 存在
- 歌单数字没变但歌少了：这是 any-listen 在线歌单同步的整表覆盖问题，见上面「歌单保护与恢复」；安装本插件后可防止再次发生，历史丢失的歌曲用 `tools/restore-playlists.py` 从 `.alcfg` 备份补回

## 免责声明

1. **非官方项目**。本项目由第三方开发，与 any-listen 作者、Wallpaper Engine 及 Valve 均无隶属或背书关系。「Wallpaper Engine」「any-listen」等名称只用于说明兼容对象，相关商标归各自所有者。
2. **会修改客户端文件**。安装脚本会解包 `app.asar`、改写 `dist/electron/main.js` 与 `dist/view-main/index.html`，并复制宿主/渲染代码。这属于对软件的修改，**可能触发客户端更新失效、完整性检查、崩溃或数据异常**；请自行评估风险并做好备份（卸载脚本可还原 `app.asar`，但请勿在重要数据上直接试验）。
3. **无担保**。本项目按「现状」提供，不提供任何明示或暗示的担保，包括但不限于适销性、特定用途适用性与不侵权。因使用或无法使用本项目造成的任何直接或间接损失（含数据丢失、时间损失、设备损坏），作者不承担责任。
4. **许可与商用**。本仓库代码为 MIT。但 any-listen 本体为 **AGPL-3.0 且禁止商业使用**（除非获得其作者书面许可），Wallpaper Engine 工程素材的版权归各壁纸作者所有；使用本项目时请同时遵守这些许可，**不得将本项目用于商业用途或规避 any-listen 的许可限制**。
5. **不提供壁纸内容**。仓库不包含任何 Wallpaper Engine 壁纸、Steam 创意工坊内容或 any-listen 代码；扫描到的壁纸仍由本机 WE 提供，仅用于本地渲染，请尊重壁纸作者的版权与创意工坊规则。
6. **隐私与网络**。插件不收集、不上传任何数据；宿主 HTTP 服务仅监听 `127.0.0.1:43180-43189`，用随机 token 鉴权。若你自行改动监听地址或转发端口，风险自负。
7. **合规使用**。请仅在你有权使用的软件与内容上使用本项目；因违反当地法律、软件许可或平台规则产生的后果由使用者承担。

如果你不同意以上任何一点，请不要安装或使用本项目。

## 许可

MIT（本仓库代码）。WebWallGL 为 MIT，见 `src/renderer/vendor/webwallgl.LICENSE`。any-listen 本身为 AGPL-3.0 且禁止商用，本项目不包含 any-listen 源码。
