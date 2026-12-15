# 青梧大学 · 大学生存图鉴

一款以校园大世界探索为核心的剧情成长游戏。当前版本包含原生微信小程序与零依赖浏览器预览，两端共用角色、剧情、成长、考试和地图引擎。

## 已实现

- 4 名可选角色，独立初始属性、四种发型设定、人物配色与角色特长（发丝/衣领/高光等细节绘制）
- 人物四向建模：正/背/左/右分别有独立画法（背面是后脑与背包，侧面是单眼、鼻梁与下颌线）
- 2400 × 1600 校园地图，人物行走、点击寻路、建筑碰撞与镜头跟随
- 图书馆、明德教学楼、创新实验楼、拾光食堂、学生公寓、风雨体育馆、社团活动中心、青梧湖共 8 大场景、7 栋建筑
- 每个场景配有专属插画风背景：书架、黑板、烧瓶气泡、食堂蒸汽、寝室串灯、体育馆跳球、舞台聚光灯、湖畔萤火虫（星空与月亮是所有场景共用的底色）
- 每个场景 8 个可接任务，共 64 段原创剧情；每段任务 5 轮问答（4 轮过程 + 1 轮结算），重复体验收益递减
- 学识、体魄、心态、人缘、实践、精力 6 项状态
- 8 个学期覆盖完整大学四年：每学期 4 周行动 + 1 次期末考，假期恢复精力
- 期末考 5 道情境题（10 题题库，由本局种子码抽取）+ 日常成长计分，学期结算面板
- 随机种子：每局生成 6 位种子码，同一角色 + 同一种子码可复现完全相同的一段四年
- 选择日志：随时翻看做过的选择、所在学期周次与属性变化，关掉后回到打开日志前的地方
- 大四下学期结束后按四年积累进入毕业结局：基础 6 种（学术深造、学生领袖、创新实践、温暖人生、众望所归、未来可期），以及 `data/expansion.js` 的 31 个扩展组合结局（按 `ENDING_RULES` 判定单/双/三/四高光与五项全能，另有均衡发展、稳健成长、人生修复、逆风翻盘）；结局页会列出判定依据
- **NPC 请求事件**：8 位同学会带着请求主动上门（共 10 条请求），可以答应或拒绝；两个分支都会结算属性效果，答应加好感、拒绝减好感
- **好感度**：每位 NPC 一份好感度，分 4 档（生疏 / 熟悉 / 亲近 / 挚友）；好感决定哪些请求能上门，好感 ≥30 时与该 NPC 有关的行动收益 ×1.3
- **3 级连锁**：一次翘课会连锁引发「迟到的第三次点名 → 辅导员办公室的谈话 → 家里来的电话」，延迟队列按全局周次到期才发作，跨学期也不会被吃掉
- **成就图鉴**：共 51 项成就，其中 8 项隐藏；达成苛刻条件后才会显形，右上角「徽」随时翻看；成就跨周目累计（毕业时并入跨周目存档），元成就「图鉴完全体」可跨周目收集达成
- **周目继承**：毕业时把本局成绩并入跨周目存档（最高属性 / 结局 / 隐藏事件 / 累计成就），下一周目开局可以继承一项遗物（共 5 件：属性、道具、每周精力或全员好感），继承哪一件由玩家在角色页选择
- **隐藏事件**：5 个场景各藏一段只有继承对应遗物才会显形的事件，并带自己的解锁条件（继承遗物 + 完成该场景前置任务），完成后计入隐藏事件进度
- **因果面板**：`choiceLog` 记录每一次选择、当场的影响，以及它几周后引发的连锁后果；右上角「因」随时按学期翻看，还没发作的后果会提前列出来
- **随时存档与继续游戏**：当前对局随时落档（刷页、切后台、关掉小程序都不丢），首页显示角色 / 周目 / 学期 / 周次 / 成就与保存时间，可「继续游戏」或「放弃并重开」；种子、属性、选择日志、成就、关系与考试进度都会原样恢复
- **CI 关卡**：`npm test` / `npm run check` / `npm run build` 三道检查，由 GitHub Actions 自动运行（配置在仓库根目录的 `.github/workflows/ci.yml`）

## 快速体验

### 浏览器

直接打开 `web/index.html`，或在项目目录运行：

```bash
npm start
```

