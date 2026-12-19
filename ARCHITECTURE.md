# 城市与地铁（Metro Game 社区版）架构与实现原理

这份文档用尽量直观的方式，讲清楚 **Metro Game 社区版** 的整体架构，以及它如何在没有游戏引擎（如 Unity）、没有前端框架（如 React）、也没有后端服务器的情况下，实现一座包含 **24 张地图、百年历史演进、真实交通模拟与跨平台运行** 的城市地铁经营游戏。

> **注**：本作基于 VinsonFung 原作 **City and Metro v2.7** 底座，叠加了社区版的多项扩展机制（独立站台长度、立体换乘通道、建设专项额度、新增城市地图等），并完成了 Windows 单文件桌面版与 Android 横屏 APK 的封装。

---

## 一、项目全景与总体架构

### 1. 核心技术选型

| 层次 | 选型 | 为什么这么选 |
| :--- | :--- | :--- |
| 运行底座 | 原生 HTML / CSS / JavaScript（全局命名空间 `window.CM`） | 零构建依赖、浏览器即开即玩、调试直接、一套源码通吃三端 |
| 渲染引擎 | HTML5 **Canvas 2D** + 后台 `OffscreenCanvas` 瓦片线程 | 矢量道路/海岸线清晰无锯齿，原生支持 2D 俯视与 2.5D 等距切换 |
| 重计算加速 | **Rust → WebAssembly**（`road.rs` → `road-kernel.js`）+ **Web Worker** 并行 | 把最耗时的全城道路最短路计算从主线程剥离，加速且不卡画面 |
| 本地持久化 | 统一存档抽象（浏览器 `IndexedDB` / 桌面原子写文件 / 安卓本地文件） | 无需账号与服务器，存档体积可达数十 MB 且防崩溃损坏 |
| 跨平台壳 | Web（`dist/`）· Electron + C# 自解压单文件 EXE · Android `WebView` APK | 核心游戏逻辑零改动，各平台只实现“读静态资源 + 存取存档 + 文件导出” |

### 2. 总体分层架构图

```mermaid
flowchart TD
    subgraph Shells["三端运行壳（只负责承载页面与本地能力）"]
        W["浏览器 Web (dist/)"]
        D["Windows 桌面版 (Launcher.cs + Electron)"]
        A["Android 横屏版 (MainActivity + WebView + MetroBridge)"]
    end

    subgraph UI["界面与交互层"]
        U1["轻量 DOM 框架 & 页面抽屉 (ui.js / pages.js / screens.js)"]
        U2["地图交互工具机 (tools.js / sketch.js / quick.js)"]
        U3["经营总览「地铁芯」 (opsapp.js / stats.js / todo.js)"]
        U4["社区版扩展 UI (community-*-ui.js)"]
        U5["多语言与氛围 (i18n.js / sound.js / soundscape.js)"]
    end

    subgraph Render["渲染与视觉层"]
        R1["主画布渲染器 (render.js / sites.js / scenery.js)"]
        R2["后台瓦片绘制线程 (tile-worker.js)"]
        R3["动态世界展示 (agents.js / bgtransit.js / follow.js)"]
        R4["线网示意图与回放 (netlayout.js / netmap.js / netreplay.js)"]
    end

    subgraph Core["核心游戏引擎与社区规则层"]
        G1["总控状态与时钟 (game.js / main.js)"]
        G2["城市底盘与演进 (city.js / eras.js / facility.js / traits.js)"]
        G3["地铁网络与草案 (metro.js / community.js / community-interchange.js)"]
        G4["车队与列车调度 (fleet.js / community-service.js)"]
        G5["经济、公司与任务 (economy.js / macro.js / corp.js / taskplans.js)"]
        G6["存档与版本迁移 (save.js / maps.js / community-migration.js)"]
    end

    subgraph Compute["高性能计算层"]
        S1["交通四阶段求解器 (sim.js / bgnet.js / traffic-cache.js)"]
        S2["Rust/WASM 道路最短路内核 (road.rs -> road-kernel.js)"]
    end

    subgraph Data["内容与数据层"]
        D1["全局规则配置 (config.js)"]
        D2["24 张地图地理与历史数据 (geo_*.js + data_*.js)"]
    end

    Shells --> UI
    Shells --> Core
    UI --> Core
    UI --> Render
    Render --> Core
    Core --> Compute
    Core --> Data
    Compute --> Data
```

