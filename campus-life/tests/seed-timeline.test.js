// 测试用例：种子码与可复现随机 + 结局页的四年时间轴
//
// 覆盖两件事：
//   1. 同一颗种子 + 同一个角色 = 同一局四年（考题、属性、成绩、结局全都一样）
//   2. 人生转折点按规则记进时间轴，最后带到结局页
//
// 运行：node tests/seed-timeline.test.js（或 npm run test:seed）

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { EVENTS } = require('../miniprogram/data/content');
const { CODE_ALPHABET, CODE_LENGTH, decodeSeed, encodeSeed, createRng, resolveSeedInput } = require('../miniprogram/engine/random');
const { GameCore } = require('../miniprogram/engine/core');

let passed = 0;
const failures = [];

function test(name, fn) {
  try { fn(); passed++; console.log(`✓ ${name}`); }
  catch (error) { failures.push({ name, error }); console.error(`✗ ${name}`); }
}

// 开一局：种子码是这一局的唯一入口
function newGame(characterId, seed) {
  return new GameCore(characterId, { seedCode: encodeSeed(seed) });
}

// 一个普通玩家：八个场景轮着做，每个任务做两遍，上门的请求一律答应
function playFullGame(characterId, seed, weeks = 40) {
  const game = newGame(characterId, seed);
  const plan = [];
  for (let pass = 0; pass < 2; pass++) {
    Object.keys(EVENTS).forEach(sceneId => {
      EVENTS[sceneId].quests.forEach((quest, questIndex) => plan.push([sceneId, questIndex]));
    });
  }
  let cursor = 0;
  const examQuestions = [];
  for (let i = 0; i < weeks; i++) {
    if (game.ending) break;
    if (game.examReady) {
      const questions = game.startExam();
      if (!questions) break;
      examQuestions.push(questions.map(q => q.question));
      questions.forEach(q => game.answerExam(q.answer));
      game.finishExam();
    } else {
      const [sceneId, questIndex] = plan[cursor % plan.length];
      cursor++;
      game.applyChoice(sceneId, questIndex, 0);
    }
    game.pendingRequests().slice().forEach(request => game.resolveRequest(request.id, 0));
  }
  game.examQuestions = examQuestions;
  return game;
}

// ============ 种子码 ============

test('种子码短、好读，6 位就能覆盖 2^30 种种子', () => {
  assert.strictEqual(CODE_LENGTH, 6);
  assert.strictEqual(CODE_ALPHABET.length, 32, '字母表要有 32 个字符才能一位顶 5 比特');
  assert.ok(!/[01OI]/.test(CODE_ALPHABET), '字母表里不该有容易认错的 0 / O / 1 / I');
  const code = encodeSeed(123456789);
  assert.strictEqual(code.length, 6);
  assert.ok(/^[A-Z2-9]{6}$/.test(code), `种子码只该是大写字母和数字：${code}`);
});

test('种子码与种子之间可以无损往返', () => {
  [0, 1, 42, 20261119, 0x3fffffff].forEach(seed => {
    const code = encodeSeed(seed);
    const decoded = decodeSeed(code);
    assert.notStrictEqual(decoded, null, `${code} 应该能解回种子`);
    assert.strictEqual(decoded, seed >>> 0, `${code} 往返之后种子变了`);
    assert.strictEqual(encodeSeed(decoded), code);
  });
});

test('非法种子码能被识别，并给出明确原因', () => {
  assert.strictEqual(decodeSeed('ABC'), null, '位数不对要认出来');
  assert.strictEqual(decodeSeed('ABCDE1'), null, '有认不出来的字符要认出来');

  const blank = resolveSeedInput('   ');
  assert.strictEqual(blank.blank, true, '空输入要能单独认出来（走自动生成）');

  const bad = resolveSeedInput('ABC');
  assert.ok(bad.error, '非法码要说清楚原因');
  assert.ok(String(bad.error).includes('6 位'), `要说明要几位：${bad.error}`);

  const lower = resolveSeedInput('abc234');
  assert.ok(!lower.error, '小写应该能自动转成大写');
  assert.strictEqual(lower.code, 'ABC234');
});

test('同一个种子必然产生同一串随机数，不同种子产生不同的串', () => {
  const a = createRng(20261119);
  const b = createRng(20261119);
  const c = createRng(20261120);
  const first = [];
  const second = [];
  const third = [];
  for (let i = 0; i < 20; i++) { first.push(a()); second.push(b()); third.push(c()); }
  assert.deepStrictEqual(first, second, '同种子的序列必须一模一样');
  assert.notDeepStrictEqual(first, third, '不同种子应该抽出不同的数');
  first.forEach(value => assert.ok(value >= 0 && value < 1, '随机数要落在 [0,1)'));
});

test('引擎里没有非确定性随机来源，熵由界面层给进来', () => {
  ['core.js', 'renderer.js', 'world.js', 'random.js'].forEach(file => {
    const source = fs.readFileSync(path.join(__dirname, '../miniprogram/engine', file), 'utf8');
    assert.ok(!/Math\.random/.test(source), `引擎里的 ${file} 不该出现 Math.random`);
  });
  const app = fs.readFileSync(path.join(__dirname, '../miniprogram/app.js'), 'utf8');
  assert.ok(/Math\.random/.test(app), '熵只在界面层出现，引擎拿到的是摇好的种子码');
});

