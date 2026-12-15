/* 专项测试：成就系统（achievements）与期末考倒计时（exam timer）
 *
 * 覆盖两条能力：
 *   1. 成就系统——51 项成就（43 常规 + 8 隐藏）；判定为纯函数，
 *      解锁走 pending 队列，隐藏成就在图鉴里默认遮罩，元成就需要两轮判定。
 *   2. 期末考倒计时——单题 30 秒限时，超时按错处理（记 -1），
 *      切后台暂停 / 回前台恢复；时间由调用方注入，引擎自身确定性可复现。
 */
const assert = require('assert');
const { GameCore, EXAM_QUESTION_MS } = require('../miniprogram/engine/core');
const { ACHIEVEMENTS, HIDDEN_ACHIEVEMENTS, evaluateAchievements, achievementById, buildAchievementList } = require('../miniprogram/data/achievements');

const SEED = 'K7M2QX';

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log(`✓ ${name}`); }
  catch (error) { console.error(`✗ ${name}`); throw error; }
}

// ---- 成就声明完整性 ----

test('成就总数 51 项，其中隐藏成就 8 项，且 id 无重复', () => {
  assert.strictEqual(ACHIEVEMENTS.length, 51);
  assert.strictEqual(HIDDEN_ACHIEVEMENTS.length, 8);
  const ids = ACHIEVEMENTS.map(item => item.id);
  assert.strictEqual(new Set(ids).size, ids.length);
});

test('每项成就都有 id / 类别 / 图标 / 等级 / 名称 / 描述 / 判定函数', () => {
  ACHIEVEMENTS.forEach(item => {
    assert.ok(item.id, '缺 id');
    assert.ok(item.cat, '缺 cat');
    assert.ok(item.icon, '缺 icon');
    assert.ok(['bronze', 'silver', 'gold'].includes(item.tier), '等级非法');
    assert.ok(item.name, '缺 name');
    assert.ok(item.desc, '缺 desc');
    assert.strictEqual(typeof item.check, 'function', '缺 check');
  });
});

test('成就类别覆盖 图鉴/成长/学业/生涯/隐藏 五类', () => {
  const cats = new Set(ACHIEVEMENTS.map(item => item.cat));
  ['story', 'growth', 'exam', 'career', 'secret'].forEach(c => assert.ok(cats.has(c), `缺类别 ${c}`));
});

// ---- 成就判定纯函数 ----

const SNAPSHOT_BASE = {
  stats: { knowledge: 0, fitness: 0, mood: 0, social: 0, practice: 0 },
  statKeys: ['knowledge', 'fitness', 'mood', 'social', 'practice'],
  energy: 82, energyLowReached: false,
  completedCount: 0, totalStories: 64, reachableStories: 32, visitedScenes: 0, totalScenes: 8,
  sceneMaxCompleted: 0, sceneQuestTarget: 8, repeatedQuests: 0, maxVisited: 0,
  semestersFinished: 0, examScores: [], avgExamScore: 0, bestExamScore: 0,
  perfectExams: 0, calmExams: 0, perfectScoreExams: 0, minExamScore: 100, burnedExams: 0,
  graduated: false, endingId: null
};

test('evaluateAchievements 返回「应当解锁但尚未解锁」的成就', () => {
  const snapshot = { ...SNAPSHOT_BASE, completedCount: 1 };
  const fresh = evaluateAchievements(snapshot, []);
  const ids = fresh.map(item => item.id);
  assert.ok(ids.includes('first-story'), '初次启程应解锁');
  assert.ok(!ids.includes('story-16'), '故事收集者不应解锁');
});

test('已解锁的成就不会重复返回', () => {
  const snapshot = { ...SNAPSHOT_BASE, completedCount: 5 };
  const fresh = evaluateAchievements(snapshot, ['first-story']);
  assert.ok(!fresh.some(item => item.id === 'first-story'), '已解锁不应重复');
});

test('隐藏成就的判定函数同样生效', () => {
  const snapshot = { ...SNAPSHOT_BASE, perfectScoreExams: 1 };
  const fresh = evaluateAchievements(snapshot, []);
  assert.ok(fresh.some(item => item.id === 'secret-perfect'), '满分隐藏成就应被判定');
});

