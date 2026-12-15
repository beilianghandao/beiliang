/* 请求事件与连锁后果：调度、上门的边界、以及「埋下的后果真的会回来」这条闭环。
 *
 * 与 core.test.js 的分工：那边验的是「有人来敲门」这一层，
 * 这里往下钻一层——冷却、在办上限、熟人优先、放鸽子、因果记录里那一笔能不能挂回去。
 */
const assert = require('assert');
const { NPCS, REQUESTS, CHAIN_EVENTS, STAT_META, EVENTS } = require('../miniprogram/data/content');
const { GameCore } = require('../miniprogram/engine/core');

const SEED = 'K7M2QX';
const clockOf = characterId => new GameCore(characterId, SEED);

let passed = 0;
const failures = [];
function test(name, fn) {
  try { fn(); passed++; console.log(`✓ ${name}`); }
  catch (error) { failures.push({ name, error }); console.error(`✗ ${name}`); }
}

// ============ 数据层：请求表自身是否自洽 ============

test('每条请求都挂在真实 NPC 上，并且两个分支一加一减', () => {
  const npcIds = NPCS.map(npc => npc.id);
  REQUESTS.forEach(request => {
    assert.ok(npcIds.includes(request.npc), `${request.id} 的 npc ${request.npc} 不存在`);
    assert.ok(request.title && request.text, request.id);
    assert.strictEqual(request.choices.length, 2, `${request.id} 应当只有答应/拒绝两个分支`);
    const deltas = request.choices.map(choice => choice.affinity);
    assert.ok(deltas.some(delta => delta > 0), `${request.id} 缺一个加好感的选项`);
    assert.ok(deltas.some(delta => delta < 0), `${request.id} 缺一个掉好感的选项`);
    request.choices.forEach(choice => {
      assert.ok(choice.reply, `${request.id} 的分支要有回复`);
      Object.keys(choice.effects || {}).forEach(key => {
        const known = key === 'energy' || Object.keys(STAT_META).includes(key);
        assert.ok(known, `${request.id} 用了未知属性 ${key}`);
      });
    });
  });
});

test('请求的解锁条件都落在合法区间里', () => {
  REQUESTS.forEach(request => {
    const requires = request.requires || {};
    assert.ok((requires.affinity || 0) >= 0 && (requires.affinity || 0) <= 50, `${request.id} 的好感门槛越界`);
    assert.ok((requires.semester || 1) >= 1 && (requires.semester || 1) <= 8, `${request.id} 的学期门槛越界`);
  });
  // 门槛必须真的有梯度，否则「越熟越难的请求才来」只是文案
  const tiers = REQUESTS.map(request => (request.requires || {}).affinity || 0);
  assert.ok(Math.max(...tiers) >= 30, '应当有需要好感 ≥30 才上门的请求');
});

// ============ 调度器 ============

test('在办请求满了就不再排人，冷却期内也不排', () => {
  const game = clockOf('lin');
  game.absoluteWeek = 10;
  game.nextRequestWeek = 10;
  const first = game.scheduleRequest();
  assert.ok(first, '满足条件时应当排上一条');
  assert.strictEqual(game.requests.length, 1);
  // 同时在办上限是 1：再调一次也不该排第二条
  game.nextRequestWeek = 0;
  assert.strictEqual(game.scheduleRequest(), null);
  assert.strictEqual(game.requests.length, 1);
});

test('冷却没到就不打扰，到了才排', () => {
  const game = clockOf('lin');
  game.absoluteWeek = 3;
  game.nextRequestWeek = 6;
  assert.strictEqual(game.scheduleRequest(), null);
  game.absoluteWeek = 6;
  assert.ok(game.scheduleRequest(), '冷却结束后应当排上');
});

test('越熟的人越先被想起', () => {
  const game = clockOf('lin');
  game.semester = 4;
  game.absoluteWeek = 12;
  game.nextRequestWeek = 0;
  game.affinity.npc1 = 35;
  game.affinity.npc3 = 0;
  const picked = game.scheduleRequest();
  assert.ok(picked, '应当有人上门');
  assert.strictEqual(picked.npc, 'npc1', '好感更高的 NPC 应当优先上门');
});

