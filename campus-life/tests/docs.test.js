// 文案一致性用例：README、首页与游戏内指南里的「数量描述」必须和真实内容对得上。
//
// 为什么要有这条用例：内容表一直在扩（任务从每场景 2 段扩到 8 段、成就加到 51 项），
// 但文案是手写的，很容易落后一个版本——新玩家照着首页找不到第 6 段剧情，
// 就以为游戏没做完。
//
// 这里从数据层算出真实数量，再回头检查每一处文案里出现的数字。
// 数量变了而文案没改，这条用例会红，并指出该改哪个文件。

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

const { CHARACTERS, EVENTS, NPCS, ENDINGS, EXAM_BANK, REQUESTS, CHAIN_EVENTS, AFFINITY_TIERS, LEGACY_OPTIONS, HIDDEN_EVENTS } = require('../miniprogram/data/content');
const { ACHIEVEMENTS, HIDDEN_ACHIEVEMENTS } = require('../miniprogram/data/achievements');
const { GameCore, pickExamQuestions } = require('../miniprogram/engine/core');
const { createRng, decodeSeed } = require('../miniprogram/engine/random');

let passed = 0;
const failures = [];
function test(name, fn) {
  try { fn(); passed++; console.log(`✓ ${name}`); }
  catch (error) { failures.push({ name, error }); console.error(`✗ ${name}`); }
}

// ============ 从数据层算出真实数量 ============

const scenes = Object.keys(EVENTS);
const sceneCount = scenes.length;
const questsPerScene = scenes.map(id => EVENTS[id].quests.length);
const questsInScene = questsPerScene[0];
const totalQuests = questsPerScene.reduce((sum, n) => sum + n, 0);
const roundsPerQuest = EVENTS[scenes[0]].quests[0].rounds.length;
const endingCount = ENDINGS.length;
const achievementCount = ACHIEVEMENTS.length;
const hiddenAchievementCount = HIDDEN_ACHIEVEMENTS.length;
const requestCount = REQUESTS.length;
const chainLevelCount = Object.keys(CHAIN_EVENTS).length;
const legacyCount = LEGACY_OPTIONS.length;
const hiddenEventCount = Object.keys(HIDDEN_EVENTS).reduce((sum, id) => sum + HIDDEN_EVENTS[id].length, 0);
const examBankSize = EXAM_BANK.length;
const examQuestionCount = pickExamQuestions(createRng(decodeSeed('K7M2QX'))).length;
const core = new GameCore('lin', 'K7M2QX');
const semesterCount = core.maxSemesters;
const weeksPerSemester = core.weeksPerSemester;
const tierCount = AFFINITY_TIERS.length;

console.log(`真实数量：${sceneCount} 场景 × ${questsInScene} 任务 = ${totalQuests} 段剧情，${roundsPerQuest} 轮问答`);
console.log(`结局 ${endingCount} 种 / 成就 ${achievementCount} 项（隐藏 ${hiddenAchievementCount}）/ 请求 ${requestCount} 条\n`);

// ============ 首页与选角页 ============

const homeCountLine = `${semesterCount} 个学期 / ${sceneCount} 大场景 / ${totalQuests} 段原创剧情 / ${endingCount} 种毕业结局`;

test('浏览器首页的数量描述与真实内容一致', () => {
  const html = read('web/index.html');
  assert.ok(html.includes(homeCountLine), `web/index.html 里应当写「${homeCountLine}」`);
});

test('小程序选角页的数量描述与浏览器首页一致', () => {
  const wxml = read('miniprogram/pages/select/select.wxml');
  assert.ok(wxml.includes(homeCountLine), `miniprogram/pages/select/select.wxml 里应当写「${homeCountLine}」`);
});

test('两个选角页没有残留的旧数量说法', () => {
  const html = read('web/index.html');
  const wxml = read('miniprogram/pages/select/select.wxml');
  ['7 大场景', '8 周校园生活', '16 段故事', '5 种人生结局'].forEach(stale => {
    assert.ok(!html.includes(stale), `web/index.html 还留着「${stale}」`);
    assert.ok(!wxml.includes(stale), `miniprogram/pages/select/select.wxml 还留着「${stale}」`);
  });
});

// ============ 游戏内「新生校园指南」 ============

