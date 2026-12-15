/* 专项测试：当前对局存档（run save）与继续游戏
 *
 * 用户故事：经常中断游戏的玩家，希望随时保存当前进度并准确恢复，
 * 最后一周目不用一口气通关。
 *
 * 覆盖：
 *   - 保存 / 读取 / 覆盖 / 清除
 *   - 种子、周次、属性、关系、因果日志、成就、周目继承的完整恢复
 *   - 考试进行中存档（题目、已答选项、剩余时间）
 *   - 各种损坏与越界存档的边界处理
 */
const assert = require('assert');
const { CHARACTERS } = require('../miniprogram/data/content');
const { GameCore } = require('../miniprogram/engine/core');
const { ACHIEVEMENTS: ACHV_LIST } = require('../miniprogram/data/achievements');
const Save = require('../miniprogram/engine/save');

const SEED = 'K7M2QX';
const SEED2 = 'P4Q8RT';
const NOW = 1796100000000;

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

function bareRun() {
  return JSON.parse(JSON.stringify({
    version: 1,
    savedAt: NOW,
    state: {
      characterId: 'lin',
      seedCode: SEED,
      stats: { knowledge: 50, fitness: 50, mood: 50, social: 50, practice: 50 },
      energy: 60,
      semester: 1,
      week: 2,
      completed: ['library:0'],
      visited: { 'library:0': 1 },
      examScores: [],
      log: ['开学了'],
      affinity: {},
      requests: [],
      resolvedRequests: [],
      triggers: [],
      pendingChains: [],
      absoluteWeek: 2,
      choiceLog: [],
      choiceSeq: 0,
      rngState: 1,
      playthrough: 1,
      legacyId: null,
      legacyEnergyBonus: 0,
      hiddenCleared: [],
      achievements: [],
      achievementLog: [],
      energyLowReached: false,
      bestExamScore: 0,
      perfectExams: 0,
      calmExams: 0,
      perfectScoreExams: 0,
      minExamScore: null,
      burnedExams: 0,
      ending: null,
      currentExam: null,
      examAnswers: [],
      examTimeouts: 0,
      examTimer: null,
      examStartEnergy: null
    }
  }));
}

// ============ 基础读写 ============

test('没有存档时读出来是 null', () => {
  const store = fakeStore();
  assert.strictEqual(Save.readRun(store), null);
  assert.strictEqual(Save.hasRun(store), false);
});

test('保存一局后能读到角色、周目、学期、周次、成就与选择数', () => {
  const store = fakeStore();
  const game = new GameCore('lin', { seedCode: SEED, playthrough: 2, legacyId: 'legacy-notes' });
  game.applyChoice('library', 0, 0);
  const run = Save.saveRun(game, store);
  assert.ok(run);
  const back = Save.readRun(store);
  assert.ok(back);
  assert.strictEqual(back.characterId, 'lin');
  assert.strictEqual(back.characterName, '林知夏');
  assert.strictEqual(back.seedCode, SEED);
  assert.strictEqual(back.semester, 1);
  assert.strictEqual(back.week, 2);
  assert.strictEqual(back.playthrough, 2);
  assert.strictEqual(back.legacyId, 'legacy-notes');
  // 继承本身会写一条因果记录，再做一次选择就是两条
  assert.strictEqual(back.choiceLog.length, 2);
  assert.ok(back.achievements.length >= 1);
  assert.strictEqual(back.savedAtText, '刚刚保存');
});

test('继续游戏能准确恢复种子、周次、属性、因果日志与成就', () => {
  const store = fakeStore();
  const game = new GameCore('lin', { seedCode: SEED, playthrough: 2, legacyId: 'legacy-notes' });
  game.applyChoice('library', 0, 0);
  game.applyChoice('library', 1, 1);
  game.affinity.npc1 = 33;
  game.scheduleTrigger('roll-call', 2, game.choiceLog[0].id);
  Save.saveRun(game, store);

  const restored = GameCore.restore(Save.readRun(store).state);
  assert.strictEqual(restored.character.id, game.character.id);
  assert.strictEqual(restored.seedCode, game.seedCode);
  assert.strictEqual(restored.semester, game.semester);
  assert.strictEqual(restored.week, game.week);
  assert.strictEqual(restored.absoluteWeek, game.absoluteWeek);
  assert.deepStrictEqual(restored.stats, game.stats);
  assert.strictEqual(restored.energy, game.energy);
  assert.strictEqual(restored.choiceLog.length, game.choiceLog.length);
  assert.strictEqual(restored.choiceLog[1].choice, game.choiceLog[1].choice);
  assert.deepStrictEqual(restored.achievements, game.achievements);
  assert.strictEqual(restored.affinity.npc1, 33);
  assert.strictEqual(restored.triggers.length, 1);
  assert.strictEqual(restored.playthrough, 2);
  assert.strictEqual(restored.legacyId, 'legacy-notes');
  assert.ok(restored.legacy && restored.legacy.name === '写满批注的错题本');
  assert.strictEqual(restored.rng.getState(), game.rng.getState());
});