### 3. 仓库目录总览

| 路径 | 作用 |
| :--- | :--- |
| [game/index.html](game/index.html) | 游戏唯一入口；按依赖顺序用 `<script>` 逐个挂载所有模块到 `window.CM` |
| [game/js/](game/js/) | 全部核心源码（逻辑、渲染、UI、24 张地图的数据与地理文件） |
| [game/css/](game/css/) | 主题变量与界面样式（含 `style.css` 及社区版样式补丁） |
| [game/src-sim/](game/src-sim/) | 道路最短路 Rust 内核源码（`road.rs`）与 Worker 脚本 |
| [game/desktop/](game/desktop/) | Windows 桌面版外壳：C# 自解压启动器与 Electron 主进程/预加载脚本 |
| [game/scripts/](game/scripts/) | 构建脚本（`build.mjs`、`build-desktop.ps1`、`build-road-kernel.mjs`）与自动化回归测试 |
| [game/dist/](game/dist/) | 打包生成的纯净网页发布目录（同时作为 EXE 与 APK 的静态资源来源） |
| [android/](android/) | Android 横屏 APK 工程（Java 原生桥接、SAF 导入导出、平板键鼠支持） |
| [Metro Game.exe](Metro%20Game.exe) | 打包好的 Windows 单文件桌面版 |
| [Metro Game.apk](Metro%20Game.apk) | 打包好的 Android 横屏安装包 |
| [backups/](backups/) | 上游源码参考、构建缓存、历史版本快照与验证脚本 |
| [资料/](资料/) | 开发方案、核查分析与历次更新记录 |

---

## 二、游戏是如何“运转”起来的？

### 1. 核心游戏闭环

整个模拟游戏本质上是一条**持续循环的因果链**：

```mermaid
flowchart LR
    A["城市底盘 (人口/岗位/用地/道路)"] --> B["出行需求 (6类目的 × 8个时段)"]
    C["玩家操作 (建站/绘线/换乘/调价/买车)"] --> D["建设草案 (draft 副本校验与计价)"]
    D -->|确认建设| E["路网编译 (M.compile 拓扑图)"]
    E --> F["交通求解 (sim.js + WASM 最短路)"]
    B --> F
    F --> G["反馈结果 (客流/拥挤/票款/拥堵/分担率)"]
    G --> H["月结与演进 (财政/任务/城市TOD发展/时代事件)"]
    H --> A
    G --> I["Canvas 渲染 (底图/热力图层/列车/车流/行人)"]
```

玩家每做一次决策（比如修一条过河隧道、把 4 节站台加长到 8 节、提高票价、增加高峰列车），都不是直接修改一个写死的“收入数字”，而是改变**路网拓扑与出行时间成本** → 重新触发交通模型计算 → 改变市民坐车还是开车的概率 → 再反映到每条线路的客流、满载率、车厢拥挤度、票款收入、道路拥堵以及城市未来的发展上。

### 2. 「双轨主循环」与时间切片

为了避免“交通一算，画面就卡死”，[main.js](game/js/main.js) 和 [game.js](game/js/game.js) 把运行拆成了两条解耦的轨道：

1. **视觉渲染轨道（`requestAnimationFrame`）**：
   - 只要页面在前台，就按屏幕刷新率流畅驱动相机平移缩放、2D/2.5D 切换动画、列车加减速、汽车与行人移动。
   - **视觉速度有上限**（`CFG.time.visualMaxSpeed = 8`）：哪怕你开了 `24×` 极速推进年份，画面上的列车和汽车也最多按 `8×` 表现，避免变成看不清的鬼影。