test('浏览器版指南写的是真实任务数', () => {
  const source = read('web/app.js');
  assert.ok(source.includes(`每个场景有 ${questsInScene} 个可接任务`), 'web/app.js 的指南应当写每个场景的任务数');
  assert.ok(source.includes(`${totalQuests} 个任务各有多个选项`), 'web/app.js 的指南应当写任务总数');
  assert.ok(source.includes(`${roundsPerQuest} 轮问答`), 'web/app.js 的指南应当写每段任务的轮数');
  assert.ok(!source.includes(`每个场景有 ${questsInScene - 6} 个可接任务`), 'web/app.js 的指南还留着旧任务数');
  assert.ok(!source.includes(`${totalQuests / 4} 个任务各有多个选项`), 'web/app.js 的指南还留着旧任务总数');
});

test('小程序版指南写的是真实任务数', () => {
  const wxml = read('miniprogram/pages/game/game.wxml');
  assert.ok(wxml.includes(`每个场景有 ${questsInScene} 个可接任务`), 'game.wxml 的指南应当写每个场景的任务数');
  assert.ok(wxml.includes(`${totalQuests} 个任务各有多个选项`), 'game.wxml 的指南应当写任务总数');
  assert.ok(wxml.includes(`${roundsPerQuest} 轮问答`), 'game.wxml 的指南应当写每段任务的轮数');
  assert.ok(!wxml.includes(`每个场景有 ${questsInScene - 6} 个可接任务`), 'game.wxml 的指南还留着旧任务数');
  assert.ok(!wxml.includes(`${totalQuests / 4} 个任务各有多个选项`), 'game.wxml 的指南还留着旧任务总数');
});

test('两端指南的毕业段落写明结局总数', () => {
  // 结局表里有「众望所归」这类特殊档时，指南要点名；没有就别硬提
  const beloved = ENDINGS.find(ending => ending.id === 'beloved');
  ['web/app.js', 'miniprogram/pages/game/game.wxml'].forEach(file => {
    const source = read(file);
    assert.ok(source.includes(`走向 ${endingCount} 种毕业结局之一`), `${file} 的指南应当写结局总数`);
    if (beloved) assert.ok(source.includes(beloved.tag), `${file} 的指南应当提到「${beloved.tag}」`);
  });
});

// ============ README ============

test('README 的已实现清单与真实数量一致', () => {
  const readme = read('README.md');
  assert.ok(readme.includes(`每个场景 ${questsInScene} 个可接任务，共 ${totalQuests} 段原创剧情`), 'README 应当写每个场景的任务数与任务总数');
  assert.ok(readme.includes(`每段任务 ${roundsPerQuest} 轮问答`), 'README 应当写每段任务的轮数');
  assert.ok(readme.includes(`${examQuestionCount} 道情境题（${examBankSize} 题题库`), 'README 应当写期末考的题量');
  assert.ok(readme.includes(`${achievementCount} 项成就，其中 ${hiddenAchievementCount} 项隐藏`), 'README 应当写成就数量');
  assert.ok(readme.includes(`共 ${requestCount} 条请求`), 'README 应当写请求条数');
  assert.ok(readme.includes(`分 ${tierCount} 档`), 'README 应当写好感度分档数');
  assert.ok(readme.includes(`共 ${legacyCount} 件`), 'README 应当写可继承的遗物件数');
  assert.ok(readme.includes(`${hiddenEventCount} 个场景`) || readme.includes(`${hiddenEventCount} 段`), 'README 应当写隐藏事件数量');
});

test('README 列出的毕业结局和结局表一模一样', () => {
  const readme = read('README.md');
  ENDINGS.forEach(ending => {
    assert.ok(readme.includes(ending.tag), `README 的结局清单里少了「${ending.tag}」`);
  });
  // 结局增删时，README 那一串枚举必须跟着变，不能多也不能少
  const enumeration = ENDINGS.map(ending => ending.tag).join('、');
  assert.ok(readme.includes(enumeration), `README 的结局枚举应当是「${enumeration}」`);
});

test('README 写对了角色数、NPC 数与三级连锁', () => {
  const readme = read('README.md');
  assert.ok(readme.includes(`${CHARACTERS.length} 名可选角色`), 'README 应当写可选角色数');
  assert.ok(readme.includes(`${NPCS.length} 位同学`), 'README 应当写 NPC 数');
  assert.ok(readme.includes(`${chainLevelCount} 级连锁`), 'README 应当写连锁的级数');
  // 每一级连锁的名字都要写出来，否则玩家不知道自己会滚到哪一步
  Object.values(CHAIN_EVENTS).forEach(event => {
    assert.ok(readme.includes(event.title), `README 的连锁说明里少了「${event.title}」`);
  });
});

