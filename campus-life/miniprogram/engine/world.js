const { BUILDINGS, NPCS } = require('../data/content');

const MAP_WIDTH = 2400;
const MAP_HEIGHT = 1600;
// 点击寻路用的网格：20px 一格，整张地图 120 × 80 = 9600 格，BFS 足够快
const CELL = 20;
const COLS = Math.ceil(MAP_WIDTH / CELL);
const ROWS = Math.ceil(MAP_HEIGHT / CELL);

class CampusWorld {
  constructor() {
    this.player = { x: 1370, y: 1020, facing: 'down', moving: false };
    this.input = { x: 0, y: 0 };
    this.keys = {};
    this.target = null;
    this.path = null;       // 点击寻路得到的路点数组（按顺序走）
    this.pathIndex = 0;
    this.stuckMs = 0;       // 连续被挡住的时间，超过阈值就放弃目标，避免原地踏步
    this.nearby = null;
    this.visitors = {};   // 主动找上门来的 NPC：id -> { x, y, npc, state }
  }

  setInput(x, y) { this.input.x = x; this.input.y = y; this.clearTarget(); }
  setKey(key, pressed) { this.keys[key] = pressed; }

  clearTarget() {
    this.target = null;
    this.path = null;
    this.pathIndex = 0;
    this.stuckMs = 0;
  }