test('恢复后继续抽题与存档前完全一致（随机序列没跳步）', () => {
  const store = fakeStore();
  const game = new GameCore('lin', SEED);
  game.week = 5;
  const expected = game.startExam(0).map(item => item.question);
  Save.saveRun(game, store);

  const restored = GameCore.restore(Save.readRun(store).state);
  assert.deepStrictEqual(restored.currentExam.map(item => item.question), expected);
  assert.deepStrictEqual(restored.examAnswers, game.examAnswers);
});

test('新存档覆盖旧存档，只保留一份', () => {
  const store = fakeStore();
  const first = new GameCore('lin', SEED);
  Save.saveRun(first, store);
  const second = new GameCore('su', SEED2);
  Save.saveRun(second, store);
  assert.strictEqual(Save.readRun(store).characterId, 'su');
  assert.strictEqual(Save.readRun(store).seedCode, SEED2);
});

test('清除存档后继续游戏入口消失', () => {
  const store = fakeStore();
  Save.saveRun(new GameCore('lin', SEED), store);
  assert.strictEqual(Save.hasRun(store), true);
  Save.clearRun(store);
  assert.strictEqual(Save.hasRun(store), false);
  assert.strictEqual(Save.readRun(store), null);
});

// ============ 考试中存档 ============

test('考试中存档：题目、已答选项、剩余时间都保留', () => {
  const store = fakeStore();
  const game = new GameCore('lin', SEED);
  game.week = 5;
  game.startExam(1000);
  game.answerExam(2, 5000);
  const remaining = game.examTimer.remaining;
  Save.saveRun(game, store);

  const run = Save.readRun(store);
  const restored = GameCore.restore(run.state);
  assert.ok(restored.currentExam);
  assert.strictEqual(restored.currentExam.length, 5);
  assert.strictEqual(restored.examAnswers.length, 1);
  assert.strictEqual(restored.examAnswers[0], 2);
  assert.strictEqual(restored.examTimer.running, false);
  assert.strictEqual(restored.examTimer.remaining, remaining);
});

test('读档后的考试计时保持暂停，不会把离线时间算成超时', () => {
  const store = fakeStore();
  const game = new GameCore('lin', SEED);
  game.week = 5;
  game.startExam(1000);
  Save.saveRun(game, store);

  const restored = GameCore.restore(Save.readRun(store).state);
  const paused = restored.tickExam(Date.now() + 10 * 60 * 1000);
  assert.strictEqual(paused.timedOut, false);
  assert.strictEqual(paused.remaining, Save.readRun(store).state.examTimer.remaining);

  restored.resumeExam(1000);
  const resumed = restored.tickExam(3000);
  assert.ok(resumed.remaining < paused.remaining);
});

test('答完最后一题但还没结算时存档：退回考试周待开考，不会卡死', () => {
  const store = fakeStore();
  const game = new GameCore('lin', SEED);
  game.week = 5;
  game.startExam(0);
  for (let i = 0; i < 5; i++) game.answerExam(0, i * 100);
  Save.saveRun(game, store); // 此时 currentExam 已答满

  const run = Save.readRun(store);
  assert.strictEqual(run.state.currentExam, null);
  assert.strictEqual(run.state.examAnswers.length, 0);
  assert.strictEqual(run.state.week, 5); // 仍是考试周，可以重新开考
});

// ============ 结局与清除 ============