test('拖太久没人应，人就走：掉好感、标记已处理、不再上门', () => {
  const game = clockOf('lin');
  game.absoluteWeek = 4;
  game.nextRequestWeek = 0;
  const picked = game.scheduleRequest();
  assert.ok(picked);
  const before = game.affinityOf(picked.npc);
  // 超过耐心（默认 3 周）再调度一次
  game.absoluteWeek += game.requestPatience + 1;
  game.nextRequestWeek = 0;
  game.scheduleRequest();
  assert.ok(game.affinityOf(picked.npc) < before, '被放鸽子的关系应当变差');
  assert.ok(game.resolvedRequests.includes(picked.id), '走掉的请求不该再上门');
  assert.strictEqual(game.pendingRequestFor(picked.npc), null);
});

// ============ 答应 / 拒绝 ============

test('答应与拒绝都会落一条结构化因果记录', () => {
  ['accept', 'refuse'].forEach(mode => {
    const game = clockOf('lin');
    const request = game.applyChoice('library', 0, 0).request;
    assert.ok(request, '开局第一次行动后应当有人来敲门');
    const outcome = game.resolveRequest(request.id, mode === 'accept' ? 0 : 1);
    assert.ok(outcome, `${mode} 应当有结算结果`);
    const entry = game.choiceLog[game.choiceLog.length - 1];
    assert.strictEqual(entry.type, 'request', `${mode} 的日志类型`);
    assert.strictEqual(entry.affinity.npc, request.npc);
    assert.strictEqual(entry.affinity.delta, outcome.affinity);
    assert.strictEqual(entry.affinity.total, outcome.total);
    assert.strictEqual(entry.affinity.accepted, mode === 'accept');
    assert.ok(entry.choice === request.choices[mode === 'accept' ? 0 : 1].text);
  });
});

test('请求的属性效果走引擎同一套结算，精力也会被扣', () => {
  const game = clockOf('lin');
  const request = game.applyChoice('library', 0, 0).request;
  // 基线取在「行动之后」：行动本身也会花精力，不能混在一起算
  const energyBefore = game.energy;
  const effects = request.choices[0].effects;
  const outcome = game.resolveRequest(request.id, 0);
  assert.ok(outcome);
  Object.keys(effects).forEach(key => {
    if (key === 'energy') assert.strictEqual(game.energy, Math.max(0, Math.min(100, energyBefore + outcome.applied.energy)));
  });
  assert.ok(outcome.applied.energy <= 0, '答应的代价应当体现在精力上');
});

test('同一个请求不会被结算两次', () => {
  const game = clockOf('lin');
  const request = game.applyChoice('library', 0, 0).request;
  assert.ok(game.resolveRequest(request.id, 0));
  assert.strictEqual(game.resolveRequest(request.id, 0), null);
});

// ============ 连锁后果的闭环 ============

test('埋下后果的那条记录，会在真正发作时被回头标成已发作', () => {
  const game = clockOf('lin');
  const result = game.applyChoice('classroom', 0, 2);   // 从后门溜出去
  assert.ok(result.chained, '这个选择应当埋下后果');
  const record = game.choiceLog.find(entry => entry.id === result.logId);
  assert.strictEqual(record.consequences.length, 1);
  const consequence = record.consequences[0];
  assert.strictEqual(consequence.eventId, 'roll-call');
  assert.strictEqual(consequence.fired, false);
  assert.strictEqual(consequence.fireAt, game.absoluteWeek + 1);

  // 推进一周，正好到它该发作的时候
  game.applyChoice('library', 0, 0);
  assert.strictEqual(consequence.fired, true, '到点应当被标成已发作');
  assert.strictEqual(consequence.firedAt, consequence.fireAt);
});

test('还没发作的后果会提前列在因果报告里', () => {
  const game = clockOf('lin');
  game.applyChoice('classroom', 0, 2);
  const report = game.causeReport();
  assert.strictEqual(report.pending.length, 1);
  assert.strictEqual(report.pending[0].title, CHAIN_EVENTS['roll-call'].title);
  assert.ok(report.pending[0].inWeeks >= 0);
});

test('连锁链条三级为止，每一级都只排一次', () => {
  const game = clockOf('lin');
  game.applyChoice('classroom', 0, 2);
  const advance = () => {
    if (game.examReady) {
      const questions = game.startExam();
      questions.forEach(q => game.answerExam(q.answer));
      game.finishExam();
      return;
    }
    game.applyChoice('library', 0, 0);
  };
  const seen = [];
  for (let i = 0; i < 40 && seen.length < 3; i++) {
    advance();
    game.pendingChains.forEach(id => { if (!seen.includes(id)) seen.push(id); });
  }
  assert.deepStrictEqual(seen, ['roll-call', 'counselor-talk', 'parent-call']);
  // 三级全部发作之后，队列里不该再有东西
  assert.strictEqual(game.scheduledTriggers().length, 0, '链条到第三级就该停');
  assert.ok(!CHAIN_EVENTS['parent-call'].next, '最后一级不该再指向下一级');
});