test('README 描述的学期与周次和引擎一致', () => {
  const readme = read('README.md');
  assert.ok(readme.includes(`${semesterCount} 个学期`), 'README 应当写学期数');
  assert.ok(readme.includes(`每学期 ${weeksPerSemester} 周行动 + 1 次期末考`), 'README 应当写每学期的周次');
});

test('README 的目录约定列出了真正存在的文件', () => {
  const readme = read('README.md');
  // README 的目录树是缩进写法，这里按它实际写出来的样子逐项核对
  const listed = [
    ['data/content.js', 'miniprogram/data/content.js'],
    ['data/expansion.js', 'miniprogram/data/expansion.js'],
    ['data/achievements.js', 'miniprogram/data/achievements.js'],
    ['engine/core.js', 'miniprogram/engine/core.js'],
    ['engine/random.js', 'miniprogram/engine/random.js'],
    ['engine/choicelog.js', 'miniprogram/engine/choicelog.js'],
    ['engine/save.js', 'miniprogram/engine/save.js'],
    ['engine/renderer.js', 'miniprogram/engine/renderer.js'],
    ['engine/world.js', 'miniprogram/engine/world.js'],
    ['web/sprite-lab.html', 'web/sprite-lab.html'],
    ['web/walk-lab.html', 'web/walk-lab.html']
  ];
  listed.forEach(([shown, real]) => {
    assert.ok(readme.includes(shown), `README 的目录约定里漏了 ${shown}`);
    assert.ok(fs.existsSync(path.join(root, real)), `${real} 实际不存在，README 写错了`);
  });
});

test('README 写全了当前的主要玩法', () => {
  const readme = read('README.md');
  [
    'NPC 请求事件', '好感度', `${chainLevelCount} 级连锁`, '成就图鉴',
    '周目继承', '隐藏事件', '因果面板', '选择日志', '存档', '随机种子'
  ].forEach(feature => {
    assert.ok(readme.includes(feature), `README 的「已实现」清单里少了「${feature}」`);
  });
});

// ============ 两端提示与空态文案 ============

test('两端的地点提示文案一致', () => {
  const web = read('web/app.js');
  const mp = read('miniprogram/pages/game/game.wxml');
  ['点一下，和他聊两句', '点击进入，查看可接任务'].forEach(tip => {
    assert.ok(web.includes(tip), `web/app.js 里缺少提示「${tip}」`);
    assert.ok(mp.includes(tip), `game.wxml 里缺少提示「${tip}」`);
  });
  assert.ok(!web.includes('查看可做的任务'), 'web/app.js 还留着旧说法「查看可做的任务」');
});

test('两端的空态文案一致', () => {
  const web = read('web/app.js');
  const mp = read('miniprogram/pages/game/game.js');
  const mpWxml = read('miniprogram/pages/game/game.wxml');
  [
    '这一段还没有可选的任务。', '还没有解锁隐藏事件。', '还没有人向你开口。',
    '还没有滚出后果。', '还没有考过试。', '这一局没有继承任何东西。',
    '还没有做过任何选择。'
  ].forEach(text => {
    assert.ok(web.includes(text), `web/app.js 的空态文案少了「${text}」`);
    assert.ok(mp.includes(text), `game.js 的空态文案少了「${text}」`);
  });
  [
    '还没有做过任何选择，去校园里走走吧。',
    '还没有产生属性变化'
  ].forEach(text => {
    assert.ok(web.includes(text), `web/app.js 的空态文案少了「${text}」`);
    assert.ok(mpWxml.includes(text), `game.wxml 的空态文案少了「${text}」`);
  });
});

// ============ 使用说明 ============

test('使用说明里的运行条件与 package.json 一致', () => {
  const usage = read('使用说明.txt');
  const engines = require('../package.json').engines.node;   // 例如 ">=18"
  const minVersion = Number((engines.match(/(\d+)/) || [])[1]);
  assert.ok(usage.includes(`Node.js ${minVersion} 以上`), `使用说明应当写 Node.js ${minVersion} 以上`);
});

test('使用说明里说的测试文件数量是真的', () => {
  const usage = read('使用说明.txt');
  const testFiles = fs.readdirSync(path.join(root, 'tests')).filter(file => file.endsWith('.test.js'));
  assert.ok(usage.includes(`${testFiles.length} 个玩法回归测试文件`), `使用说明应当写 ${testFiles.length} 个测试文件`);
});

