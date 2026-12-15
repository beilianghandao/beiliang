/* 专项测试：期末考倒计时（exam timer）边界行为
 *
 * 覆盖：计时器生命周期、时间推进与夹紧、暂停/恢复、连续超时、答题重置计时、
 * 判分统计与考试状态隔离。时间全部由调用方注入，测试不依赖真实时钟。
 */
const assert = require('assert');
const { GameCore, EXAM_QUESTION_MS } = require('../miniprogram/engine/core');

const SEED = 'K7M2QX';

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log(`✓ ${name}`); }
  catch (error) { console.error(`✗ ${name}`); throw error; }
}

function readyGame() {
  const game = new GameCore('lin', { seedCode: SEED });
  game.week = game.weeksPerSemester + 1; // 触发 examReady
  return game;
}

// ---- 计时器生命周期 ----

test('未开考时 tickExam 返回空闲状态', () => {
  const game = new GameCore('lin', { seedCode: SEED });
  const state = game.tickExam(1000);
  assert.deepStrictEqual(state, { remaining: 0, running: false, timedOut: false });
});

test('未 examReady 时 startExam 返回 null 且不创建计时器', () => {
  const game = new GameCore('lin', { seedCode: SEED });
  assert.strictEqual(game.week, 1);
  assert.strictEqual(game.startExam(0), null);
  assert.strictEqual(game.examTimer, null);
});

test('startExam 创建满额计时器并记录开考时间', () => {
  const game = readyGame();
  const questions = game.startExam(1234);
  assert.strictEqual(questions.length, 5);
  assert.deepStrictEqual(game.examTimer, { remaining: EXAM_QUESTION_MS, running: true, lastAt: 1234 });
});

test('tickExam 将剩余时间夹紧到 0，不会出现负数', () => {
  const game = readyGame();
  game.startExam(0);
  const state = game.tickExam(EXAM_QUESTION_MS * 10);
  assert.strictEqual(state.remaining, 0);
  assert.strictEqual(state.timedOut, true);
  assert.strictEqual(game.examTimer.remaining, 0);
});

test('tickExam 重复以同一时间戳调用不消耗时间', () => {
  const game = readyGame();
  game.startExam(0);
  game.tickExam(5000);
  const state = game.tickExam(5000);
  assert.strictEqual(state.remaining, EXAM_QUESTION_MS - 5000);
  assert.strictEqual(state.timedOut, false);
});

test('恰好到达限时边界即判定超时', () => {
  const game = readyGame();
  game.startExam(0);
  assert.strictEqual(game.tickExam(EXAM_QUESTION_MS - 1).timedOut, false);
  assert.strictEqual(game.tickExam(EXAM_QUESTION_MS).timedOut, true);
});

// ---- 暂停与恢复 ----

test('pauseExam 后时间流逝不扣减剩余时间', () => {
  const game = readyGame();
  game.startExam(0);
  game.pauseExam(4000);
  assert.strictEqual(game.examTimer.running, false);
  assert.strictEqual(game.examTimer.remaining, EXAM_QUESTION_MS - 4000);
  const frozen = game.tickExam(9000);
  assert.strictEqual(frozen.remaining, EXAM_QUESTION_MS - 4000);
  assert.strictEqual(frozen.running, false);
});

test('pauseExam 连续调用不会重复扣减', () => {
  const game = readyGame();
  game.startExam(0);
  game.pauseExam(4000);
  game.pauseExam(9000);
  assert.strictEqual(game.examTimer.remaining, EXAM_QUESTION_MS - 4000);
});

test('resumeExam 从恢复时刻继续计时，不把暂停时长算进消耗', () => {
  const game = readyGame();
  game.startExam(0);
  game.pauseExam(4000);
  game.resumeExam(20000);
  assert.strictEqual(game.examTimer.running, true);
  assert.strictEqual(game.examTimer.lastAt, 20000);
  const state = game.tickExam(23000);
  assert.strictEqual(state.remaining, EXAM_QUESTION_MS - 4000 - 3000);
});