2. **模拟时钟与求解轨道（Generator 生成器 + Web Worker）**：
   - 游戏时间按日/月推进；在**极速跳月/跳年**时，夜间停运时段（00:00–06:00）会自动 4 倍掠过。
   - 交通求解函数被写成 JavaScript **生成器（`function*`）**：每算完一小块就主动“让出控制权（`yield`）”，等后台 Worker 返回结果或下一帧空闲时再继续。这样既能在单线程上保证计算结果**逐位确定**，又不会把界面按钮点死。

---

## 三、八大核心子系统详解

### 1. 城市底盘与历史演进（`city.js` / `eras.js` / `facility.js`）

- **空间网格**：地图以 **250 m × 250 m** 为一格（`CFG.CELL_M = 250`），每 **4 × 4 格（1 km²）** 聚合成一个交通小区（`Zone`），大幅减少 OD 矩阵（任意两点间出行表）的计算规模。
- **精细子栅格**：虽然逻辑网格是 250 m，但为了画海岸线和避开建筑，[city.js](game/js/city.js) 内部还维护了两层高分辨率栅格：
  - **水域/绿地栅格**（每格 `4×4` 子像素 ≈ 62 m）
  - **建筑避让栅格**（每格 `8×8` 子像素 ≈ 31 m）
- **24 张地图数据组织**：[game/js/](game/js/) 中有 23 份真实地理文件 `geo_*.js`（由 OpenStreetMap 投影提取的水系、海岸线、道路、铁路、公园与地名）和 25 份 `data_*.js`（24 张可玩地图含青湾教程 + 时代通用表 `data_eras.js`）。每座城市自带人口曲线、历史事件、地标设施、片区开放年份和物价通胀曲线。
- **动态成长**：随着年份推进，城市会按历史曲线增减人口与岗位、执行填海工程（`terrainVer` 递增），并受地铁站点拉动产生 **TOD（以公共交通为导向的开发）** 成长（`community-development.js`）。

### 2. 地铁网络与「草案事务」机制（`metro.js` / `community.js` / `community-interchange.js`）

- **数据结构**：地铁网由四类核心对象组成——`stations`（车站）、`segments`（区间轨道）、`lines`（线路）和 `links`（换乘通道）。
- **为什么编辑要走 `draft`（草案副本）**：
  玩家建站、改线、拆除或批量修改时，并不是直接改正式路网 `g.net`，而是改它的克隆副本 `g.draft.net`。这样做带来了三个工程上的巨大好处：
  1. **零风险预览**：确认前可以随意对比变更前后的造价、拆迁费用、站台净距冲突、以及预测客流变化；
  2. **原子级撤销/重做**：每次 `g.edit(fn)` 自动把上一步的 JSON 快照压入 `undo` 栈，像「批量升级整条线站台」这种几十个改动的操作，按一次 `Ctrl+Z` 就能整批撤销；
  3. **正式运营不受干扰**：草案没确认时，正式列车和客流模拟继续按原网稳定运行。
- **拓扑编译（`M.compile`）**：把零散的车站和区段线段“翻译”成运营系统能懂的结构——主线、支线、环线方向、共线交路、换乘站群、以及沿线最窄站台决定的**最大编组上限**。
- **社区版核心扩展**：
  - 将原版绑定的「车站规模」拆分为**站厅规模**（`S` / `M` / `L` / `XL` / `XXL`，决定吞吐能力与商业开发）和**站台长度**（`4` / `6` / `8` 节，决定编组上限）；
  - 支持同一换乘站内不同线路拥有**独立楼层、独立朝向和独立站台长度**，以及手动/自动绘制跨站换乘通道。

### 3. 交通需求与客流模拟引擎（`sim.js` / `road.rs` / `traffic-cache.js`）

这是整个游戏最硬核的“大脑”，完整落地了交通规划学经典的**四阶段模型**：

```mermaid
flowchart LR
    P1["1. 出行生成<br/>(6类目的 × 工作日/周末4时段)"] --> P2["2. 出行分布<br/>(重力模型计算去哪)"]
    P2 --> P3["3. 方式选择<br/>(Logit 对比地铁 vs 开车)"]
    P3 --> P4["4. 流量分配<br/>(最短路 + BPR 拥堵迭代)"]
    P4 -. "道路变堵 → 开车变慢" .-> P3
```

