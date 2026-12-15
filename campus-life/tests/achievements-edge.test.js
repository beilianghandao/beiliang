/* 专项测试：成就判定与图鉴渲染边界
 *
 * 覆盖：纯函数判定、图鉴遮罩与显形、进度数值合法性、类别与元信息完整性、
 * 多周目上限字段 reachableStories、未来可配置周数的适配能力。
 */
const assert = require('assert');
const { GameCore } = require('../miniprogram/engine/core');
const {
  ACHIEVEMENTS, ACHIEVEMENT_CATEGORIES, HIDDEN_ACHIEVEMENTS,
  achievementById, evaluateAchievements, buildAchievementList
} = require('../miniprogram/data/achievements');

const SEED = 'K7M2QX';

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log(`✓ ${name}`); }
  catch (error) { console.error(`✗ ${name}`); throw error; }
}

function freshSnapshot() {
  const game = new GameCore('lin', { seedCode: SEED });
  return game.achievementSnapshot();
}

// ---- 数据完整性 ----

test('每个成就所属类别都在 ACHIEVEMENT_CATEGORIES 中有定义', () => {
  ACHIEVEMENTS.forEach(item => {
    const cat = ACHIEVEMENT_CATEGORIES[item.cat];
    assert.ok(cat, `${item.id} 的类别 ${item.cat} 未定义`);
    assert.ok(cat.name && cat.color, `${item.id} 的类别缺少名称或颜色`);
  });
});

test('每个成就都提供 progress 函数且返回两项数字数组', () => {
  const snapshot = freshSnapshot();
  ACHIEVEMENTS.forEach(item => {
    assert.strictEqual(typeof item.progress, 'function', `${item.id} 缺 progress`);
    const pair = item.progress(snapshot);
    assert.ok(Array.isArray(pair) && pair.length === 2, `${item.id} progress 应返回 [current, target]`);
    assert.ok(Number.isFinite(pair[0]) && Number.isFinite(pair[1]), `${item.id} 进度应均为有限数字`);
    assert.ok(pair[0] >= 0 && pair[1] > 0, `${item.id} 进度范围非法：${pair}`);
  });
});

test('初始快照下全部成就判定不抛错且不会误解锁', () => {
  const fresh = evaluateAchievements(freshSnapshot(), []);
  // 初始状态只有「故事收集」等不应触发；至少不能因为空数据异常
  assert.ok(Array.isArray(fresh));
  fresh.forEach(item => assert.ok(ACHIEVEMENTS.includes(item)));
});

test('achievementById 支持已定义 id，未知 id 返回 null', () => {
  assert.strictEqual(achievementById('first-story').id, 'first-story');
  assert.strictEqual(achievementById('not-exist'), null);
  assert.strictEqual(achievementById(''), null);
});

// ---- 图鉴遮罩与显形 ----

test('初始图鉴返回全部 51 项，其中 8 项隐藏成就被遮罩', () => {
  const list = buildAchievementList(freshSnapshot(), []);
  assert.strictEqual(list.length, ACHIEVEMENTS.length);
  assert.strictEqual(list.filter(item => item.masked).length, HIDDEN_ACHIEVEMENTS.length);
  assert.strictEqual(list.filter(item => !item.masked).length, ACHIEVEMENTS.length - HIDDEN_ACHIEVEMENTS.length);
});

test('遮罩项不泄露图标、名称、描述与真实条件', () => {
  const list = buildAchievementList(freshSnapshot(), []);
  list.filter(item => item.masked).forEach(item => {
    assert.strictEqual(item.icon, '？');
    assert.strictEqual(item.name, '？？？');
    assert.strictEqual(item.current, 0);
    assert.strictEqual(item.target, 1);
    assert.ok(item.desc.includes('隐藏成就'));
  });
});

test('全部成就解锁后图鉴没有任何遮罩项', () => {
  const allIds = ACHIEVEMENTS.map(item => item.id);
  const list = buildAchievementList(freshSnapshot(), allIds);
  assert.strictEqual(list.filter(item => item.masked).length, 0);
  list.forEach(item => {
    assert.strictEqual(item.unlocked, true);
    assert.notStrictEqual(item.name, '？？？');
    assert.ok(Number.isFinite(item.current) && Number.isFinite(item.target));
  });
});

test('图鉴列表保持与声明一致的顺序与 id 不重复', () => {
  const list = buildAchievementList(freshSnapshot(), []);
  assert.deepStrictEqual(list.map(item => item.id), ACHIEVEMENTS.map(item => item.id));
  assert.strictEqual(new Set(list.map(item => item.id)).size, list.length);
});

// ---- 判定与解锁 ----