  /* 点击寻路：目标点在建筑里 / 地图外时先吸附到最近的可走格，
     再用 BFS 绕开建筑找一条可达路径；实在不可达就清掉目标，绝不让角色原地踏步。 */
  setTarget(x, y) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) { this.clearTarget(); return false; }
    const startCell = this.nearestWalkableCell(
      Math.floor(this.player.x / CELL), Math.floor(this.player.y / CELL)
    );
    const goalCell = this.nearestWalkableCell(
      Math.floor(x / CELL), Math.floor(y / CELL)
    );
    if (!startCell || !goalCell) { this.clearTarget(); return false; }

    const cells = this.findPathCells(startCell, goalCell);
    if (!cells) { this.clearTarget(); return false; }

    const walkableTarget = !this.collides(x, y);
    const finalPoint = walkableTarget
      ? { x, y }
      : { x: goalCell.cx * CELL + CELL / 2, y: goalCell.cy * CELL + CELL / 2 };
    const points = cells.map(cell => ({ x: cell.cx * CELL + CELL / 2, y: cell.cy * CELL + CELL / 2 }));
    points.push(finalPoint);

    this.path = this.smoothPath(points);
    this.pathIndex = 0;
    this.target = finalPoint;
    this.stuckMs = 0;
    return true;
  }

  cellIndex(cx, cy) { return cy * COLS + cx; }

  inBoundsCell(cx, cy) { return cx >= 0 && cy >= 0 && cx < COLS && cy < ROWS; }

  walkableCell(cx, cy) {
    if (!this.inBoundsCell(cx, cy)) return false;
    return !this.collides(cx * CELL + CELL / 2, cy * CELL + CELL / 2);
  }

  // 从给定格子出发（先夹回地图内），BFS 找最近的可走格
  nearestWalkableCell(cx, cy) {
    const startX = Math.max(0, Math.min(COLS - 1, cx));
    const startY = Math.max(0, Math.min(ROWS - 1, cy));
    if (this.walkableCell(startX, startY)) return { cx: startX, cy: startY };
    const total = COLS * ROWS;
    const seen = new Uint8Array(total);
    const queue = new Int32Array(total);
    let head = 0, tail = 0;
    const startIndex = this.cellIndex(startX, startY);
    queue[tail++] = startIndex; seen[startIndex] = 1;
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    while (head < tail) {
      const current = queue[head++];
      const x = current % COLS;
      const y = (current - x) / COLS;
      if (this.walkableCell(x, y)) return { cx: x, cy: y };
      for (let i = 0; i < dirs.length; i++) {
        const nx = x + dirs[i][0], ny = y + dirs[i][1];
        if (!this.inBoundsCell(nx, ny)) continue;
        const next = this.cellIndex(nx, ny);
        if (seen[next]) continue;
        seen[next] = 1; queue[tail++] = next;
      }
    }
    return null;
  }

  // 网格 BFS 最短路（四向），返回格点序列；不可达返回 null
  findPathCells(start, goal) {
    if (!this.walkableCell(start.cx, start.cy) || !this.walkableCell(goal.cx, goal.cy)) return null;
    const total = COLS * ROWS;
    const prev = new Int32Array(total).fill(-1);
    const queue = new Int32Array(total);
    let head = 0, tail = 0;
    const startIndex = this.cellIndex(start.cx, start.cy);
    const goalIndex = this.cellIndex(goal.cx, goal.cy);
    prev[startIndex] = startIndex;
    queue[tail++] = startIndex;
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    while (head < tail) {
      const current = queue[head++];
      if (current === goalIndex) break;
      const x = current % COLS;
      const y = (current - x) / COLS;
      for (let i = 0; i < dirs.length; i++) {
        const nx = x + dirs[i][0], ny = y + dirs[i][1];
        if (!this.inBoundsCell(nx, ny)) continue;
        const next = this.cellIndex(nx, ny);
        if (prev[next] !== -1 || !this.walkableCell(nx, ny)) continue;
        prev[next] = current;
        queue[tail++] = next;
      }
    }
    if (prev[goalIndex] === -1) return null;
    const cells = [];
    let cursor = goalIndex;
    while (cursor !== startIndex) {
      const x = cursor % COLS;
      const y = (cursor - x) / COLS;
      cells.push({ cx: x, cy: y });
      cursor = prev[cursor];
    }
    cells.push({ cx: start.cx, cy: start.cy });
    cells.reverse();
    return cells;
  }

  // 线段上没有任何碰撞采样点
  lineClear(ax, ay, bx, by) {
    const distance = Math.hypot(bx - ax, by - ay);
    if (distance < 0.001) return !this.collides(bx, by);
    const steps = Math.max(1, Math.ceil(distance / 8));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      if (this.collides(ax + (bx - ax) * t, ay + (by - ay) * t)) return false;
    }
    return true;
  }

  // 拉直多余的路点：能直线走到更远的路点就不必逐格拐
  smoothPath(points) {
    if (!points.length) return [];
    const result = [];
    let from = { x: this.player.x, y: this.player.y };
    for (let i = 0; i < points.length; i++) {
      let far = i;
      for (let j = points.length - 1; j > i; j--) {
        if (this.lineClear(from.x, from.y, points[j].x, points[j].y)) { far = j; break; }
      }
      result.push(points[far]);
      from = points[far];
      i = far;
    }
    return result;
  }

  // 让 NPC 离开原来的位置，过来找你
  sendNpc(npcId) {
    const npc = NPCS.find(n => n.id === npcId);
    if (!npc) return null;
    const visitor = this.visitors[npcId];
    if (visitor) { visitor.state = 'approach'; return visitor; }
    const created = { x: npc.x, y: npc.y, npc, state: 'approach' };
    this.visitors[npcId] = created;
    return created;
  }

  // 事办完了，送回原来的位置
  dismissNpc(npcId) {
    const visitor = this.visitors[npcId];
    if (visitor) visitor.state = 'leave';
  }

  // NPC 的实时位置（给渲染器用）
  visitorPositions() {
    const map = {};
    Object.keys(this.visitors).forEach(id => {
      const v = this.visitors[id];
      // moving / facing 必须一起传：渲染器靠它们决定切走路帧、画侧面还是正面。
      // 只给坐标的话，NPC 会永远正面朝下、用站立图平移，看着像滑行的幽灵。
      map[id] = { x: v.x, y: v.y, moving: !!v.moving, facing: v.facing || 'down' };
    });
    return map;
  }

  updateVisitors(delta) {
    const speed = 155 * Math.min(delta, 40) / 1000;
    Object.keys(this.visitors).forEach(id => {
      const v = this.visitors[id];
      const target = v.state === 'approach' ? this.player : { x: v.npc.x, y: v.npc.y };
      const dx = target.x - v.x;
      const dy = target.y - v.y;
      const distance = Math.hypot(dx, dy);
      const stopAt = v.state === 'approach' ? 74 : 6;
      if (distance > stopAt) {
        const nextX = v.x + dx / distance * speed;
        const nextY = v.y + dy / distance * speed;
        if (!this.collides(nextX, v.y)) v.x = nextX;
        if (!this.collides(v.x, nextY)) v.y = nextY;
        v.moving = true;
        v.facing = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up');
      } else {
        v.moving = false;
        if (v.state === 'leave') delete this.visitors[id];
      }
    });
  }

  collides(x, y) {
    if (x < 35 || y < 55 || x > 2365 || y > 1550) return true;
    return BUILDINGS.some(b => x > b.x - 20 && x < b.x + b.w + 20 && y > b.y - 25 && y < b.y + b.h + 12);
  }

  update(delta) {
    this.updateVisitors(delta);
    let x = this.input.x;
    let y = this.input.y;
    if (this.keys.ArrowLeft || this.keys.a) x -= 1;
    if (this.keys.ArrowRight || this.keys.d) x += 1;
    if (this.keys.ArrowUp || this.keys.w) y -= 1;
    if (this.keys.ArrowDown || this.keys.s) y += 1;

    if (this.target) {
      if (this.path && this.path.length) {
        // 到了当前路点就换下一个
        while (this.pathIndex < this.path.length) {
          const waypoint = this.path[this.pathIndex];
          if (Math.hypot(waypoint.x - this.player.x, waypoint.y - this.player.y) < 6) this.pathIndex += 1;
          else break;
        }
        if (this.pathIndex >= this.path.length) this.clearTarget();
        else {
          const waypoint = this.path[this.pathIndex];
          const dx = waypoint.x - this.player.x;
          const dy = waypoint.y - this.player.y;
          const distance = Math.hypot(dx, dy);
          x = dx / distance; y = dy / distance;
        }
      } else {
        const dx = this.target.x - this.player.x;
        const dy = this.target.y - this.player.y;
        const distance = Math.hypot(dx, dy);
        if (distance < 10) this.clearTarget();
        else { x = dx / distance; y = dy / distance; }
      }
    }

    const length = Math.hypot(x, y);
    this.player.moving = length > .08;
    const beforeX = this.player.x;
    const beforeY = this.player.y;
    if (length > 0) {
      x /= Math.max(1, length); y /= Math.max(1, length);
      const speed = 220 * Math.min(delta, 40) / 1000;
      const nextX = this.player.x + x * speed;
      const nextY = this.player.y + y * speed;
      if (!this.collides(nextX, this.player.y)) this.player.x = nextX;
      if (!this.collides(this.player.x, nextY)) this.player.y = nextY;
      /* 朝向带滞后：斜向走时 x/y 分量几乎相等，若无脑取绝对值大的那个，
         立绘会在正面和侧面之间每帧横跳。只有明显偏向某轴才换向。 */
      const ax = Math.abs(x), ay = Math.abs(y);
      if (ax > ay * 1.18) this.player.facing = x > 0 ? 'right' : 'left';
      else if (ay > ax * 1.18) this.player.facing = y > 0 ? 'down' : 'up';
    }

    // 兜底：带目标却连续被挡住（例如地图被改坏或落点极其刁钻），超过 400ms 就放弃
    if (this.target) {
      const moved = Math.hypot(this.player.x - beforeX, this.player.y - beforeY);
      if (moved < 0.3) this.stuckMs += Math.min(delta, 40);
      else this.stuckMs = 0;
      if (this.stuckMs > 400) {
        this.clearTarget();
        this.player.moving = false;
      }
    }

    this.nearby = this.findNearby();
    return this.nearby;
  }

  findNearby() {
    const p = this.player;
    let nearest = null;
    let min = 110;
    BUILDINGS.forEach(b => {
      const distance = Math.hypot(p.x - b.doorX, p.y - b.doorY);
      if (distance < min) { min = distance; nearest = { type: 'building', id: b.id, name: b.name, event: b.event, x: b.doorX, y: b.doorY }; }
    });
    NPCS.forEach(n => {
      const visitor = this.visitors[n.id];
      const nx = visitor ? visitor.x : n.x;
      const ny = visitor ? visitor.y : n.y;
      const distance = Math.hypot(p.x - nx, p.y - ny);
      if (distance < Math.min(min, 82)) { min = distance; nearest = { type: 'npc', id: n.id, name: n.name, event: n.event, x: nx, y: ny }; }
    });
    return nearest;
  }
}

module.exports = { CampusWorld };