1. **出行生成与分布（重力模型）**：把全天出行分为**通勤（`hw`）、上学（`sc`）、购物（`sh`）、医疗（`md`）、旅游休闲（`lz`）、枢纽接驳（`hb`）** 6 类，分别求解**工作日**和**周末**各 **4 个时段**（早高峰、平峰、晚高峰、夜间），日均数据按 `5:2` 加权。重要设施（机场、火车站、大景点）作为独立节点精确接入步行网络。
2. **步行接驳与地铁路径**：先算各小区/设施到附近车站的步行距离，再在编译后的地铁网上搜索**多条合理路径**（按时间、换乘次数、等车时间、车厢拥挤度分配权重，而非只让所有人挤唯一一条最短路）。
3. **方式选择（Logit 模型）**：比较「开车（时间成本 + 燃油里程 + 停车费）」与「坐地铁（步行 + 等车 + 乘车 + 换乘 + 票价 ÷ 当年时间价值）」的广义费用，得出每个起讫点选择坐地铁的概率。
4. **道路分配与拥堵均衡（BPR 函数）**：把没坐地铁的汽车流量沿道路最短路分配到具体路段，用交通工程标准 **BPR 拥堵公式** 计算变堵后的车速，再反馈给下一轮方式选择迭代收敛。

**三大性能优化**：
- **Rust / WASM 最短路内核**（[road.rs](game/src-sim/road.rs)）：核心 `carTree` / `carOriginRow` 用 Rust 重写并保持与 JS 版本完全一致的浮点运算顺序（无 fast-math），避免误差漂移。
- **32 块确定性并行**：将起点列表固定切成 `CAR_BLOCKS = 32` 块分发给 Web Worker，无论玩家电脑是 4 核还是 16 核，归并顺序固定，**多线程结果与单线程逐位相同**。
- **结果缓存**（[traffic-cache.js](game/js/traffic-cache.js)）：读档或路网未变动时直接复用上次求解缓存，避免反复重算。

### 4. 车队运营与动态世界（`fleet.js` / `agents.js`）

- **真实车型库**（[fleet.js](game/js/fleet.js)）：收录数十款按城市与年代解锁的代表车型（如成都 A/B 型、迈阿密巴德不锈钢车、纽约早期车型等）与通用车型，包含每节定员、造价、车厢公里能耗系数、设计寿命（超龄运营成本 ×1.25）、最长编组和最高时速。
- **调度与速度约束**：支持智能自动调度和分时段手动派车；列车实际区间运行速度受**轨道限速与车型最高时速双重约束**，不会出现“最高 55 km/h 的老车在 80 km/h 轨道上超速跑”的问题。
- **代表性动态对象**（[agents.js](game/js/agents.js)）：画面上跑动的列车、汽车与行人不是 1:1 对应几百万真实人口，而是按模拟客流与路段流量生成的“代表性展示”。并且交通工具构成会随**地区与年代**变化——例如 1900 年巴黎街头以马车和自行车为主，1990 年中国城市有大量自行车，2020 年则以私家车和公交为主。

### 5. 经济、宏观周期、公司与任务系统（`economy.js` / `macro.js` / `corp.js`）

- **货币与历史物价**：内部金额统一按「**万 + 本城货币**」存储，各地图配置自己的历史通胀曲线（`costIndex` / `opsIndex`），让 1900 年纽约（美元）、1900 年巴黎（法郎/欧元切换）、1950 年东京（日元）、1990 年广州（人民币）都有贴近史实的造价与票价量级。
- **资金与财政**：
  - 收入来自政府拨款、票款、商业开发（TOD）与任务奖励；
  - 支出包含建设/拆迁/升级费、车辆购置、每日运维费与发债利息；
  - 社区版新增**建设专项额度**（`community.js`）：每年（或每批次）先划定建设上限，需要主动申请专项拨款，用完后由经营资金自付。