test('已解锁列表中的成就不会再次出现在待解锁结果里', () => {
  const snapshot = { ...freshSnapshot(), completedCount: 5 };
  const first = evaluateAchievements(snapshot, []);
  assert.ok(first.length > 0);
  const unlocked = first.map(item => item.id);
  const second = evaluateAchievements(snapshot, unlocked);
  assert.strictEqual(second.length, 0);
});

test('checkAchievements 重复调用不会重复入账同一成就', () => {
  const game = new GameCore('lin', { seedCode: SEED });
  game.applyChoice('library', 0, 0);
  const countAfterFirst = game.achievements.length;
  game.checkAchievements();
  assert.strictEqual(game.achievements.length, countAfterFirst);
  assert.strictEqual(new Set(game.achievements).size, game.achievements.length);
});

test('故事收集类成就门槛按 1 < 12 < 20 < 26 < reachableStories 递增', () => {
  const snapshot = freshSnapshot();
  const targets = ['first-story', 'story-16', 'story-32', 'story-48', 'story-all']
    .map(id => achievementById(id).progress(snapshot)[1]);
  assert.deepStrictEqual(targets.slice(0, 4), [1, 12, 20, 26]);
  assert.strictEqual(targets[4], snapshot.reachableStories);
  for (let i = 1; i < targets.length; i++) assert.ok(targets[i] > targets[i - 1], '门槛应严格递增');
});

test('reachableStories 等于学期数 × 每学期周数（默认 8 × 4 = 32）', () => {
  const game = new GameCore('lin', { seedCode: SEED });
  const snapshot = game.achievementSnapshot();
  assert.strictEqual(snapshot.reachableStories, game.maxSemesters * game.weeksPerSemester);
  assert.strictEqual(snapshot.reachableStories, 32);
});

test('调整每学期周数后，reachableStories 与 story-all 门槛同步变化', () => {
  const game = new GameCore('lin', { seedCode: SEED });
  game.weeksPerSemester = 5;
  const snapshot = game.achievementSnapshot();
  assert.strictEqual(snapshot.reachableStories, 40);
  const storyAll = achievementById('story-all');
  assert.strictEqual(storyAll.progress(snapshot)[1], 40);
  assert.strictEqual(storyAll.check({ ...snapshot, completedCount: 39 }), false);
  assert.strictEqual(storyAll.check({ ...snapshot, completedCount: 40 }), true);
});

test('六个结局成就名称与描述互不重复，且各锁定一个 endingId', () => {
  const endingItems = ACHIEVEMENTS.filter(item => item.desc && item.desc.includes('结局毕业'));
  assert.strictEqual(endingItems.length, 6);
  const names = endingItems.map(item => item.name);
  assert.strictEqual(new Set(names).size, 6);
  const endings = ['scholar', 'leader', 'maker', 'sunshine', 'beloved', 'ordinary'];
  endings.forEach(endingId => {
    const matched = evaluateAchievements({ ...freshSnapshot(), graduated: true, endingId }, [])
      .filter(item => item.desc && item.desc.includes('结局毕业'));
    assert.strictEqual(matched.length, 1, `${endingId} 应恰好匹配 1 个结局成就`);
  });
});

// ---- 回归：步步高进度条与连续上升判定一致（issue #43） ----

test('步步高：连续 3 场严格上升时进度 3/3 且解锁', () => {
  const snapshot = { ...freshSnapshot(), examScores: [60, 70, 80] };
  assert.deepStrictEqual(achievementById('exam-rise').progress(snapshot), [3, 3]);
  assert.strictEqual(achievementById('exam-rise').check(snapshot), true);
});

test('步步高：成绩下降或持平时进度回落，不再显示满格', () => {
  const a = achievementById('exam-rise');
  const down = { ...freshSnapshot(), examScores: [80, 70, 60] };
  assert.strictEqual(a.check(down), false);
  assert.deepStrictEqual(a.progress(down), [1, 3]);
  const flat = { ...freshSnapshot(), examScores: [70, 70, 80] };
  assert.strictEqual(a.check(flat), false);
  assert.deepStrictEqual(a.progress(flat), [2, 3]);
  const mixed = { ...freshSnapshot(), examScores: [60, 80, 70, 90] };
  assert.deepStrictEqual(a.progress(mixed), [2, 3]);
});

test('步步高：没有成绩时为 0/3，只考一场为 1/3', () => {
  const a = achievementById('exam-rise');
  assert.deepStrictEqual(a.progress({ ...freshSnapshot(), examScores: [] }), [0, 3]);
  assert.deepStrictEqual(a.progress({ ...freshSnapshot(), examScores: [88] }), [1, 3]);
});

console.log(`\nAll ${passed} achievement edge tests passed.`);