test('buildAchievementList 对未解锁的隐藏成就返回遮罩项', () => {
  const list = buildAchievementList({ ...SNAPSHOT_BASE }, []);
  const masked = list.filter(item => item.masked);
  assert.strictEqual(masked.length, HIDDEN_ACHIEVEMENTS.length, '未解锁隐藏成就应全部遮罩');
  masked.forEach(item => {
    assert.strictEqual(item.icon, '？');
    assert.strictEqual(item.name, '？？？');
    assert.strictEqual(item.progress || 0, 0, '遮罩项进度应为 0');
    assert.ok(!item.desc.includes('满分') && !item.desc.includes('毕业'), '遮罩项不得泄露条件');
  });
});

test('buildAchievementList 对已解锁的隐藏成就显形', () => {
  const list = buildAchievementList({ ...SNAPSHOT_BASE }, ['secret-perfect']);
  const item = list.find(i => i.id === 'secret-perfect');
  assert.ok(item && !item.masked, '已解锁隐藏成就应显形');
  assert.ok(item.name && item.name !== '？？？', '显形后应有真名');
});

// ---- 回归：故事成就门槛可达（issue #32） ----

test('故事成就门槛全部不超过一周目上限 32 段', () => {
  ['story-16', 'story-32', 'story-48', 'story-all'].forEach(id => {
    const item = achievementById(id);
    const [, target] = item.progress({ ...SNAPSHOT_BASE, completedCount: 0 });
    assert.ok(target <= SNAPSHOT_BASE.reachableStories, `${id} 门槛 ${target} 超过可达上限 32`);
  });
});

test('story-all 用 reachableStories 判定，集齐 32 段即可解锁', () => {
  const full = { ...SNAPSHOT_BASE, completedCount: 32 };
  assert.ok(achievementById('story-all').check(full), '集齐 32 段应解锁图鉴全收');
  const short = { ...SNAPSHOT_BASE, completedCount: 31 };
  assert.ok(!achievementById('story-all').check(short), '31 段尚未集齐，不应解锁');
});

test('完整通关一次（32 次选择全不同）后，所有故事收集成就均可解锁', () => {
  const scenes = ['library', 'classroom', 'lab', 'canteen', 'dorm', 'gym', 'club', 'lake'];
  const game = new GameCore('lin', { seedCode: SEED });
  let si = 0, qi = 0;
  for (let i = 0; i < 32; i++) {
    game.applyChoice(scenes[si % scenes.length], qi % 8, 0);
    si++;
    if (si % 8 === 0) qi++;
    if (game.examReady) {
      const qs = game.startExam(0);
      for (let k = 0; k < qs.length; k++) game.answerExam(qs[k].answer, k * 1000 + 1);
      game.finishExam();
    }
  }
  assert.strictEqual(game.completed.length, 32);
  ['first-story', 'story-16', 'story-32', 'story-48', 'story-all'].forEach(id => {
    assert.ok(game.achievements.includes(id), `${id} 应在通关后解锁`);
  });
});

// ---- 回归：六种结局都有对应成就（issue #33 / #55） ----

test('六种结局每种都有且仅有一个对应成就', () => {
  const endings = ['scholar', 'leader', 'maker', 'sunshine', 'beloved', 'ordinary'];
  const endingAchievements = ACHIEVEMENTS.filter(item => item.desc && item.desc.includes('结局毕业'));
  assert.strictEqual(endingAchievements.length, 6, '应有 6 个结局成就');
  endings.forEach(endingId => {
    const snapshot = { ...SNAPSHOT_BASE, graduated: true, endingId };
    const matched = evaluateAchievements(snapshot, []).filter(item => item.desc && item.desc.includes('结局毕业'));
    assert.strictEqual(matched.length, 1, `${endingId} 应恰有 1 个成就解锁`);
  });
});