- **四条任务线**：
  1. **历史参考任务**（`histTasks`）：按真实城市发展时间线出现（如“第一条地铁”“穿过东河”）；
  2. **历史事件任务**（`events[].task`）：随重大事件触发（如新机场启用、世博会、大运会）；
  3. **动态与阶段目标**（`generate` + `dynTasks` + `eras.js`）：根据线网现状自动生成减堵、覆盖、客运量提升等任务（使用广州口径基础奖额 × `rewardScale` 换算为本城货币）；
  4. **可选挑战与城市策略难题**（`offerCands` + `scenarios`）：如「加长编组」「疏解拥挤」「不扩张减亏」，由玩家自主决定接不接受；奖励直接按**本城当月基础月拨款**（`grantQuota`）的倍数发放。
- **公司合同与宏观周期**：[macro.js](game/js/macro.js) 模拟城市 GDP、通胀、利率与金融危机/疫情冲击；[corp.js](game/js/corp.js) 引入政府特许经营合同、KPI 考核与履约信誉评级。

### 6. Canvas 2D 分块渲染与多视角视图（`render.js` / `tile-worker.js` / `netmap.js`）

- **2D 俯视 ↔ 2.5D 等距无缝切换**：没有用 WebGL / Three.js，而是用一套 2×2 等距投影矩阵 `ISO = [0.7071, -0.7071, 0.3536, 0.3536]` 直接在 Canvas 2D 里把建筑、站房、桥墩、山峰和列车画出来；配合 `cam.view` 与 `cam.under` 插值，平滑过渡到 **2.5D 立体视角**和**地下透视视图**。
- **512 px 分块缓存 + 后台绘制线程**：
  - 地形、海岸线、道路、公园、未开放区遮罩等静态底图被切分成 `512×512` 像素的瓦片缓存起来（分 4 档缩放层级 `LEVELS = [8, 16, 32, 64]`）。
  - [tile-worker.js](game/js/tile-worker.js) 在独立线程里用 `OffscreenCanvas` 复用**同一份** `render.js` 的 `drawGround` 代码画底图，主线程只负责把画好的瓦片贴到屏幕上，平移缩放丝滑顺畅。
- **平滑主题切换**：浅色（「云雾淡彩」）↔ 深色（夜景）切换时，会先用旧画面快照盖住屏幕，后台画好新主题瓦片后，再通过浏览器 `startViewTransition` 或 `crossfade` 淡出揭示。
- **衍生可视化视图**：
  - **线网示意图**（[netlayout.js](game/js/netlayout.js) + [netmap.js](game/js/netmap.js)）：自动把真实坐标路网抽象成横平竖直+45°角的经典地铁拓扑图，可导出 PNG；
  - **历史回放**（[netreplay.js](game/js/netreplay.js)）：按年份动态回放线网扩张过程；
  - **跟车视角**（[follow.js](game/js/follow.js)）：镜头锁定某一列运行中的列车穿梭城市。

### 7. 无框架 UI、交互工具与氛围（`ui.js` / `pages.js` / `tools.js` / `soundscape.js`）

- **轻量 DOM 工厂 `U.h`**：用几十行辅助函数代替 React/Vue 的虚拟 DOM，写起来简洁、运行时几乎零开销；右侧信息面板采用类似手机 App 的**页面栈（`this.stack`）**管理“车站 → 线路 → 批量修改 → 冲突处理”的层级跳转。
- **地图交互工具机**（[tools.js](game/js/tools.js) / [sketch.js](game/js/sketch.js)）：统一管理「选择/多选/框选、建站、绘线、延伸拖拽、拆除、测距、换乘通道放置」等鼠标与触摸状态机。
- **「地铁芯」经营总览**（[opsapp.js](game/js/opsapp.js)）：把全网线路、车站、车队、财务、任务集中在一个可筛选/排序/多选的管理仪表盘里。
- **多语言与声音**：
  - [i18n.js](game/js/i18n.js) 结合内置词典 `locales/en.js` 与 `OpenCC`（简转繁），实现简/繁/英三语即时切换；
  - [sound.js](game/js/sound.js) + [soundscape.js](game/js/soundscape.js) 使用 Web Audio 程序化合成按键提示音与城市环境声，无需打包大量 MP3。

### 8. 存档系统与版本迁移（`save.js` / `maps.js`）