test('角色头像已压缩成小缩略图，不再把 1MB 级原图当小头像用', () => {
  ['web/assets/characters', 'miniprogram/assets/characters'].forEach(dir => {
    const files = fs.readdirSync(path.join(root, dir)).filter(file => file.endsWith('_avatar.png'));
    assert.ok(files.length >= 12, `${dir} 应当有 12 个头像`);
    files.forEach(file => {
      const bytes = fs.statSync(path.join(root, dir, file)).size;
      assert.ok(bytes <= 60 * 1024, `${dir}/${file} 仍有 ${Math.round(bytes / 1024)}KB，应压缩到 60KB 以内`);
    });
  });
  const htmlSource = read('web/app.js');
  assert.ok(htmlSource.includes('preloadStandees([core.character.id])'), '首屏应当只预加载当前角色的贴图');
  assert.ok(!htmlSource.includes('preloadStandees(CHARACTERS.map(c => c.id).concat(NPCS.map(n => n.id)))'), '开局不应一次性全量预加载所有角色与 NPC');
});

test('README 的测试文件数量与列表和 tests/ 实际一致', () => {
  const readme = read('README.md');
  const testFiles = fs.readdirSync(path.join(root, 'tests')).filter(file => file.endsWith('.test.js')).sort();
  assert.ok(readme.includes(`${testFiles.length} 个测试文件`), `README 应当写 ${testFiles.length} 个测试文件`);
  assert.ok(!/6 个测试文件/.test(readme), 'README 不该再写旧数量「6 个测试文件」');
  testFiles.forEach(file => {
    assert.ok(readme.includes(file), `README 的测试清单里少了 ${file}`);
  });
});

test('README 对扩展组合结局的状态说明与数据表一致', () => {
  const readme = read('README.md');
  const { EXTRA_ENDINGS } = require('../miniprogram/data/expansion');
  assert.ok(readme.includes(`${EXTRA_ENDINGS.length} 个扩展组合结局`), `README 应当写明扩展组合结局数量为 ${EXTRA_ENDINGS.length}`);
  assert.ok(readme.includes('ENDING_RULES'), 'README 应当提到组合结局规则表 ENDING_RULES');
  assert.ok(!readme.includes('尚未接入结局判定'), 'README 不该再写扩展组合结局「尚未接入结局判定」');
});

test('两端结局页都展示「为什么是这个结局」的判定依据（#56）', () => {
  const web = read('web/app.js');
  assert.ok(web.includes('function endingBasisHtml'), 'web 应提供判定依据渲染函数');
  assert.ok(web.includes('为什么是这个结局'), 'web 结局页应有判定依据标题');
  assert.ok(web.includes('endingBasisHtml(ending.basis'), 'web showEnding 应渲染 basis');
  assert.ok(web.includes('基础五档评分'), 'web 应列出基础五档评分');
  const wxml = read('miniprogram/pages/game/game.wxml');
  assert.ok(wxml.includes('为什么是这个结局'), '小程序结局页应有判定依据标题');
  assert.ok(wxml.includes('endingBasis.ruleLabel') && wxml.includes('endingBasis.scoreLines'), '小程序结局页应渲染规则与评分明细');
  const gameJs = read('miniprogram/pages/game/game.js');
  assert.ok(gameJs.includes('endingBasisView'), '小程序应构造判定依据视图模型');
  assert.ok(read('web/styles.css').includes('.ending-basis'), 'web 应有判定依据样式');
  assert.ok(read('miniprogram/pages/game/game.wxss').includes('.ending-basis'), '小程序应有判定依据样式');
});

test('使用说明指向的微信开发者工具目录是对的', () => {
  const usage = read('使用说明.txt');
  const config = JSON.parse(read('project.config.json'));
  // project.config.json 在项目根目录，小程序源码在它下面的 miniprogramRoot
  assert.ok(config.miniprogramRoot, 'project.config.json 应当声明 miniprogramRoot');
  assert.ok(usage.includes('project.config.json'), '使用说明应当让人导入含 project.config.json 的项目根目录');
  assert.ok(!usage.includes('选中 miniprogram 目录'), '使用说明不该让人直接导入 miniprogram 目录（那里没有 project.config.json）');
});

// ============ 素材版本串 ============