test('连锁事件以考试周为界也不会被丢掉', () => {
  const game = clockOf('lin');
  // 先把这学期的 4 周用完，再埋下后果：它只能在考试那周之后发作
  game.applyChoice('library', 0, 0);
  game.applyChoice('library', 0, 0);
  game.applyChoice('library', 0, 0);
  game.applyChoice('classroom', 0, 2);
  const scheduled = game.scheduledTriggers();
  assert.strictEqual(scheduled.length, 1, '应当排着一条');
  assert.ok(game.examReady);
  const questions = game.startExam();
  questions.forEach(q => game.answerExam(q.answer));
  game.finishExam();
  assert.ok(game.pendingChains.includes('roll-call'), '考试那一周过去，后果应当照常发作');
});

test('连锁事件的场景都接得到美术配置', () => {
  Object.values(CHAIN_EVENTS).forEach(event => {
    assert.ok(EVENTS[event.scene], `${event.id} 的场景 ${event.scene} 不存在`);
    assert.ok(EVENTS[event.scene].art && EVENTS[event.scene].art.motif, `${event.id} 没有可用的场景插画`);
    assert.ok(event.speaker && event.place && event.level >= 1, event.id);
  });
});


test('三级连锁都会回挂到原始选择的后果列表里 (#53)', () => {
  const game = clockOf('lin');
  const result = game.applyChoice('classroom', 0, 2);
  const record = game.choiceLog.find(entry => entry.id === result.logId);
  assert.deepStrictEqual(record.consequences.map(item => item.eventId), ['roll-call']);

  const advance = () => {
    if (game.examReady) {
      const questions = game.startExam();
      questions.forEach(q => game.answerExam(q.answer));
      game.finishExam();
      return;
    }
    game.applyChoice('library', 0, 0);
  };
  const seen = [];
  for (let i = 0; i < 40 && seen.length < 3; i++) {
    advance();
    game.pendingChains.forEach(id => { if (!seen.includes(id)) seen.push(id); });
  }
  assert.deepStrictEqual(seen, ['roll-call', 'counselor-talk', 'parent-call']);
  assert.deepStrictEqual(record.consequences.map(item => item.eventId), ['roll-call', 'counselor-talk', 'parent-call']);
  record.consequences.forEach(item => {
    assert.strictEqual(item.fired, true, `${item.eventId} 应当标记为已发作`);
    assert.strictEqual(item.firedAt, item.fireAt, `${item.eventId} 发作时间应与排期一致`);
    assert.ok(item.title && item.fireAt > 0, `${item.eventId} 要有标题与预计发作周`);
  });
  // 因果面板的原始选择卡片能一次看到三级后果，而不是只有首级
  const report = game.causeReport();
  const originRow = report.entries.find(entry => entry.id === result.logId);
  assert.strictEqual(originRow.consequences.length, 3);
});

test('老存档缺少后续后果记录时，发作时自动补记为已发作 (#53)', () => {
  const game = clockOf('lin');
  const result = game.applyChoice('classroom', 0, 2);
  const record = game.choiceLog.find(entry => entry.id === result.logId);
  record.consequences = [{ type: 'chain', eventId: 'roll-call', title: CHAIN_EVENTS['roll-call'].title, fireAt: game.absoluteWeek + 1, fired: true, firedAt: game.absoluteWeek + 1 }];
  game.markConsequenceFired(record.id, 'counselor-talk', game.absoluteWeek + 3);
  const added = record.consequences.find(item => item.eventId === 'counselor-talk');
  assert.ok(added, '缺失的后果条目要补记');
  assert.strictEqual(added.fired, true);
  assert.strictEqual(added.firedAt, game.absoluteWeek + 3);
  assert.strictEqual(added.title, CHAIN_EVENTS['counselor-talk'].title);
});

// ============ 汇总 ============
if (failures.length) {
  console.error(`\n${failures.length} 条用例未通过：\n`);
  failures.forEach(({ name, error }) => console.error(`  ✗ ${name}\n      ${error.message}\n`));
}
console.log(`\n通过 ${passed} 条，失败 ${failures.length} 条。`);
if (failures.length) process.exit(1);