- **统一信封格式**：所有存档都包裹在 `city-metro-save` JSON 信封里，附带格式版本号、游戏版本号和 **FNV-1a 校验和**，导入损坏文件会立刻拦截。
- **跨后端存储抽象**：[save.js](game/js/save.js) 自动检测 `window.MetroDesktop` 是否存在：
  - 浏览器端 → 优先写入大容量 `IndexedDB`（不可用时退回 `localStorage`）；
  - 桌面版 / 安卓版 → 通过 `window.MetroDesktop` 走原生文件系统保存。
- **防损坏与旧存档兼容**：
  - 桌面端与安卓端都采用**原子写入**（先写临时文件 → `fsync` 落盘 → 原子 `rename` 覆盖），断电/崩溃不会把旧存档写花；
  - 遇到规则大改（`RULES_REVISION` 升级）或地图扩图（如纽约 v1→v2→v3 扩大范围，配置在 `extent` 中）时，会先**原样备份旧存档**，再自动平移坐标、保留历史账本与已结算任务。

---

## 四、一套代码跑三端：构建与跨平台封装

核心设计秘诀在于**统一契约接口 `window.MetroDesktop`**：游戏代码永远只写一份，桌面端和安卓端各自把同一个接口名注入网页环境，让游戏无感知地获得原生文件存档、备份与导出能力。

```mermaid
flowchart TB
    Src["game/ 源码 + Rust/WASM"] -->|node scripts/build.mjs| Dist["game/dist/ (纯净网页静态包)"]
    Dist --> Web["浏览器 Web<br/>(IndexedDB 存档)"]
    Dist --> Desktop["Windows 单文件 EXE<br/>Launcher.cs (C# 自解压 + 独显策略)<br/>Electron (metro://game/ 协议 + preload.cjs)<br/>save-store.cjs (原子写本地文件)"]
    Dist --> Android["Android 横屏 APK<br/>MainActivity + MetroWebView<br/>WebViewAssetLoader (虚拟 HTTPS 域名)<br/>MetroBridge.java (模拟 window.MetroDesktop)"]
```

### 1. 网页构建（[game/scripts/build.mjs](game/scripts/build.mjs)）
1. 自动把许可文件写入 `js/legal.js`（支持 `file://` 直接查看）；
2. 校验 Rust/WASM 道路内核（`checkRoadKernel`）与模拟签名（`simulationStamp`）；
3. 生成 `game-manifest.json` 文件清单；
4. 把白名单运行资源复制到 `game/dist/`，生成 `404.html` 与 `_headers`。

### 2. Windows 桌面版（[game/desktop/](game/desktop/)）
- **外层自解压启动器**（[Launcher.cs](game/desktop/Launcher.cs)）：把 Electron 运行时与 `dist/` 打包进单个 `Metro Game.exe`。启动时按 SHA-256 指纹把内容解压到 `%LOCALAPPDATA%\MetroGame\versions\<hash>\`，并顺手写入 Windows 图形偏好策略（优先使用独立显卡），同时清理旧版本缓存。
- **内层 Electron 宿主**（[main.cjs](game/desktop/main.cjs) / [preload.cjs](game/desktop/preload.cjs) / [save-store.cjs](game/desktop/save-store.cjs)）：
  - 注册私有安全协议 `metro://game/` 挂载本地资源（无需起 HTTP 服务，又能完整支持 Web Worker 与 WASM）；
  - 开启 `--force_high_performance_gpu` 与 `--enable-gpu-rasterization`；
  - 限制 IPC 调用来源必须为主窗口 `metro://game/`；
  - 存档落盘到 `%LOCALAPPDATA%\MetroGame\存档`，关闭窗口前会通知前端先落盘自动存档。

### 3. Android 横屏 APK（[android/](android/)）
- **静态资源托管**：使用 `WebViewAssetLoader` 把 `assets/game/` 映射到虚拟 HTTPS 地址 `https://appassets.androidplatform.net/assets/game/index.html`，解决本地 `file://` 无法加载 Worker / WASM / 模块的限制。
- **原生桥接**（[MetroBridge.java](android/app/src/main/java/com/oooorange/metrogame/MetroBridge.java) + `assets/android/android-bridge-*.js`）：向页面注入 `window.MetroNative`，再封装出与桌面版完全同名的 `window.MetroDesktop`，配合后台单线程 I/O 执行原子存档写入。
- **移动端与平板体验适配**：强制横屏全屏沉浸式布局、避让刘海/安全区、通过系统 **SAF（存储访问框架）** 导出/导入 `.cmsave.json` 存档与 PNG 示意图/海报、并监听 `InputManager` 自动识别平板外接键盘与鼠标。