test('使用说明里的素材版本串跟 renderer.js 一致', () => {
  const usage = read('使用说明.txt');
  const renderer = read('miniprogram/engine/renderer.js');
  const version = (renderer.match(/\?v=(\d+)/) || [])[1];
  assert.ok(version, 'renderer.js 里应当能找到素材版本串');
  assert.ok(usage.includes(`?v=${version}`), `使用说明应当写 ?v=${version}`);
});

// ============ 角色贴图清单 ============

test('全部角色与 NPC 在双端都备齐 9 张贴图，预加载不再产生 404', () => {
  const ids = CHARACTERS.map(item => item.id).concat(NPCS.map(item => item.id));
  // 与 renderer.js 的 preloadStandees / pickStandee 一一对应：正、背、侧站姿 + 三向走路帧
  const suffixes = ['_standee', '_standee_back', '_standee_side', '_walk1', '_walk2', '_walk_f1', '_walk_f2', '_walk_b1', '_walk_b2'];
  ['web/assets/characters', 'miniprogram/assets/characters'].forEach(dir => {
    ids.forEach(id => {
      suffixes.forEach(suffix => {
        const file = path.join(root, dir, `${id}${suffix}.png`);
        assert.ok(fs.existsSync(file), `${dir} 缺少 ${id}${suffix}.png`);
        assert.ok(fs.statSync(file).size > 1024, `${dir}/${id}${suffix}.png 过小，可能是占位空图`);
      });
    });
  });
});

test('首页声明内联 favicon，避免干净加载时多出一条 /favicon.ico 404', () => {
  const html = read('web/index.html');
  assert.ok(/<link[^>]+rel=["'](?:icon|shortcut icon)["']/.test(html), 'web/index.html 应当声明 favicon');
});

test('390px 窄屏头部换行且不与状态卡重叠 (#57)', () => {
  const css = read('web/styles.css');
  const block = (css.match(/@media\(max-width:480px\)\{([\s\S]*?)\n\}/) || [])[1] || '';
  assert.ok(block, '应当有 <=480px 的窄屏样式');
  assert.ok(/\.game-header\{[^}]*flex-wrap:wrap/.test(block), '窄屏头部必须允许换行');
  assert.ok(/\.seed-pill\{display:none\}/.test(block), '窄屏隐藏种子码胶囊，给按钮让位');
  assert.ok(/\.header-button\{[^}]*width:34px/.test(block), '按钮在窄屏要缩小');
  const statusTop = Number((block.match(/\.status-card\{[^}]*top:(\d+)px/) || [])[1]);
  assert.ok(statusTop >= 90, '状态卡要下移到头部两排之后，避免盖住按钮');
});

test('64 段任务前 4 轮过程问答按场景定制，选项签名互不重复（#50）', () => {
  let total = 0;
  const signatures = new Set();
  const sceneSignatures = new Map();
  scenes.forEach(id => {
    const local = new Set();
    EVENTS[id].quests.forEach(quest => {
      total += 1;
      assert.strictEqual(quest.rounds.length, 5, `${quest.title} 应为 5 轮问答`);
      quest.rounds.slice(0, 4).forEach((round, roundIndex) => {
        assert.strictEqual(round.choices.length, 2, `${quest.title} 第 ${roundIndex + 1} 轮应有 2 个选项`);
        round.choices.forEach(choice => {
          assert.ok(choice.text.includes(quest.title), `${quest.title} 第 ${roundIndex + 1} 轮选项应结合任务主题`);
          assert.ok(choice.hint && choice.effects && choice.reply, `${quest.title} 第 ${roundIndex + 1} 轮选项字段完整`);
        });
      });
      const signature = quest.rounds.slice(0, 4)
        .map(round => round.choices.map(choice => choice.text).join('|')).join('//');
      local.add(signature);
      signatures.add(signature);
    });
    sceneSignatures.set(id, local);
  });
  assert.strictEqual(total, 64);
  assert.strictEqual(signatures.size, 64, '64 段任务的前 4 轮选项文本应各不相同');
  assert.strictEqual(sceneSignatures.size, 8);
});

// ============ 汇总 ============

if (failures.length) {
  console.error(`\n${failures.length} 条用例未通过：\n`);
  failures.forEach(({ name, error }) => console.error(`  ✗ ${name}\n      ${error.message}\n`));
}
console.log(`\n通过 ${passed} 条，失败 ${failures.length} 条。`);
if (failures.length) process.exit(1);
