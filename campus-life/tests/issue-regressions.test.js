/* 专项回归测试：issue #41 / #44 / #45 / #46 / #47 / #48 / #49 / #50 / #51 / #52 / #55 / #57 / #58 / #59 / #60
 *
 * 覆盖：
 *   - #41 成就跨周目累计：meta 持久化、旧档清洗、元成就「图鉴完全体」可跨周目达成
 *   - #44 #45 #52 存档往返：pendingChains、timeline、dialogueProgress、脏好感清洗
 *   - #46 考试中打开选择日志：暂停的倒计时不流失，返回后作答应按所选项记录而非误判超时
 *   - #47 #48 #49 过程问答：不可重复刷分、不可跳轮、最后一轮必须走 applyChoice、走 applyEffects
 *   - #50 64 段任务前四轮按场景定制且选项签名互不重复
 *   - #51 好感度钳制在 0~100
 *   - #55 beloved 结局对应成就「众望所归」
 *   - #57 390px 窄屏头部换行、按钮不溢出且不被状态卡遮挡
 *   - #58 场景 / 任务 / 请求 / 连锁面板支持关闭按钮、Esc 与点遮罩关闭
 *   - #59 结局页打开图鉴/因果面板后关闭，双端都回到结局页而不是掉回校园画布
 *   - #60 选择日志按学期分组展示
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { GameCore, EXAM_QUESTION_MS } = require('../miniprogram/engine/core');
const { ACHIEVEMENTS, achievementById } = require('../miniprogram/data/achievements');
const Save = require('../miniprogram/engine/save');
const { groupChoiceLogBySemester } = require('../miniprogram/engine/choicelog');

const SEED = 'K7M2QX';
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log(`✓ ${name}`); }
  catch (error) { console.error(`✗ ${name}`); throw error; }
}

function fakeStore() {
  const data = {};
  return {
    data,
    get: key => (key in data ? data[key] : null),
    set: (key, value) => { data[key] = value; },
    remove: key => { delete data[key]; }
  };
}

function runningExam() {
  const game = new GameCore('lin', { seedCode: SEED });
  game.week = game.weeksPerSemester + 1; // 进入考试周
  const questions = game.startExam(0);
  return { game, questions };
}

// ---- #46 考试中打开选择日志：倒计时暂停与恢复 ----

test('考试中打开日志再返回：暂停期间倒计时不流失，作答应按所选项判分', () => {
  const { game, questions } = runningExam();
  game.pauseExam(5000); // 打开日志：考场计时暂停
  const paused = game.tickExam(25000); // 停留在日志里 20 秒
  assert.strictEqual(paused.remaining, EXAM_QUESTION_MS - 5000);
  assert.strictEqual(paused.timedOut, false);

  game.resumeExam(25000); // 关闭日志回到考场：从暂停处继续
  const after = game.tickExam(27000);
  assert.strictEqual(after.remaining, EXAM_QUESTION_MS - 5000 - 2000);
  assert.strictEqual(after.timedOut, false);

  const answer = game.answerExam(2, 27000);
  assert.strictEqual(answer.timedOut, false);
  assert.deepStrictEqual(game.examAnswers, [2]);
  assert.strictEqual(game.examTimeouts, 0);
  assert.strictEqual(questions.length, 5);
});

test('离开考场界面时暂停计时，返回考场时重绘题目并恢复（#46 双端源码约束）', () => {
  const web = read('web/app.js');
  const mp = read('miniprogram/pages/game/game.js');
  assert.ok(/if \(modal === 'exam' && name !== 'exam'\) \{[\s\S]*?core\.pauseExam\(Date\.now\(\)\)/.test(web), 'Web openModal 离开考场时应暂停计时');
  assert.ok(/if \(back\.name === 'exam'\) \{ showQuestion\(\); return; \}/.test(web), 'Web closeLog 返回考场应重绘题目恢复计时');
  assert.ok(/if \(this\.data\.modal === 'exam'\) \{\s*this\.core\.pauseExam\(Date\.now\(\)\);\s*this\.stopExamTicker\(\);/.test(mp), '小程序 openLog 打开日志时应暂停计时并停表');
  assert.ok(/if \(back === 'exam'\) \{[\s\S]*?this\.showQuestion\(\);/.test(mp), '小程序 closeLog 返回考场应重绘题目恢复计时');
});

// ---- #41 元成就跨周目累计 ----

test('recordRun 把本局成就并入 meta.achievements，重复汇总不产生重复项', () => {
  const store = fakeStore();
  const first = new GameCore('lin', { seedCode: SEED });
  first.achievements = ['first-story', 'story-16', 'first-story'];
  const meta1 = Save.recordRun(first, store);
  assert.deepStrictEqual(meta1.achievements, ['first-story', 'story-16']);

  const second = new GameCore('lin', { seedCode: SEED });
  second.achievements = ['story-16', 'story-32'];
  const meta2 = Save.recordRun(second, store);
  assert.deepStrictEqual(meta2.achievements, ['first-story', 'story-16', 'story-32']);
  assert.strictEqual(Save.summary(meta2).achievementCount, 3);
  assert.deepStrictEqual(Save.readMeta(store).achievements, ['first-story', 'story-16', 'story-32']);
});

test('meta.normalize 过滤不存在/重复的成就 id，旧存档缺字段回退为空数组', () => {
  const meta = Save.normalize({ achievements: ['first-story', 'ghost-achv', 'first-story', 42, null] });
  assert.deepStrictEqual(meta.achievements, ['first-story']);
  assert.deepStrictEqual(Save.normalize({}).achievements, []);
  assert.deepStrictEqual(Save.emptyMeta().achievements, []);
});

test('新周目继承历史成就：已解锁过的不重复入账，也不再弹出飘条', () => {
  const game = new GameCore('lin', { seedCode: SEED, historyAchievements: ['first-story'] });
  assert.deepStrictEqual(game.achievements, ['first-story']);
  game.applyChoice('library', 0, 0);
  assert.strictEqual(game.achievements.filter(id => id === 'first-story').length, 1);
  assert.ok(!game.pendingAchievements.includes('first-story'), '历史成就不应重复进入飘条队列');
});

test('跨周目累计足够多成就后，元成就「图鉴完全体」可解锁（#41）', () => {
  const previous = ACHIEVEMENTS.map(item => item.id).filter(id => id !== 'secret-complete');
  const game = new GameCore('lin', { seedCode: SEED, historyAchievements: previous });
  assert.strictEqual(game.achievements.length, ACHIEVEMENTS.length - 1);
  const fresh = game.checkAchievements();
  assert.ok(fresh.some(item => item.id === 'secret-complete'), '跨周目累计后应能解锁元成就');
  assert.ok(game.achievements.includes('secret-complete'));
  assert.strictEqual(achievementById('secret-complete').check(game.achievementSnapshot()), true);
});

// ---- #55 beloved 结局成就 ----

test('beloved 结局成就「众望所归」已补齐，且成就总数与隐藏数正确', () => {
  const item = ACHIEVEMENTS.find(a => a.name === '众望所归');
  assert.ok(item, '应存在「众望所归」成就');
  assert.strictEqual(item.id, 'beloved-ending');
  assert.ok(/beloved/.test(item.id));
  assert.ok(item.desc.includes('被许多人记得的人'));
  assert.strictEqual(item.check({ endingId: 'beloved' }), true);
  assert.strictEqual(item.check({ endingId: 'scholar' }), false);
  assert.strictEqual(ACHIEVEMENTS.length, 51);
});

// ---- #59 结局页返回链路 ----

test('双端从结局页打开图鉴/因果后关闭会回到结局页（#59 源码约束）', () => {
  const web = read('web/app.js');
  const mp = read('miniprogram/pages/game/game.js');
  assert.ok(/let endingReturn = false;/.test(web), 'Web 应记录结局返回标记');
  assert.ok(/showAchievements\(\) \{[\s\S]*?if \(modal === 'ending'\) endingReturn = true;/.test(web), 'Web 从结局打开成就图鉴应标记返回');
  assert.ok(/function showCause\(\) \{[\s\S]*?if \(modal === 'ending'\) endingReturn = true;/.test(web), 'Web 从结局打开因果面板应标记返回');
  assert.ok(/if \(endingReturn && modal !== 'ending' && core && core\.ending\) \{[\s\S]*?showEnding\(core\.ending\);/.test(web), 'Web 关闭面板应回到结局页');
  assert.ok(/openAchievements\(\) \{[\s\S]*?if \(this\.data\.modal === 'ending'\) this\.endingReturn = true;/.test(mp), '小程序从结局打开图鉴应标记返回');
  assert.ok(/showCause\(\) \{[\s\S]*?if \(this\.data\.modal === 'ending'\) this\.endingReturn = true;/.test(mp), '小程序从结局打开因果应标记返回');
  assert.ok(/if \(this\.endingReturn && this\.data\.modal !== 'ending' && this\.core && this\.core\.ending\) \{[\s\S]*?this\.setData\(\{ modal: 'ending' \}\);/.test(mp), '小程序关闭面板应恢复结局页');
});

// ---- #44 #45 #52 存档往返：待发作连锁 / 时间轴 / 过程进度 / 脏好感 ----

test('存档往返保留 pendingChains、timeline、dialogueProgress（#44 #45）', () => {
  const game = new GameCore('lin', { seedCode: SEED });
  game.applyDialogueChoice('library', 0, 0, 0); // 做完第 1 轮过程问答，停在第 2 轮
  game.pendingChains.push('night-run');          // 一个还没发作的连锁
  game.markTimeline('quest', '第一次走进图书馆', '安静得只听见翻书声', 'warm');
  const timelineCount = game.timeline.length;

  const store = fakeStore();
  const saved = Save.saveRun(game, store);
  assert.ok(saved, '应能落档');
  const run = Save.readRun(store);
  assert.ok(run, '应能读回存档');
  assert.deepStrictEqual(run.state.pendingChains, ['night-run'], 'pendingChains 应保持字符串数组');
  assert.strictEqual(run.state.timeline.length, timelineCount, 'timeline 应随存档保留');
  assert.deepStrictEqual(run.state.dialogueProgress, { 'library:0': 1 }, '过程问答进度应保留');

  const back = GameCore.restore(run.state);
  assert.deepStrictEqual(back.pendingChains, ['night-run']);
  assert.strictEqual(back.timeline.length, timelineCount);
  assert.strictEqual(back.dialogueRoundOf('library', 0), 1, '读档后应从第 2 轮继续');
  assert.strictEqual(back.applyDialogueChoice('library', 0, 0, 0), null, '读档后不能回头再刷第 1 轮');
  assert.ok(back.applyDialogueChoice('library', 0, 1, 0), '读档后可以继续第 2 轮');
});

test('读档清洗脏好感：非数字丢弃、越界夹到 0~100（#52）', () => {
  const raw = new GameCore('lin', { seedCode: SEED }).serialize();
  raw.affinity = { npc1: 'abc', npc2: 999, npc3: -5, npc4: '42' };
  const back = GameCore.restore(raw);
  assert.strictEqual(back.affinityOf('npc1'), 0);
  assert.strictEqual(back.affinityOf('npc2'), 100);
  assert.strictEqual(back.affinityOf('npc3'), 0);
  assert.strictEqual(back.affinityOf('npc4'), 42);
  assert.ok(Number.isFinite(back.affinitySummary().average), '关系总览不应变成 NaN');

  const store = fakeStore();
  store.set(Save.RUN_KEY, { version: Save.RUN_VERSION, savedAt: Date.now(), state: raw });
  const run = Save.readRun(store);
  assert.ok(run, '脏好感不应让整份存档报废');
  assert.deepStrictEqual(run.state.affinity, { npc2: 100, npc3: 0, npc4: 42 });
});

test('好感度增减被钳制在 0~100（#51）', () => {
  const game = new GameCore('lin', { seedCode: SEED });
  assert.strictEqual(game.applyAffinityDelta('npc1', 500).total, 100);
  assert.strictEqual(game.affinityOf('npc1'), 100);
  assert.strictEqual(game.applyAffinityDelta('npc1', -500).total, 0);
  assert.strictEqual(game.affinityOf('npc1'), 0);
});

// ---- #47 #48 #49 过程问答 ----

test('过程问答不可重复刷分、不能跳轮、最终轮不许走过程结算（#47 #48）', () => {
  const game = new GameCore('lin', { seedCode: SEED });
  const before = { ...game.stats };
  const weekBefore = game.week;
  const first = game.applyDialogueChoice('library', 0, 0, 0);
  assert.ok(first && first.applied.mood >= 1, '第 1 轮应正常结算');
  assert.strictEqual(game.dialogueRoundOf('library', 0), 1);
  assert.strictEqual(game.applyDialogueChoice('library', 0, 0, 0), null, '同一轮不能重复结算刷属性');
  assert.strictEqual(game.applyDialogueChoice('library', 0, 2, 0), null, '不能跳过中间轮次');
  assert.strictEqual(game.applyDialogueChoice('library', 0, 4, 0), null, '最后一轮必须交给 applyChoice');
  assert.strictEqual(game.week, weekBefore, '过程问答不推进周数');
  assert.strictEqual(game.choiceLog.length, 0, '过程问答不写选择日志');
  assert.strictEqual(game.stats.mood, Math.min(100, before.mood + first.applied.mood), '属性只结算一次');
  assert.ok(game.applyChoice('library', 0, 0), '最终选择应能正常结算');
  assert.strictEqual(game.dialogueRoundOf('library', 0), 0, '整段结算后过程进度清零');
});

test('过程问答走 applyEffects：角色特长与关系加成都生效（#49）', () => {
  const game = new GameCore('lin', { seedCode: SEED });
  game.affinity.npc1 = 30; // library 对应 npc1，好感到位触发 ×1.3
  assert.ok(game.applyDialogueChoice('library', 0, 0, 0));
  const before = game.stats.social;
  const second = game.applyDialogueChoice('library', 0, 1, 1); // 第 2 轮选项 2：人缘 +1
  assert.ok(second);
  // 1 + 1（林的人缘特长）= 2 → 关系加成 ×1.3 ≈ 3
  assert.strictEqual(second.applied.social, 3);
  assert.strictEqual(game.stats.social, Math.min(100, before + 3));
});

// ---- #50 前四轮按场景定制 ----

test('64 段任务前四轮选项各不相同且贴合任务主题（#50）', () => {
  const game = new GameCore('lin', { seedCode: SEED });
  const sceneIds = ['library', 'classroom', 'lab', 'canteen', 'dorm', 'gym', 'club', 'lake'];
  const signatures = new Set();
  let total = 0;
  sceneIds.forEach(sceneId => {
    for (let i = 0; i < 8; i++) {
      const quest = game.questAt(sceneId, i);
      assert.ok(quest, `${sceneId}:${i} 应存在`);
      assert.ok(quest.rounds && quest.rounds.length === 5, `${sceneId}:${i} 应为五轮问答`);
      const texts = quest.rounds.slice(0, 4).map(round => round.choices.map(choice => choice.text).join('|'));
      texts.forEach(text => assert.ok(!text.includes('{title}'), '标题占位符应已替换'));
      assert.ok(quest.rounds[0].choices.some(choice => choice.text.includes(quest.title)), `${sceneId}:${i} 第 1 轮应贴合任务主题`);
      signatures.add(texts.join('//'));
      total++;
    }
  });
  assert.strictEqual(total, 64);
  assert.strictEqual(signatures.size, 64, '64 段任务的前四轮选项签名应互不重复');
});

// ---- #57 390px 窄屏头部布局 ----

test('窄屏头部换行、按钮收进视口且不被状态卡遮挡（#57 源码约束）', () => {
  const css = read('web/styles.css');
  assert.ok(/\.game-header\{[^}]*flex-wrap:wrap/.test(css), '窄屏下 .game-header 应允许换行');
  assert.ok(/\.header-right\{[^}]*flex:1 1 100%/.test(css), '窄屏下 .header-right 应独占一行');
  assert.ok(/\.header-button\{[^}]*flex:0 0 auto/.test(css), '窄屏下头部按钮不应被压缩');
  assert.ok(/#seed-pill\{display:none\}/.test(css), '窄屏下隐藏种子药丸，给按钮让位');
  assert.ok(/\.status-card\{top:1\d\dpx\}/.test(css), '窄屏下状态卡应下移到头部下方');
  assert.ok(/\.game-header\{[^}]*z-index:5/.test(css), '头部应压在状态卡之上');
});

// ---- #58 故事面板关闭入口 ----

test('故事面板有关闭按钮，Esc 与点遮罩都能关闭（#58 源码约束）', () => {
  const web = read('web/app.js');
  const css = read('web/styles.css');
  const closeButtons = [...web.matchAll(/class="panel-close story-close"/g)];
  assert.strictEqual(closeButtons.length, 4, '场景 / 任务 / 请求 / 连锁四类面板都要有 ×');
  assert.ok(/const DISMISSIBLE_MODALS = \[[^\]]*'scene'[^\]]*'quest'[^\]]*'request'[^\]]*'chain'/.test(web), '四类故事面板必须可关闭');
  assert.ok(/function dismissModal\(\)/.test(web), '应提供统一的关闭入口');
  assert.ok(/modalMask\.addEventListener\('click'/.test(web), '点遮罩应能关闭');
  assert.ok(/event\.key === 'Escape'/.test(web), 'Esc 应能关闭');
  assert.ok(!/DISMISSIBLE_MODALS = \[[^\]]*'exam'/.test(web), '考试界面不应被 Esc / 遮罩误关');
  assert.ok(/\.story-close\{/.test(css), '关闭按钮需要有可见样式');
});

// ---- #60 选择日志按学期分组 ----

test('选择日志按学期分组，组内最新在前（#60）', () => {
  const game = new GameCore('lin', { seedCode: SEED });
  game.applyChoice('library', 0, 0);
  game.semester = 2; game.week = 1;
  game.applyChoice('gym', 0, 0);
  assert.strictEqual(game.choiceLog.length, 2);

  const groups = groupChoiceLogBySemester(game.choiceLog);
  assert.strictEqual(groups.length, 2, '两个学期应分成两组');
  assert.strictEqual(groups[0].semester, 2, '新学期的一组排在最前');
  assert.strictEqual(groups[1].semester, 1);
  groups.forEach(group => {
    assert.ok(group.semesterName, '分组应带学期名');
    assert.ok(group.entries.length >= 1);
    assert.ok(group.entries.every(entry => entry.semester === group.semester));
    assert.ok(group.entries.every(entry => Array.isArray(entry.effects)));
  });
  assert.ok(groups[0].entries[0].questTitle, '分组内仍应保留任务标题');
});

console.log(`\nAll ${passed} issue regression tests passed.`);