test('运行中重复调用 resumeExam 不会重置计时起点', () => {
  const game = readyGame();
  game.startExam(0);
  game.pauseExam(4000);
  game.resumeExam(20000);
  game.tickExam(22000);
  game.resumeExam(26000); // 已在运行中：应忽略，不把 lastAt 改成 26000
  assert.strictEqual(game.examTimer.lastAt, 22000);
  assert.strictEqual(game.tickExam(26000).remaining, EXAM_QUESTION_MS - 4000 - 6000);
});

test('未开考时 pauseExam / resumeExam 安全无副作用', () => {
  const game = new GameCore('lin', { seedCode: SEED });
  game.pauseExam(1000);
  game.resumeExam(2000);
  assert.strictEqual(game.examTimer, null);
});

// ---- 超时与答题 ----

test('timeoutExamQuestion 在未开考时返回 null', () => {
  const game = new GameCore('lin', { seedCode: SEED });
  assert.strictEqual(game.timeoutExamQuestion(0), null);
  assert.strictEqual(game.examTimeouts, 0);
});

test('单次超时只记一个 -1，并重置为满额计时器', () => {
  const game = readyGame();
  const questions = game.startExam(0);
  const result = game.timeoutExamQuestion(EXAM_QUESTION_MS + 1);
  assert.strictEqual(result.timedOut, true);
  assert.strictEqual(result.finished, false);
  assert.strictEqual(game.examAnswers.length, 1);
  assert.strictEqual(game.examAnswers[0], -1);
  assert.strictEqual(game.examTimeouts, 1);
  assert.strictEqual(game.examTimer.remaining, EXAM_QUESTION_MS);
  assert.strictEqual(game.examTimer.lastAt, EXAM_QUESTION_MS + 1);
  assert.strictEqual(questions.length, 5);
});

test('连续 5 题超时后最后一次返回 finished 且不再接受超时', () => {
  const game = readyGame();
  const questions = game.startExam(0);
  let now = 0;
  let result = null;
  for (let i = 0; i < questions.length; i++) {
    now += EXAM_QUESTION_MS;
    result = game.timeoutExamQuestion(now);
  }
  assert.strictEqual(result.finished, true);
  assert.strictEqual(game.examAnswers.length, 5);
  assert.strictEqual(game.examTimeouts, 5);
  assert.strictEqual(game.timeoutExamQuestion(now + 100), null);
});

test('正常答题后会重置计时器起点', () => {
  const game = readyGame();
  game.startExam(0);
  game.answerExam(0, 12000);
  assert.strictEqual(game.examTimer.remaining, EXAM_QUESTION_MS);
  assert.strictEqual(game.examTimer.lastAt, 12000);
});

test('答题索引越界返回 null 且不计入答案', () => {
  const game = readyGame();
  game.startExam(0);
  assert.strictEqual(game.answerExam(-1, 1000), null);
  assert.strictEqual(game.answerExam(4, 1000), null);
  assert.strictEqual(game.examAnswers.length, 0);
});

test('answerExam 在已答满 5 题后返回 null', () => {
  const game = readyGame();
  game.startExam(0);
  for (let i = 0; i < 5; i++) game.answerExam(0, i * 1000);
  assert.strictEqual(game.examAnswers.length, 5);
  assert.strictEqual(game.answerExam(0, 9000), null);
});

test('未答完时 finishExam 返回 null 且不产生成绩', () => {
  const game = readyGame();
  game.startExam(0);
  game.answerExam(0, 1000);
  assert.strictEqual(game.finishExam(), null);
  assert.strictEqual(game.examScores.length, 0);
});

test('考试期间无法进行校园选择，直到交卷', () => {
  const game = readyGame();
  game.startExam(0);
  assert.strictEqual(game.applyChoice('library', 0, 0), null);
  const questions = game.currentExam;
  for (let i = 0; i < questions.length; i++) game.answerExam(questions[i].answer, (i + 1) * 1000);
  assert.ok(game.finishExam());
  assert.notStrictEqual(game.applyChoice('library', 0, 0), null);
});

// ---- 成绩统计 ----

test('五题全对：perfectExams 增加，examTimeouts 为 0', () => {
  const game = readyGame();
  const questions = game.startExam(0);
  for (let i = 0; i < questions.length; i++) game.answerExam(questions[i].answer, (i + 1) * 1000);
  const outcome = game.finishExam();
  assert.ok(outcome.semesterResult);
  assert.strictEqual(outcome.semesterResult.correct, 5);
  assert.strictEqual(outcome.semesterResult.timeouts, 0);
  assert.strictEqual(game.perfectExams, 1);
  assert.strictEqual(game.calmExams, 1);
});