test('leader 与 maker 结局分别解锁众人之光、造梦之手', () => {
  const leaderSnap = { ...SNAPSHOT_BASE, graduated: true, endingId: 'leader' };
  const leaderIds = evaluateAchievements(leaderSnap, []).map(item => item.id);
  assert.ok(leaderIds.includes('crowd-light'), 'leader 应解锁 crowd-light');
  const makerSnap = { ...SNAPSHOT_BASE, graduated: true, endingId: 'maker' };
  const makerIds = evaluateAchievements(makerSnap, []).map(item => item.id);
  assert.ok(makerIds.includes('dream-maker'), 'maker 应解锁 dream-maker');
});

test('beloved 结局对应成就「众望所归」存在且仅在该结局解锁', () => {
  const item = ACHIEVEMENTS.find(a => a.name === '众望所归');
  assert.ok(item, '应存在「众望所归」成就');
  assert.ok(/beloved/.test(item.id), '成就 id 应体现 beloved');
  const belovedSnap = { ...SNAPSHOT_BASE, graduated: true, endingId: 'beloved' };
  const matched = evaluateAchievements(belovedSnap, []).filter(a => a.id === item.id);
  assert.strictEqual(matched.length, 1, 'beloved 结局应解锁「众望所归」');
  const otherSnap = { ...SNAPSHOT_BASE, graduated: true, endingId: 'sunshine' };
  const unmatched = evaluateAchievements(otherSnap, []).filter(a => a.id === item.id);
  assert.strictEqual(unmatched.length, 0, '其他结局不应解锁「众望所归」');
  assert.ok(item.desc.includes('被许多人记得的人'));
});

// ---- 引擎内成就解锁流程 ----

test('完成第一段故事后解锁「初次启程」并进入 pending 队列', () => {
  const game = new GameCore('lin', { seedCode: SEED });
  game.applyChoice('library', 0, 0);
  assert.ok(game.achievements.includes('first-story'), '初次启程应已入账');
  const pending = game.consumePendingAchievement();
  assert.strictEqual(pending.id, 'first-story');
});

test('元成就「图鉴完全体」需要两轮判定才解锁', () => {
  const game = new GameCore('lin', { seedCode: SEED });
  // 直接把除元成就外的全部成就标记为已解锁，只留 secret-complete 未解锁
  game.achievements = ACHIEVEMENTS.filter(item => item.id !== 'secret-complete').map(item => item.id);
  const fresh = game.checkAchievements();
  assert.ok(fresh.some(item => item.id === 'secret-complete'), '图鉴完全体应通过两轮判定解锁');
});

test('精力跌破 20 会标记 energyLowReached（极限运转成就前置）', () => {
  const game = new GameCore('lin', { seedCode: SEED });
  game.energy = 15;
  game.applyChoice('library', 0, 0);
  assert.strictEqual(game.energyLowReached, true);
});

test('成就字段随存档序列化并在读档后还原', () => {
  const game = new GameCore('lin', { seedCode: SEED });
  game.applyChoice('library', 0, 0);
  const state = game.serialize();
  assert.ok(Array.isArray(state.achievements), '存档应含成就列表');
  const restored = GameCore.restore(state);
  assert.deepStrictEqual(restored.achievements, game.achievements);
  assert.strictEqual(restored.energyLowReached, game.energyLowReached);
});

// ---- 期末考倒计时 ----

test('倒计时常量与单题限时为 30000 毫秒', () => {
  assert.strictEqual(EXAM_QUESTION_MS, 30000);
});

test('开考后存在计时器，且初始剩余等于单题限时', () => {
  const game = new GameCore('lin', { seedCode: SEED });
  game.week = game.weeksPerSemester + 1; // 触发 examReady
  const questions = game.startExam(1000);
  assert.ok(questions && questions.length > 0, '应能开考');
  assert.ok(game.examTimer, '应有计时器');
  assert.strictEqual(game.examTimer.remaining, EXAM_QUESTION_MS);
  assert.strictEqual(game.examTimer.lastAt, 1000);
});

test('tickExam 按时间差推进倒计时', () => {
  const game = new GameCore('lin', { seedCode: SEED });
  game.week = game.weeksPerSemester + 1;
  game.startExam(1000);
  const t = game.tickExam(11000);
  assert.strictEqual(t.remaining, EXAM_QUESTION_MS - 10000);
  assert.strictEqual(t.timedOut, false);
});