test('已毕业的一局不会被当成「继续游戏」', () => {
  const store = fakeStore();
  const game = new GameCore('lin', SEED);
  game.ending = { id: 'ordinary', title: '普通结局', score: 60 };
  assert.strictEqual(Save.saveRun(game, store), null);
  assert.strictEqual(Save.readRun(store), null);
});

test('结局结算后自动清掉进行中存档', () => {
  const store = fakeStore();
  const game = new GameCore('lin', SEED);
  Save.saveRun(game, store);
  game.ending = { id: 'ordinary', title: '普通结局', score: 60 };
  Save.saveRun(game, store);
  assert.strictEqual(Save.hasRun(store), false);
});

// ============ 损坏与越界边界 ============

test('存档不是对象 / 是空串 / 缺 state：一律判为不可继续', () => {
  const store = fakeStore();
  ['oops', 123, [], {}, { version: 1 }, { version: 1, state: null }].forEach(bad => {
    store.set(Save.RUN_KEY, bad);
    assert.strictEqual(Save.readRun(store), null);
  });
});

test('未来版本的存档不硬读', () => {
  const store = fakeStore();
  const raw = bareRun();
  raw.version = Save.RUN_VERSION + 1;
  store.set(Save.RUN_KEY, raw);
  assert.strictEqual(Save.readRun(store), null);
});

test('角色不存在 / 种子码非法：判为不可继续', () => {
  const store = fakeStore();
  const noCharacter = bareRun();
  noCharacter.state.characterId = 'ghost';
  store.set(Save.RUN_KEY, noCharacter);
  assert.strictEqual(Save.readRun(store), null);

  const badSeed = bareRun();
  badSeed.state.seedCode = '000000'; // 0 不在种子码字母表里
  store.set(Save.RUN_KEY, badSeed);
  assert.strictEqual(Save.readRun(store), null);
});

test('学期缺失或越界：缺失判无效，越界判无效', () => {
  const store = fakeStore();
  const missing = bareRun();
  delete missing.state.semester;
  store.set(Save.RUN_KEY, missing);
  assert.strictEqual(Save.readRun(store), null);

  const outOfRange = bareRun();
  outOfRange.state.semester = 9;
  store.set(Save.RUN_KEY, outOfRange);
  assert.strictEqual(Save.readRun(store), null);
});

test('属性 / 精力 / 周次越界会被夹回合法区间', () => {
  const store = fakeStore();
  const raw = bareRun();
  raw.state.stats.knowledge = 999;
  raw.state.stats.mood = -20;
  raw.state.energy = 500;
  raw.state.week = 99;
  raw.state.absoluteWeek = 0;
  store.set(Save.RUN_KEY, raw);

  const run = Save.readRun(store);
  assert.strictEqual(run.state.stats.knowledge, 100);
  assert.strictEqual(run.state.stats.mood, 0);
  assert.strictEqual(run.state.energy, 100);
  assert.strictEqual(run.state.week, 5);
  assert.strictEqual(run.state.absoluteWeek, 4);
});

test('属性缺失时用角色初始属性补齐，而不是把角色洗成 0', () => {
  const store = fakeStore();
  const raw = bareRun();
  raw.state.stats = { knowledge: 88 };
  store.set(Save.RUN_KEY, raw);
  const run = Save.readRun(store);
  const lin = CHARACTERS.find(item => item.id === 'lin');
  assert.strictEqual(run.state.stats.knowledge, 88);
  assert.strictEqual(run.state.stats.social, lin.stats.social);
  assert.strictEqual(run.state.stats.mood, lin.stats.mood);
});

test('成就列表会过滤不存在的 id 并去重', () => {
  const store = fakeStore();
  const raw = bareRun();
  const valid = ACHV_LIST[0].id;
  raw.state.achievements = [valid, valid, 'not-a-real-achievement'];
  raw.state.achievementLog = [{ id: valid, semester: 1, week: 1 }, { id: 'ghost', semester: 1, week: 1 }];
  store.set(Save.RUN_KEY, raw);

  const run = Save.readRun(store);
  assert.deepStrictEqual(run.state.achievements, [valid]);
  assert.strictEqual(run.state.achievementLog.length, 1);
  assert.strictEqual(run.state.achievementLog[0].id, valid);
});