test('有超时题的考试不计入 calmExams，但会记录超时数', () => {
  const game = readyGame();
  const questions = game.startExam(0);
  game.timeoutExamQuestion(EXAM_QUESTION_MS + 1); // 第 1 题超时
  for (let i = 1; i < questions.length; i++) game.answerExam(questions[i].answer, (i + 1) * 1000);
  const outcome = game.finishExam();
  assert.strictEqual(outcome.semesterResult.timeouts, 1);
  assert.strictEqual(outcome.semesterResult.correct, 4);
  assert.strictEqual(game.calmExams, 0);
  assert.strictEqual(game.perfectExams, 0);
});

test('examStartEnergy 在开考时记录精力，交卷后清空', () => {
  const game = readyGame();
  game.energy = 12;
  game.startExam(0);
  assert.strictEqual(game.examStartEnergy, 12);
  const questions = game.currentExam;
  for (let i = 0; i < questions.length; i++) game.answerExam(questions[i].answer, (i + 1) * 1000);
  game.finishExam();
  assert.strictEqual(game.examStartEnergy, null);
});

test('超时判错的答案在成绩统计里按错题计算', () => {
  const game = readyGame();
  const questions = game.startExam(0);
  // 第一题直接给正确答案，其余四题全部超时
  game.answerExam(questions[0].answer, 1000);
  let now = 1000;
  for (let i = 1; i < questions.length; i++) {
    now += EXAM_QUESTION_MS;
    game.timeoutExamQuestion(now);
  }
  const outcome = game.finishExam();
  assert.strictEqual(outcome.semesterResult.correct, 1);
  assert.strictEqual(outcome.semesterResult.timeouts, 4);
});

test('超时闪烁期点击答案只判错一次，迟到的超时回调不再判错下一题（#28）', () => {
  const game = readyGame();
  game.startExam(0);
  game.tickExam(EXAM_QUESTION_MS);
  const answer = game.answerExam(0, EXAM_QUESTION_MS + 1); // 闪烁期点击：当前题按超时判错
  assert.strictEqual(answer.timedOut, true);
  assert.deepStrictEqual(game.examAnswers, [-1]);
  assert.strictEqual(game.timeoutExamQuestion(EXAM_QUESTION_MS + 700), null, '旧回调迟到时不能结算下一题');
  assert.deepStrictEqual(game.examAnswers, [-1]);
  assert.strictEqual(game.examTimeouts, 1);
});

test('正常作答进入下一题后，上一题残留的超时回调不会生效（#28）', () => {
  const game = readyGame();
  game.startExam(0);
  game.answerExam(1, EXAM_QUESTION_MS - 1);
  assert.deepStrictEqual(game.examAnswers, [1]);
  assert.strictEqual(game.timeoutExamQuestion(EXAM_QUESTION_MS + 700), null);
  assert.deepStrictEqual(game.examAnswers, [1]);
  assert.strictEqual(game.examTimeouts, 0);
});

test('双端超时回调校验题目序号，并在闪烁期禁止作答（#28 源码约束）', () => {
  const fsLocal = require('fs');
  const pathLocal = require('path');
  const root = pathLocal.resolve(__dirname, '..');
  const web = fsLocal.readFileSync(pathLocal.join(root, 'web/app.js'), 'utf8');
  const mp = fsLocal.readFileSync(pathLocal.join(root, 'miniprogram/pages/game/game.js'), 'utf8');
  assert.ok(/const forIndex = core\.examAnswers\.length;/.test(web), 'Web 超时回调应记录题目序号');
  assert.ok(/if \(examTimeoutBusy\) return;/.test(web), 'Web 闪烁期应忽略作答点击');
  assert.ok(/const forIndex = this\.core\.examAnswers\.length;/.test(mp), '小程序超时回调应记录题目序号');
  assert.ok(/if \(this\.answering \|\| this\.examTimeoutBusy\) return;/.test(mp), '小程序闪烁期应忽略作答点击');
});

console.log(`\nAll ${passed} exam timer tests passed.`);
