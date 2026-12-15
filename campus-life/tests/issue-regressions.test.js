/* 专项回归测试：issue #41 / #46 / #55 / #59
 *
 * 覆盖：
 *   - #41 成就跨周目累计：meta 持久化、旧档清洗、元成就「图鉴完全体」可跨周目达成
 *   - #46 考试中打开选择日志：暂停的倒计时不流失，返回后作答应按所选项记录而非误判超时
 *   - #55 beloved 结局对应成就「众望所归」
 *   - #59 结局页打开图鉴/因果面板后关闭，双端都回到结局页而不是掉回校园画布
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { GameCore, EXAM_QUESTION_MS } = require('../miniprogram/engine/core');
const { ACHIEVEMENTS, achievementById } = require('../miniprogram/data/achievements');
const Save = require('../miniprogram/engine/save');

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

// ---- #47 过程问答不能重复刷属性，进度随存档保留 ----

test('过程问答按轮次推进：同一轮重复调用不再结算（#47）', () => {
  const game = new GameCore('chen', { seedCode: SEED });
  const before = game.stats.mood;
  const first = game.applyDialogueChoice('library', 0, 0, 0);
  assert.ok(first);
  assert.strictEqual(game.stats.mood, before + 1);
  for (let i = 0; i < 9; i++) assert.strictEqual(game.applyDialogueChoice('library', 0, 0, 0), null);
  assert.strictEqual(game.stats.mood, before + 1, '同一轮反复点击只能结算一次');
  assert.strictEqual(game.week, 1, '过程问答不推进周次');
  assert.strictEqual(game.dialogueRoundFor('library', 0), 1);
  assert.ok(game.applyDialogueChoice('library', 0, 1, 0), '下一轮应能正常继续');
});

test('过程问答进度进入存档：刷新/读档后从上次那一轮继续（#47）', () => {
  const game = new GameCore('chen', { seedCode: SEED });
  game.applyDialogueChoice('library', 0, 0, 0);
  game.applyDialogueChoice('library', 0, 1, 0);
  const snapshot = JSON.parse(JSON.stringify(game.serialize()));
  assert.strictEqual(snapshot.dialogueProgress['library:0'], 2);
  const restored = GameCore.restore(snapshot);
  assert.strictEqual(restored.dialogueRoundFor('library', 0), 2);
  assert.strictEqual(restored.applyDialogueChoice('library', 0, 0, 0), null, '读档后旧轮次不能重领');
  assert.ok(restored.applyDialogueChoice('library', 0, 2, 0), '读档后应能从第 3 轮继续');

  const store = fakeStore();
  Save.saveRun(game, store);
  const fromSave = GameCore.restore(Save.readRun(store).state);
  assert.strictEqual(fromSave.dialogueRoundFor('library', 0), 2);
  fromSave.applyDialogueChoice('library', 0, 2, 0);
  fromSave.applyDialogueChoice('library', 0, 3, 0);
  const final = fromSave.applyChoice('library', 0, 0);
  assert.ok(final);
  assert.strictEqual(fromSave.dialogueRoundFor('library', 0), 0, '整段结算后进度归零，重温从头开始');
});

// ---- #48 过程问答轮次校验：结算轮与乱序调用都被拒绝 ----

test('过程问答拒绝结算轮（roundIndex=4）与乱序/越界调用（#48）', () => {
  const game = new GameCore('chen', { seedCode: SEED });
  assert.strictEqual(game.applyDialogueChoice('library', 0, 4, 0), null, '结算轮只能走 applyChoice');
  assert.strictEqual(game.applyDialogueChoice('library', 0, -1, 0), null);
  assert.strictEqual(game.applyDialogueChoice('library', 0, 1, 0), null, '不能跳过第 0 轮');
  assert.strictEqual(game.applyDialogueChoice('library', 0, 1.5, 0), null);
  assert.strictEqual(game.examScores.length, 0);
  assert.strictEqual(game.week, 1);
  assert.ok(game.applyDialogueChoice('library', 0, 0, 0));
  assert.strictEqual(game.applyDialogueChoice('library', 0, 4, 0), null);
  assert.strictEqual(game.applyDialogueChoice('library', 0, 2, 0), null, '不能跳过第 1 轮');
  assert.strictEqual(game.dialogueRoundFor('library', 0), 1);
});

// ---- #49 过程问答沿用 applyEffects：特长与关系加成生效 ----

test('过程问答走 applyEffects：陈屿学识 +2、林知夏人缘 +1、好感≥30 ×1.3（#49）', () => {
  const chen = new GameCore('chen', { seedCode: SEED });
  chen.applyDialogueChoice('library', 0, 0, 0);
  const chenApplied = chen.applyDialogueChoice('library', 0, 1, 1); // 查阅资料：学识 +1
  assert.deepStrictEqual(chenApplied.applied, { knowledge: 3 }, '陈屿在图书馆的学识收益应 +2');

  const lin = new GameCore('lin', { seedCode: SEED });
  lin.affinity.npc1 = 30;
  lin.applyDialogueChoice('library', 0, 0, 0);
  const linApplied = lin.applyDialogueChoice('library', 0, 1, 0); // 主动追问：人缘 +1
  assert.deepStrictEqual(linApplied.applied, { social: 3 }, '林知夏人缘 +1 后叠加关系加成 ×1.3');
});

console.log(`\nAll ${passed} issue regression tests passed.`);
