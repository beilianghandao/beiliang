/* 时间轴与种子：一局的「四年轨迹」是不是真的可复现、可存档、不漏记。
 *
 * 结局页那张时间轴和导出的分享图都消费这条数据，一旦它和种子/存档脱钩，
 * 玩家复现同一局就会看到两条不一样的四年。这里把它钉住。
 */
const assert = require('assert');
const { GameCore, pickExamQuestions } = require('../miniprogram/engine/core');
const { EVENTS, semesterLabel } = require('../miniprogram/data/content');
const { createRng, decodeSeed } = require('../miniprogram/engine/random');
const Save = require('../miniprogram/engine/save');

const SEED = 'K7M2QX';

let passed = 0;
const failures = [];
function test(name, fn) {
  try { fn(); passed++; console.log(`✓ ${name}`); }
  catch (error) { failures.push({ name, error }); console.error(`✗ ${name}`); }
}

// 用固定操作序列推进一局：只依赖种子和这几步，方便逐字段比对
const PLAYBOOK = [
  ['library', 0, 0], ['canteen', 1, 0], ['lab', 0, 1], ['dorm', 1, 0],
  ['gym', 0, 0], ['club', 1, 1], ['classroom', 1, 0], ['lake', 0, 1]
];

function play(game, weeks) {
  for (let i = 0; i < weeks; i++) {
    if (game.examReady) {
      const questions = game.startExam();
      questions.forEach(question => game.answerExam(question.answer));
      const outcome = game.finishExam();
      if (outcome && outcome.ending) return outcome.ending;
      continue;
    }
    const [scene, quest, choice] = PLAYBOOK[i % PLAYBOOK.length];
    game.applyChoice(scene, quest, choice);
  }
  return null;
}

// ============ 时间轴的形状 ============

test('开局就有一条 start，字段完整', () => {
  const game = new GameCore('lin', SEED);
  assert.strictEqual(game.timeline.length, 1);
  const start = game.timeline[0];
  assert.strictEqual(start.type, 'start');
  assert.ok(start.title.includes('青梧大学'));
  assert.strictEqual(start.semester, 1);
  assert.strictEqual(start.week, 1);
  assert.strictEqual(start.absoluteWeek, 1);
  assert.ok(start.detail.includes(SEED), '开局那条应当带上本局种子码');
});

test('每次行动绝对周 +1，跨学期也不重置', () => {
  const game = new GameCore('lin', SEED);
  const marks = [];
  for (let i = 0; i < 12; i++) {
    if (game.examReady) {
      const questions = game.startExam();
      questions.forEach(question => game.answerExam(question.answer));
      game.finishExam();
    } else {
      game.applyChoice('library', 0, 0);
    }
    marks.push({ semester: game.semester, week: game.week, absoluteWeek: game.absoluteWeek, name: semesterLabel(game.semester) });
  }
  marks.forEach((mark, i) => {
    assert.ok(mark.absoluteWeek > i + 1, '绝对周只能往前，不能因为换学期回到 1');
  });
  assert.ok(marks[marks.length - 1].semester >= 2, '推进十几周应当已经进了下一个学期');
  // 学期名要跟着学期号走，不然时间轴分组会串
  assert.strictEqual(semesterLabel(1), '大一上学期');
  assert.strictEqual(semesterLabel(2), '大一下学期');
});

test('期末考会写一条 exam 时间轴，带答对题数与分数', () => {
  const game = new GameCore('lin', SEED);
  while (!game.examReady) game.applyChoice('library', 0, 0);
  const questions = game.startExam();
  questions.forEach(question => game.answerExam(question.answer));
  const outcome = game.finishExam();
  const examEntry = game.timeline.filter(item => item.type === 'exam').pop();
  assert.ok(examEntry, '期末考应当留下一条时间轴');
  assert.strictEqual(examEntry.detail, `答对 5 / 5 题 · ${outcome.semesterResult.score} 分`);
  assert.strictEqual(examEntry.tone, 'exam');
});

test('好感跨过档位时留一条 affinity，不掉档就不留', () => {
  const game = new GameCore('lin', SEED);
  game.affinity.npc1 = 9;                     // 生疏（<10）
  const request = game.applyChoice('library', 0, 0).request;
  assert.ok(request, '应当有人来敲门');
  const before = game.timeline.length;
  game.resolveRequest(request.id, 0);          // +8 → 17，进「熟悉」
  const added = game.timeline.slice(before);
  // 处理请求本身也会记一条 request，这里只挑好感档位那一条
  const affinityEntries = added.filter(item => item.type === 'affinity');
  assert.strictEqual(affinityEntries.length, 1);
  assert.strictEqual(affinityEntries[0].tone, 'warm');
  assert.ok(affinityEntries[0].detail.includes('熟悉'), '应当写明跨到了哪一档');

  // 同一档内继续加，不该再刷一条：20 + 8 = 28，仍在「熟悉」区间里
  const steady = new GameCore('lin', SEED);
  steady.affinity.npc1 = 20;
  const req = steady.applyChoice('library', 0, 0).request;
  const count = steady.timeline.length;
  steady.resolveRequest(req.id, 0);
  assert.strictEqual(steady.timeline.slice(count).filter(item => item.type === 'affinity').length, 0,
    '没有跨档就不该写好感时间轴');
});