test('倒计时耗尽后 timedOut 为真，且 timeoutExamQuestion 记 -1 判错', () => {
  const game = new GameCore('lin', { seedCode: SEED });
  game.week = game.weeksPerSemester + 1;
  game.startExam(0);
  const t = game.tickExam(EXAM_QUESTION_MS + 1);
  assert.strictEqual(t.timedOut, true);
  const result = game.timeoutExamQuestion(EXAM_QUESTION_MS + 1);
  assert.strictEqual(result.timedOut, true);
  assert.strictEqual(game.examAnswers[0], -1);
  assert.strictEqual(game.examTimeouts, 1);
});

test('答题时若倒计时已耗尽，answerExam 走超时判错而非记录选项', () => {
  const game = new GameCore('lin', { seedCode: SEED });
  game.week = game.weeksPerSemester + 1;
  game.startExam(0);
  const result = game.answerExam(0, EXAM_QUESTION_MS + 1);
  assert.strictEqual(result.timedOut, true);
  assert.strictEqual(game.examAnswers[0], -1);
});

test('正常答题会重置计时器', () => {
  const game = new GameCore('lin', { seedCode: SEED });
  game.week = game.weeksPerSemester + 1;
  game.startExam(0);
  game.answerExam(0, 1000);
  assert.strictEqual(game.examTimer.remaining, EXAM_QUESTION_MS);
  assert.strictEqual(game.examTimer.lastAt, 1000);
});

test('pauseExam 暂停后 tickExam 不推进剩余时间', () => {
  const game = new GameCore('lin', { seedCode: SEED });
  game.week = game.weeksPerSemester + 1;
  game.startExam(0);
  game.pauseExam(5000);
  const t = game.tickExam(5000); // 已暂停，lastAt 停在 5000
  assert.strictEqual(t.remaining, EXAM_QUESTION_MS - 5000);
  const t2 = game.tickExam(9000);
  assert.strictEqual(t2.remaining, EXAM_QUESTION_MS - 5000, '暂停期间不推进');
});

test('resumeExam 恢复计时后继续推进', () => {
  const game = new GameCore('lin', { seedCode: SEED });
  game.week = game.weeksPerSemester + 1;
  game.startExam(0);
  game.pauseExam(5000);
  game.resumeExam(9000);
  const t = game.tickExam(12000);
  assert.strictEqual(t.remaining, EXAM_QUESTION_MS - 5000 - 3000);
});

test('finishExam 统计超时题数并计入 timeouts', () => {
  const game = new GameCore('lin', { seedCode: SEED });
  game.week = game.weeksPerSemester + 1;
  const questions = game.startExam(0);
  // 5 题全部超时判错
  let now = 0;
  for (let i = 0; i < questions.length; i++) {
    now += EXAM_QUESTION_MS + 1;
    game.tickExam(now);
    game.timeoutExamQuestion(now);
  }
  const outcome = game.finishExam();
  assert.ok(outcome.semesterResult, '应返回学期结果');
  assert.strictEqual(outcome.semesterResult.timeouts, 5);
});

// ---- 引擎确定性约束 ----