访问 `http://127.0.0.1:8080`。电脑使用 WASD / 方向键移动、E 互动，也可点击地图寻路；手机使用虚拟摇杆。

### 微信开发者工具

1. 打开微信开发者工具，选择「导入项目」。
2. 目录选择本项目根目录（包含 `project.config.json`）。
3. 测试阶段可使用测试号；正式发布时在 `project.config.json` 替换为团队小程序 AppID。
4. 编译后从角色页进入校园。

## 目录约定

游戏本体在仓库根目录的 `campus-life/` 里，CI 配置在仓库根的 `.github/workflows/`：

```text
campus-life/
  miniprogram/
    data/content.js          # 角色、建筑、NPC、场景美术、64 段任务剧情、题库、请求与结局内容
                             # 以及 LEGACY_OPTIONS（周目继承项）与 HIDDEN_EVENTS（隐藏事件）
    data/expansion.js        # 剧情扩展：每个场景补到 8 个任务、每段任务 5 轮问答的生成规则，
                             # 以及 ENDING_RULES 与 EXTRA_ENDINGS：31 个扩展组合结局（已接入 pickEnding 判定）
    data/achievements.js     # 51 项成就的达成条件与图鉴分组（含 8 项隐藏成就）
    engine/core.js           # 属性、学期周数、好感与请求调度、连锁触发、按种子抽题、期末考试和毕业结局逻辑
    engine/random.js         # 种子码编解码与可复现随机数（熵由界面传入，引擎自己不掷骰子）
    engine/choicelog.js      # 选择日志视图模型（两端共用）
    engine/save.js           # 跨周目存档 + 当前对局存档：周目数、最高属性、结局、隐藏事件、
                             # 当前对局的种子 / 周次 / 属性 / 因果日志 / 成就 / 考试进度
                             # 同时负责周目继承、隐藏事件解锁与 choiceLog 因果记录
    engine/renderer.js       # Canvas 校园、人物与场景插画背景绘制
    engine/world.js          # 移动、碰撞、镜头交互所需的世界状态
    pages/select/            # 角色选择页 + 种子码 + 周目继承选择
    pages/game/              # 小程序游戏页与交互（含因果面板）
  web/                       # 浏览器预览；bundle.js 为自动生成文件
  web/sprite-lab.html        # 人物建模对照页（4 角色 × 4 朝向 × 走动/静止）
  web/walk-lab.html          # 步态对照页（一个周期 6 帧）
  scripts/                   # 构建、静态服务器与检查脚本
  tests/                     # 12 个测试文件：core.test.js 核心玩法、seed.test.js 种子、legacy-causelog.test.js 继承因果、achievements-exam.test.js 成就考试、save-resume.test.js 存档续玩、docs.test.js 文案一致性、request-chain.test.js 请求连锁、seed-timeline.test.js 种子时间轴、exam-timer.test.js 考试倒计时、achievements-edge.test.js 成就边界、issue-regressions.test.js 问题回归、life-choice-loop.test.js 人生选择回路
  tools/                     # 抠图与调色脚本（只在改素材时用）
  generated-assets/          # AI 生成的原始立绘与走路帧（素材源，游戏运行不读取）

.github/workflows/ci.yml     # 团队自动检查（在仓库根，GitHub 只认这个位置）
```

## 周目继承与因果面板

**存档继承字段**（`engine/save.js`，浏览器用 `localStorage`，小程序用 `wx storage`）：

```js
{
  playthroughs,   // 已经走完的周目数
  bestStats,      // 四年里各项属性的最好成绩 —— 决定下一周目能继承什么
  endings,        // 见过的结局
  hiddenEvents,   // 解锁过的隐藏事件
  lastEnding,     // 上一局的结局与均分
  lastChoiceLog   // 上一局最后几个选择，用于因果面板的「上一周目回声」
}
```

`GameCore` 的存档（`serialize()`）同样带着 `playthrough / legacyId / legacyEnergyBonus / hiddenCleared / choiceLog`，
所以继承关系和因果记录是跟着存档走的。

**继承选择 UI**：只有 `playthroughs > 0` 时角色页才会出现「周目继承」区块。每件遗物都带解锁条件
（例如「上一周目学识达到 60」「完成过一次毕业」），没达到的卡片置灰并显示差值；一局只能选一样，也可以选「什么都不带」。