test('因果日志过长时只留最后 120 条，choiceSeq 不会被截断', () => {
  const store = fakeStore();
  const raw = bareRun();
  raw.state.choiceLog = Array.from({ length: 150 }, (_, i) => ({
    id: `c${i + 1}`, type: 'quest', title: `选择 ${i}`, choice: '继续', effects: { mood: 1 }, consequences: []
  }));
  raw.state.choiceSeq = 150;
  store.set(Save.RUN_KEY, raw);

  const run = Save.readRun(store);
  assert.strictEqual(run.state.choiceLog.length, 120);
  assert.strictEqual(run.state.choiceLog[119].id, 'c150');
  assert.strictEqual(run.state.choiceSeq, 150);
});

test('恢复出来的日志是深拷贝，改它不会污染存档对象', () => {
  const store = fakeStore();
  const game = new GameCore('lin', SEED);
  game.applyChoice('library', 0, 0);
  Save.saveRun(game, store);
  const run = Save.readRun(store);
  const original = run.state.choiceLog[0].effects.knowledge;
  const restored = GameCore.restore(run.state);
  restored.choiceLog[0].effects.knowledge = 9999;
  assert.notStrictEqual(run.state.choiceLog[0].effects.knowledge, 9999);
  assert.strictEqual(run.state.choiceLog[0].effects.knowledge, original);
});

// ============ 摘要文案 ============

test('继续游戏入口的摘要包含角色、周目、学期、成就与保存时间', () => {
  const store = fakeStore();
  const game = new GameCore('lin', { seedCode: SEED, playthrough: 3 });
  game.applyChoice('library', 0, 0);
  Save.saveRun(game, store);
  const info = Save.describeRun(Save.readRun(store));
  assert.strictEqual(info.characterName, '林知夏');
  assert.strictEqual(info.playthrough, 3);
  assert.strictEqual(info.semesterName, '大一上学期');
  assert.strictEqual(info.week, 2);
  assert.strictEqual(info.weekText, '第 2 / 4 周');
  assert.ok(info.achievementCount >= 1);
  assert.ok(info.choiceCount >= 1);
  assert.ok(info.savedAtText.includes('保存'));
});

test('保存时间文案：刚刚 / 分钟前 / 未知', () => {
  assert.strictEqual(Save.formatSavedAt(NOW - 20 * 1000, NOW), '刚刚保存');
  assert.strictEqual(Save.formatSavedAt(NOW - 5 * 60 * 1000, NOW), '5 分钟前保存');
  assert.strictEqual(Save.formatSavedAt(0, NOW), '保存时间未知');
  assert.strictEqual(Save.formatSavedAt(NaN, NOW), '保存时间未知');
});

test('没有任何成就数据也能安全恢复（旧档兼容）', () => {
  const store = fakeStore();
  const raw = bareRun();
  delete raw.state.achievements;
  delete raw.state.achievementLog;
  delete raw.state.examTimer;
  store.set(Save.RUN_KEY, raw);
  const run = Save.readRun(store);
  assert.ok(run);
  const restored = GameCore.restore(run.state);
  assert.deepStrictEqual(restored.achievements, []);
  assert.strictEqual(restored.achievementLog.length, 0);
});

// ---- 待弹出的成就队列（issue #42） ----

test('待弹出的成就队列随存档保留，读档后按解锁顺序继续弹出', () => {
  const store = fakeStore();
  const game = new GameCore('lin', { seedCode: SEED });
  game.applyChoice('library', 0, 0);
  const before = game.pendingAchievements.slice();
  assert.ok(before.length >= 1, '首次选择应解锁成就并进入队列');
  Save.saveRun(game, store);
  const run = Save.readRun(store);
  const restored = GameCore.restore(run.state);
  assert.deepStrictEqual(restored.pendingAchievements, before);
  const first = restored.consumePendingAchievement();
  assert.strictEqual(first.id, before[0]);
  assert.deepStrictEqual(restored.pendingAchievements, before.slice(1));
});

test('存档只保留已解锁且不重复的待弹出成就 id', () => {
  const store = fakeStore();
  const raw = bareRun();
  raw.state.achievements = ['first-story'];
  raw.state.pendingAchievements = ['first-story', 'ghost-achv', 'first-story'];
  store.set(Save.RUN_KEY, raw);
  const run = Save.readRun(store);
  assert.deepStrictEqual(run.state.pendingAchievements, ['first-story']);
  const restored = GameCore.restore(run.state);
  assert.deepStrictEqual(restored.pendingAchievements, ['first-story']);
});