---

## 五、关键架构取舍与设计智慧

1. **为什么不用 Unity / Unreal / Three.js？**
   城市地铁规划类游戏的瓶颈从来不是 3D 光影，而是**高密度矢量地图清晰度、大规模图算法性能、以及大量信息面板的交互效率**。用 Canvas 2D + DOM + WASM 可以让包体保持在几十 MB，文字和线路在任何缩放比例下都像印刷品一样锐利，同时省去了复杂的引擎升级成本。
2. **为什么不用 React / Vue / Vite？**
   原生 JS + `window.CM` + 简单 `U.h` 工厂函数让项目可以在零 `npm install`、零打包编译等待的情况下直接调试修改；代价是全局变量顺序敏感（必须严格按 `index.html` 的 `<script>` 顺序加载）和大型单文件需要靠良好的注释与分区维护（如 `render.js`、`pages.js`、`ui.js`）。
3. **社区版如何在原作 v2.7 底座上低侵入演进？**
   社区版尽量采用“**后加载补丁模块**”的方式（如 `community.js`、`community-ui.js`、`community-interchange.js`），通过包装或挂钩原版方法（如 `CM.useMap`、`Economy.prototype.payGrant`、`UI.prototype.stationBuild`）注入新规则，而不是大面积推倒重写原版代码，从而方便日后对比合入上游的新修复或新地图。

---

## 六、源码阅读与修改速查表

如果你想自己查问题或改功能，直接按这张表找文件最快：

| 你想了解 / 修改的内容 | 优先查看的文件 |
| :--- | :--- |
| 地图网格大小、时间速度、时段划分、全局版本号 | [game/js/config.js](game/js/config.js) |
| 某座城市的地形、地名、历史事件、任务、物价、拨款 | `game/js/data_<城市代号>.js`（如 `data_ny.js`、`data_gz.js`） |
| 人口/岗位/用地生成、填海与区域开放 | [game/js/city.js](game/js/city.js) |
| 建站/绘线/换乘、站台长度、草案计价与冲突检测 | [game/js/metro.js](game/js/metro.js)、[game/js/community.js](game/js/community.js) |
| 客流模拟、Logit 选择、道路拥堵与并行 Worker | [game/js/sim.js](game/js/sim.js)、[game/src-sim/road.rs](game/src-sim/road.rs) |
| 车型参数、配车调度、列车限速 | [game/js/fleet.js](game/js/fleet.js) |
| 财政账本、票款、拨款、动态任务与可选挑战奖励 | [game/js/economy.js](game/js/economy.js) |
| 地图渲染、2D/2.5D 视角、热力图层、主题配色 | [game/js/render.js](game/js/render.js)、[game/js/tile-worker.js](game/js/tile-worker.js) |
| 列车/汽车/行人动画与年代外观变化 | [game/js/agents.js](game/js/agents.js) |
| 右侧详情面板、批量修改、线网管理「地铁芯」 | [game/js/pages.js](game/js/pages.js)、[game/js/ui.js](game/js/ui.js)、[game/js/opsapp.js](game/js/opsapp.js) |
| 鼠标/触控工具（建站/绘线/多选/框选/拆除） | [game/js/tools.js](game/js/tools.js) |
| 存档读写、校验、导入导出与版本迁移 | [game/js/save.js](game/js/save.js)、[game/js/maps.js](game/js/maps.js) |
| 网页构建 / 桌面 EXE 打包 / 安卓 APK 打包 | [game/scripts/build.mjs](game/scripts/build.mjs)、[game/scripts/build-desktop.ps1](game/scripts/build-desktop.ps1)、[android/build-apk.ps1](android/build-apk.ps1) |