test('种子码与种子一起进存档', () => {
  const game = newGame('lin', 20261119);
  const state = game.serialize();
  assert.strictEqual(state.seedCode, encodeSeed(20261119));
  assert.ok(Array.isArray(state.timeline), '存档里要带上时间轴');
});

test('同一角色 + 同一颗种子，跑完四年结果完全一致', () => {
  const first = playFullGame('lin', 20261119);
  const second = playFullGame('lin', 20261119);
  assert.ok(first.ending && second.ending, '两个都要打出结局');
  assert.deepStrictEqual(second.stats, first.stats, '属性成长轨迹要一致');
  assert.deepStrictEqual(second.examScores, first.examScores, '每学期成绩要一致');
  assert.strictEqual(second.ending.id, first.ending.id, '毕业结局要一致');
  assert.strictEqual(second.ending.score, first.ending.score);
  assert.strictEqual(second.ending.timeline.length, first.ending.timeline.length, '时间轴长度也要一致');
});

test('期末考题跟着种子走：同种子同一套题，不同种子换一套', () => {
  const first = playFullGame('lin', 20261119);
  const same = playFullGame('lin', 20261119);
  const other = playFullGame('lin', 777777);
  assert.strictEqual(first.examQuestions.length, 8, '八个学期各一套题');
  assert.deepStrictEqual(same.examQuestions[0], first.examQuestions[0], '同一颗种子，学期一的题目必须一样');
  assert.ok(
    other.examQuestions.some((questions, index) => questions.join('|') !== first.examQuestions[index].join('|')),
    '不同种子应该抽出不同的考题'
  );
});

test('同一学期里抽到的 5 道题互不重复', () => {
  const game = newGame('lin', 20261119);
  for (let i = 0; i < 4; i++) game.applyChoice('library', 0, 0);   // 四个学期周之后才期末
  const questions = game.startExam();
  assert.ok(questions, '第 4 周之后应该能开考');
  assert.strictEqual(questions.length, 5);
  const ids = new Set(questions.map(q => q.question));
  assert.strictEqual(ids.size, 5, '同一学期不能有重复题');
});

// ============ 人生轨迹（结局页的时间轴） ============

test('开局就有一条起点，转折点按规则记进时间轴', () => {
  const game = newGame('lin', 20261119);
  assert.strictEqual(game.timeline.length, 1);
  assert.strictEqual(game.timeline[0].type, 'start');
  assert.ok(game.timeline[0].detail.includes(game.seedCode), '起点要带着种子码');
});

test('好感跨过档位时记一条转折点', () => {
  const game = newGame('lin', 20261119);
  game.applyChoice('library', 0, 0);            // +9，还是生疏，不该记
  assert.ok(!game.timeline.some(item => item.type === 'affinity'), '没跨档就不算转折点');
  const request = game.pendingRequests()[0];
  assert.ok(request, '做完一个任务就该有人带着请求上门');
  game.resolveRequest(request.id, 0);           // 跨过「熟悉」这一档
  const affinity = game.timeline.find(item => item.type === 'affinity');
  assert.ok(affinity, '跨过「熟悉」这一档要记一条');
  assert.ok(affinity.title.includes(game.npcName(request.npc)));
  assert.ok(affinity.detail.includes('熟悉'));
});

test('应答请求、连锁发作、期末考试各记各的转折点', () => {
  const game = newGame('lin', 20261119);
  game.applyChoice('library', 0, 0);            // 第 1 周
  game.resolveRequest(game.pendingRequests()[0].id, 0);
  assert.ok(game.timeline.some(item => item.type === 'request'), '应答请求要记一条');

  game.applyChoice('classroom', 0, 2);          // 第 2 周 → 翘课，连锁入队
  game.applyChoice('library', 0, 0);            // 第 3 周 → 点名发作
  assert.ok(game.timeline.some(item => item.type === 'chain'), '连锁发作要记一条');

  game.applyChoice('library', 0, 0);            // 第 4 周
  const questions = game.startExam();
  assert.ok(questions, '第 4 周之后应该能开考');
  questions.forEach(q => game.answerExam(q.answer));
  game.finishExam();
  assert.ok(game.timeline.some(item => item.type === 'exam'), '期末考要记一条');
});

test('时间轴记着学期与周次，最后随结局一起交出去', () => {
  const game = playFullGame('lin', 20261119);
  const ending = game.timeline.find(item => item.type === 'ending');
  assert.ok(ending, '结局本身也是最后一个转折点');
  assert.strictEqual(game.ending.timeline.length, game.timeline.length);
  game.timeline.forEach(item => {
    assert.ok(item.semester >= 1 && item.semester <= 8, `学期要落在 1~8：${item.semester}`);
    assert.ok(item.week >= 1 && item.week <= 4, `周次要落在 1~4：${item.week}`);
    assert.ok(item.title, '每条转折点都要有标题');
  });
});

// ============ 汇总 ============

if (failures.length) {
  console.error(`\n${failures.length} 条用例未通过：\n`);
  failures.forEach(({ name, error }) => console.error(`  ✗ ${name}\n      ${error.message}\n`));
}

console.log(`\n通过 ${passed} 条，失败 ${failures.length} 条。`);
if (failures.length) process.exit(1);