test('旧存档缺少 pendingAchievements 字段时读档为空队列', () => {
  const store = fakeStore();
  const raw = bareRun();
  delete raw.state.pendingAchievements;
  store.set(Save.RUN_KEY, raw);
  const run = Save.readRun(store);
  assert.ok(run);
  const restored = GameCore.restore(run.state);
  assert.deepStrictEqual(restored.pendingAchievements, []);
});

// ============ 连锁事件队列（issue #44） ============
// pendingChains 在引擎里是「连锁 id 的字符串数组」，存读两条链路都曾经把它当对象处理：
// 写档时按对象克隆 → 字符串全被丢掉，读档后连锁凭空消失；
// 读档时按对象展开 → 'roll-call' 变成 {"0":"r","1":"o",...}，resolveChain 永远查不到。

test('带 pendingChains 的存档读回后，连锁事件还在，也还能被处理', () => {
  const store = fakeStore();
  const game = new GameCore('lin', SEED);
  game.applyChoice('classroom', 0, 2);      // 翘课：埋下 roll-call
  game.pendingChains.push('roll-call');     // 模拟它已经到期、等着玩家处理
  Save.saveRun(game, store);

  const run = Save.readRun(store);
  assert.deepStrictEqual(run.state.pendingChains, ['roll-call'], '写档时不能把连锁 id 丢掉');
  const restored = GameCore.restore(run.state);
  assert.deepStrictEqual(restored.pendingChains, ['roll-call'], '读档时不能把连锁 id 展开成对象');
  assert.deepStrictEqual(restored.pendingChainEvents().map(event => event.id), ['roll-call']);
  assert.ok(restored.resolveChain('roll-call', 0), '读档后这条连锁还能被处理');
  assert.deepStrictEqual(restored.pendingChains, []);
});

test('存档里混进非法的连锁 id 时会被过滤掉，不会留下脏结构', () => {
  const store = fakeStore();
  const raw = bareRun();
  raw.state.pendingChains = ['roll-call', 'not-a-chain', 42, { id: 'roll-call' }];
  store.set(Save.RUN_KEY, raw);
  const run = Save.readRun(store);
  assert.deepStrictEqual(run.state.pendingChains, ['roll-call']);
  const restored = GameCore.restore(run.state);
  assert.deepStrictEqual(restored.pendingChains, ['roll-call']);
});

test('直接 restore 一份脏存档时，非法连锁 id 不会变成字符索引对象', () => {
  const game = new GameCore('lin', SEED);
  const state = JSON.parse(JSON.stringify(game.serialize()));
  state.pendingChains = ['roll-call', 'not-a-chain'];
  const restored = GameCore.restore(state);
  assert.deepStrictEqual(restored.pendingChains, ['roll-call']);
});

// ============ 四年时间轴（issue #45） ============
// serialize() 会输出 timeline、restore() 也会还原它，
// 但夹在中间的 normalizeRun 以前没写这个字段，读档后结局页那条四年轨迹就清零了。

test('当前对局存档保留四年时间轴，读档后节点数与内容都不变', () => {
  const store = fakeStore();
  const game = new GameCore('lin', SEED);
  game.applyChoice('library', 0, 0);
  const request = game.pendingRequests()[0];
  game.resolveRequest(request.id, 0);      // 答应一条请求 → 时间轴多一个转折点
  assert.ok(game.timeline.length > 1, '这局应当已经记下了几个转折点');
  Save.saveRun(game, store);

  const run = Save.readRun(store);
  assert.strictEqual(run.state.timeline.length, game.timeline.length, '写档不能把时间轴丢掉');
  const restored = GameCore.restore(run.state);
  assert.deepStrictEqual(restored.timeline, game.timeline, '读档后时间轴要原样回来');
});

test('旧存档缺少 timeline 字段时读档是一条空轴，不会崩', () => {
  const store = fakeStore();
  const raw = bareRun();
  delete raw.state.timeline;
  store.set(Save.RUN_KEY, raw);
  const run = Save.readRun(store);
  assert.ok(run);
  const restored = GameCore.restore(run.state);
  assert.deepStrictEqual(restored.timeline, []);
});

console.log(`\nAll ${passed} save & resume tests passed.`);