test('引擎与数据层仍不出现非确定性随机来源', () => {
  const fs = require('fs');
  const path = require('path');
  ['engine', 'data'].forEach(dir => {
    const files = fs.readdirSync(path.join(__dirname, '../miniprogram', dir)).filter(file => file.endsWith('.js'));
    files.forEach(file => {
      if (dir === 'engine' && file === 'save.js') return;
      const source = fs.readFileSync(path.join(__dirname, '../miniprogram', dir, file), 'utf8');
      assert.ok(!/Math\.random|Date\.now|new Date\(/.test(source), `${dir}/${file} 出现了非确定性随机`);
    });
  });
});


// ---- 结局判定依据（#56） ----

test('endingBasis 与 pickEnding 逐项一致，并给出五个候选结局的得分', () => {
  const cases = [
    { knowledge: 80, fitness: 20, mood: 10, social: 10, practice: 10, avg: 80, expect: 'scholar' },
    { knowledge: 10, fitness: 10, mood: 40, social: 60, practice: 40, avg: 60, expect: 'leader' },
    { knowledge: 30, fitness: 10, mood: 10, social: 10, practice: 80, avg: 80, expect: 'maker' },
    { knowledge: 10, fitness: 70, mood: 60, social: 10, practice: 10, avg: 50, expect: 'sunshine' },
    { knowledge: 0, fitness: 0, mood: 0, social: 0, practice: 0, avg: 50, expect: 'ordinary' }
  ];
  cases.forEach(item => {
    const game = new GameCore('lin', SEED);
    game.stats = { knowledge: item.knowledge, fitness: item.fitness, mood: item.mood, social: item.social, practice: item.practice };
    const basis = game.endingBasis(item.avg);
    assert.strictEqual(game.pickEnding(item.avg).id, item.expect);
    assert.strictEqual(basis.chosen, item.expect, `${JSON.stringify(item)} 的判定依据应与 pickEnding 一致`);
    assert.strictEqual(basis.winner, basis.chosen === 'ordinary' ? basis.winner : item.expect);
    assert.strictEqual(basis.reached, item.expect !== 'ordinary');
    assert.strictEqual(basis.rows.length, 5);
    assert.deepStrictEqual(basis.rows.map(row => row.id), ['scholar', 'leader', 'maker', 'sunshine', 'beloved']);
    assert.strictEqual(basis.rows.filter(row => row.active).length, item.expect === 'ordinary' ? 0 : 1);
    basis.rows.forEach(row => {
      assert.ok(row.tag && row.detail && row.display !== undefined);
      assert.strictEqual(row.score, game.endingScores(item.avg)[row.id]);
    });
    assert.ok(basis.note.includes('最高分'));
    assert.strictEqual(basis.topStats.length, 2);
    assert.ok(basis.topStats[0].value >= basis.topStats[1].value, '高光属性按数值降序');
  });
});

test('beloved 结局的依据写明关系总分与人数门槛；不足 3 人时不计分', () => {
  const game = new GameCore('lin', SEED);
  game.stats = { knowledge: 10, fitness: 10, mood: 10, social: 10, practice: 10 };
  game.affinity = { npc1: 60, npc2: 60, npc3: 60 };
  const basis = game.endingBasis(40);
  assert.strictEqual(basis.winner, 'beloved');
  assert.strictEqual(basis.chosen, 'beloved');
  const row = basis.rows.find(item => item.id === 'beloved');
  assert.ok(row.detail.includes('关系总分') && row.detail.includes('3 段关系'));
  assert.ok(row.score >= 100 && row.active);

  const lonely = new GameCore('lin', SEED);
  lonely.stats = { knowledge: 0, fitness: 0, mood: 0, social: 0, practice: 0 };
  lonely.affinity = { npc1: 80 };
  const lonelyRow = lonely.endingBasis(10).rows.find(item => item.id === 'beloved');
  assert.strictEqual(lonelyRow.score, 0);
  assert.ok(lonelyRow.detail.includes('不计分'));
});

test('毕业结算会带上判定依据，双端结局页渲染该区块 (#56)', () => {
  const fs = require('fs');
  const path = require('path');
  const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  const web = read('web/app.js');
  const wxml = read('miniprogram/pages/game/game.wxml');
  const webCss = read('web/styles.css');
  const mpWxss = read('miniprogram/pages/game/game.wxss');
  assert.ok(/basis: this\.endingBasis\(avg\)/.test(read('miniprogram/engine/core.js')), 'finishExam 生成的结局要带 basis');
  assert.ok(web.includes('ending.basis') && web.includes('ending-basis-row'), 'Web 结局页应渲染判定依据');
  assert.ok(wxml.includes('ending.basis.rows') && wxml.includes('ending-basis'), '小程序结局页应渲染判定依据');
  assert.ok(webCss.includes('.ending-basis{') && mpWxss.includes('.ending-basis {'), '双端都要有判定依据样式');
});

console.log(`\nAll ${passed} achievements & exam tests passed.`);