**隐藏事件解锁条件**：`HIDDEN_EVENTS[scene][i].requires` 指向一件遗物，`after` 指向该场景里必须先完成的任务。
未满足时任务列表里是一条虚线锁定项，写明解锁条件；满足后才变成可进入的「隐藏事件」。

**choiceLog 写入点**：任务选择（`applyChoice`）、NPC 请求（`resolveRequest`）、连锁后果（`resolveChain`）、
期末考试（`finishExam`）、继承（`applyLegacy`）都会写一条记录。埋下后果时 `consequences` 里记下
`{ eventId, title, fireAt, fired }`，等它真的发作，`collectTriggers()` 会回头把 `fired` 标成 `true`。

**因果面板 UI**：右上角「因」打开，先看属性影响总量与「还没发作的后果」，再按学期倒出时间线，
每条记录显示类型、选择内容、当场影响、好感变化，以及「↳ 3 周后引发『迟到的第三次点名』· 已发作」这类因果链接；
顶部标签可按任务 / 关系 / 后果 / 隐藏 / 学业 / 继承筛选。

## 当前对局存档与继续游戏

`engine/save.js` 另有一份独立的「当前对局」存档（`qingwu-run-v1`），和跨周目存档分开：

```js
{
  version, savedAt,
  characterId, characterName, seedCode,
  semester, semesterName, week, playthrough, legacyId,
  stats, energy, achievements, choiceLog, completed, hiddenCleared,
  state   // GameCore.serialize() 的完整快照
}
```

- **什么时候存**：开局、每次选择 / 请求 / 连锁结算、考试开始与每答一题、切后台、关闭页面前都会落档（700ms 节流）；
  游戏页状态卡底部还有一个「保存进度」按钮，可手动存。
- **怎么恢复**：首页会显示「继续上次的大学」，带角色、周目、学期、周次、继承遗物、成就数与保存时间。
  点「继续游戏」后用 `GameCore.restore(run.state)` 还原种子、属性、周次、关系、延迟后果、因果日志、成就与考试进度；
  点「放弃并重开」会清掉这一局，周目继承记录不受影响。
- **考试中断**：存档会保留当前题目、已答选项与剩余时间，读档后计时保持暂停，重新展示这一题时才继续走表。
- **边界处理**：损坏 / 非对象 / 缺角色 / 非法种子 / 学期越界 / 未来版本的存档一律判为不可继续；
  属性、精力、周次越界会夹回合法区间；不存在的成就 id 会被过滤；因果日志最多保留 120 条；
  已毕业的一局会清空当前存档，不会让「继续」回到结局。

对应测试见 `tests/save-resume.test.js`（23 项，覆盖保存、覆盖、清除、考试恢复与各种损坏边界）。

## 组员协作

建议按模块分工，减少冲突：

- 剧情同学只改 `miniprogram/data/content.js`。
- 地图与美术同学主要改 `engine/renderer.js`，人物绘制说明见 `角色建模说明.md`，改完打开 `web/sprite-lab.html` 对照。
- 玩法同学改 `engine/core.js` 与 `tests/core.test.js`。
- 小程序交互同学改 `pages/`，浏览器交互同学改 `web/app.js` 与 `web/styles.css`。

每次修改共享引擎或内容后，提交前运行：

```bash
npm test
npm run check
npm run build
```

`web/bundle.js` 由构建脚本生成，不要直接编辑。小程序本身不需要 npm 依赖。

## 首次上传到 GitHub

由仓库负责人在 GitHub 新建空仓库（不要自动生成 README），然后在本目录执行：

```bash
git init
git add .
git commit -m "feat: 青梧大学校园大世界首个可玩版本"
git branch -M main
git remote add origin <团队仓库地址>
git push -u origin main
```

组员随后克隆仓库，基于 `main` 新建功能分支并提交 Pull Request。不要多人直接同时推送到 `main`。

## 后续可扩展

- 将剧情拆分为按场景划分的 JSON，并增加条件剧情
- 增加课表、背包、货币、存档读档与更多学期
- 使用原创图集替代部分 Canvas 元件，加入天气和昼夜效果
- 增加无障碍文字模式与更完整的音效设置

本项目所有地图和人物均由代码绘制，不依赖外部图片或网络服务。