test('连锁后果发作时会在时间轴上标成 chain', () => {
  const game = new GameCore('lin', SEED);
  game.applyChoice('classroom', 0, 2);
  game.applyChoice('library', 0, 0);
  const chain = game.timeline.filter(item => item.type === 'chain');
  assert.strictEqual(chain.length, 1);
  assert.strictEqual(chain[0].title, '迟到的第三次点名');
  assert.strictEqual(chain[0].tone, 'chain');
});

// ============ 可复现 ============

test('同一角色 + 同一个种子码，跑同样的操作得到同一条时间轴', () => {
  const a = new GameCore('lin', SEED);
  const b = new GameCore('lin', SEED);
  play(a, 12); play(b, 12);
  assert.deepStrictEqual(a.timeline, b.timeline);
  assert.deepStrictEqual(a.choiceLog.map(entry => entry.id + entry.choice), b.choiceLog.map(entry => entry.id + entry.choice));
  assert.deepStrictEqual(a.examScores, b.examScores);
});

test('整局跑完，两遍的结局与四年轨迹逐字段相同', () => {
  const a = new GameCore('chen', SEED);
  const b = new GameCore('chen', SEED);
  const endingA = play(a, 200);
  const endingB = play(b, 200);
  assert.ok(endingA && endingB, '两遍都应当走到毕业');
  assert.deepStrictEqual(endingA, endingB);
  assert.deepStrictEqual(endingA.timeline, a.timeline, '结局里带的应当是这一局的时间轴');
  assert.strictEqual(endingA.timeline[endingA.timeline.length - 1].type, 'ending');
});

test('存档还原后，时间轴与随机序列都还在原来的位置上', () => {
  const game = new GameCore('lin', SEED);
  play(game, 7);
  const snapshot = game.serialize();
  const restored = GameCore.restore(snapshot);
  assert.deepStrictEqual(restored.timeline, game.timeline, '时间轴要原样回来');
  // 抽题序列接得上：还原后再考试，抽到的题和原局一致
  while (!game.examReady) game.applyChoice('library', 0, 0);
  const questionsA = game.startExam().map(question => question.question);
  const restoredFresh = GameCore.restore(restored.serialize());
  while (!restoredFresh.examReady) restoredFresh.applyChoice('library', 0, 0);
  const questionsB = restoredFresh.startExam().map(question => question.question);
  assert.deepStrictEqual(questionsB, questionsA);
});

test('当前对局存档要带上四年时间轴：存读一圈后节点还在（issue #45）', () => {
  const game = new GameCore('lin', SEED);
  play(game, 7);
  assert.ok(game.timeline.length > 1, '这局应当已经记下了几个转折点');
  // 走真正的存档链路：serialize → normalizeRun → restore
  const run = Save.normalizeRun({ version: 1, savedAt: 0, state: JSON.parse(JSON.stringify(game.serialize())) });
  assert.strictEqual(run.state.timeline.length, game.timeline.length, '写档不能把时间轴丢掉');
  const restored = GameCore.restore(run.state);
  assert.deepStrictEqual(restored.timeline, game.timeline, '读档后时间轴要原样回来');
});

test('时间轴里混进非对象的脏条目时会被过滤掉', () => {
  const game = new GameCore('lin', SEED);
  const state = JSON.parse(JSON.stringify(game.serialize()));
  state.timeline = [...state.timeline, 'not-an-entry', 42];
  const restored = GameCore.restore(state);
  assert.ok(restored.timeline.every(item => item && typeof item === 'object'));
  assert.strictEqual(restored.timeline.length, state.timeline.length - 2);
});

test('种子码决定抽题：换个码，考题就换一套', () => {
  const draw = code => pickExamQuestions(createRng(decodeSeed(code))).map(question => question.question);
  assert.notDeepStrictEqual(draw(SEED), draw('M3PQ7Z'));
});

// ============ 快照语义 ============

test('结局里的时间轴是快照：往里塞东西不会污染这一局', () => {
  const game = new GameCore('chen', SEED);
  const ending = play(game, 200);
  assert.ok(ending);
  const length = game.timeline.length;
  ending.timeline.push({ type: 'fake', title: '不该出现' });
  assert.strictEqual(game.timeline.length, length, 'core.timeline 不该被改动');
});

test('时间轴只做记录，不参与结算', () => {
  const game = new GameCore('lin', SEED);
  const statsBefore = JSON.stringify(game.stats);
  game.markTimeline('note', '随手记一笔', '不该影响属性', 'plain');
  assert.strictEqual(JSON.stringify(game.stats), statsBefore);
  assert.strictEqual(game.timeline.length, 2);
  assert.strictEqual(game.timeline[1].title, '随手记一笔');
});

test('每个场景都有可写进时间轴的标题', () => {
  Object.values(EVENTS).forEach(scene => {
    assert.ok(scene.name && scene.place, scene.name);
    scene.quests.forEach(quest => assert.ok(quest.title, `${scene.name} 有任务缺标题`));
  });
});

// ============ 汇总 ============
if (failures.length) {
  console.error(`\n${failures.length} 条用例未通过：\n`);
  failures.forEach(({ name, error }) => console.error(`  ✗ ${name}\n      ${error.message}\n`));
}
console.log(`\n通过 ${passed} 条，失败 ${failures.length} 条。`);
if (failures.length) process.exit(1);
