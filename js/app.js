/* 折射窥视柜 · 操作台（渲染 + 交互 + 结算） */
'use strict';
(function () {
  const O = window.Optics;
  const $ = (id) => document.getElementById(id);

  // ---------- 状态与持久化 ----------
  const LS_KEY = 'peepcabinet.v1';
  const defaults = () => ({
    scene: JSON.parse(JSON.stringify(O.SCENE)),
    profileId: 'wu',
    hints: true,
    magHints: true,
    magOn: false,
    tech: false,
    staged: null,
    log: [],
  });
  let state = defaults();

  function save() {
    const s = state;
    try {
      localStorage.setItem(LS_KEY, JSON.stringify({
        lens: s.scene.lens.c, front: s.scene.frontEye.p, side: s.scene.sideEye.p,
        material: s.scene.slab.material, profileId: s.profileId,
        hints: s.hints, magHints: s.magHints, log: s.log.slice(0, 50),
      }));
    } catch (e) { /* 存储满则放弃持久化 */ }
  }

  function load() {
    try {
      const d = JSON.parse(localStorage.getItem(LS_KEY) || 'null');
      if (!d) return;
      if (d.lens) state.scene.lens.c = d.lens;
      if (d.front) state.scene.frontEye.p = d.front;
      if (d.side) state.scene.sideEye.p = d.side;
      if (d.material && O.MATERIALS[d.material]) state.scene.slab.material = d.material;
      if (d.profileId && O.PROFILES[d.profileId]) state.profileId = d.profileId;
      if (typeof d.hints === 'boolean') state.hints = d.hints;
      if (typeof d.magHints === 'boolean') state.magHints = d.magHints;
      if (Array.isArray(d.log)) state.log = d.log;
    } catch (e) { /* 损坏的存档按默认处理 */ }
  }

  const profile = () => O.PROFILES[state.profileId];
  const material = () => O.MATERIALS[state.scene.slab.material];
  const slabN = () => ({ ...state.scene.slab, n: material().n });

  // ---------- 评估缓存 ----------
  let ev = null, grid = null, gridDirty = true;
  function recompute() {
    ev = O.evaluate(state.scene, profile());
    if (gridDirty) {
      grid = O.scanRange(state.scene, profile(), 34, 26);
      gridDirty = false;
    }
  }

  // ---------- 平面图 ----------
  const plan = $('plan');
  const VIEW = { x0: -200, y0: -300, k: 1.15, ox: 18, oy: 18 };
  const baseTr = {
    k: VIEW.k,
    pt: (p) => ({ x: (p.x - VIEW.x0) * VIEW.k + VIEW.ox, y: (p.y - VIEW.y0) * VIEW.k + VIEW.oy }),
  };
  const s2w = (sx, sy) => ({ x: (sx - VIEW.ox) / VIEW.k + VIEW.x0, y: (sy - VIEW.oy) / VIEW.k + VIEW.y0 });

  const C = {
    front: '#39c5cf', side: '#f0932b', ok: '#57ab5a', bad: '#e5534b',
    fg: '#d5dbe1', dim: '#8b949e', line: '#2d333b', glass: 'rgba(80,160,255,0.16)',
  };

  function drawPlan(ctx, tr, opts) {
    const { hints, tech } = opts;
    const W = opts.w, H = opts.h;
    const ink = tech ? '#111' : C.fg;
    const dim = tech ? '#444' : C.dim;

    ctx.fillStyle = tech ? '#fff' : '#0d1117';
    ctx.fillRect(0, 0, W, H);

    // 可读范围扫描格（辅助提示）
    if (hints && !tech && grid) {
      const zw = (grid.zone.x1 - grid.zone.x0) / grid.nx * tr.k;
      const zh = (grid.zone.y1 - grid.zone.y0) / grid.ny * tr.k;
      for (const cell of grid.cells) {
        const p = tr.pt(cell.c);
        ctx.fillStyle = cell.cls === 'ok' ? 'rgba(87,171,90,0.32)'
          : cell.cls === 'leak' ? 'rgba(229,83,75,0.32)' : 'rgba(139,148,158,0.08)';
        ctx.fillRect(p.x - zw / 2, p.y - zh / 2, zw, zh);
      }
    }

    const sc = state.scene;
    const line = (pts, color, width, dash) => {
      ctx.strokeStyle = color; ctx.lineWidth = width || 1;
      ctx.setLineDash(dash || []);
      ctx.beginPath();
      pts.forEach((p, i) => { const q = tr.pt(p); i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y); });
      ctx.stroke(); ctx.setLineDash([]);
    };
    const rect = (r, color, dash, fill) => {
      const a = tr.pt({ x: r.x0, y: r.y0 }), b = tr.pt({ x: r.x1, y: r.y1 });
      if (fill) { ctx.fillStyle = fill; ctx.fillRect(a.x, a.y, b.x - a.x, b.y - a.y); }
      ctx.strokeStyle = color; ctx.lineWidth = 1; ctx.setLineDash(dash || []);
      ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y); ctx.setLineDash([]);
    };
    const text = (str, p, color, size) => {
      const q = tr.pt(p);
      ctx.fillStyle = color || dim;
      ctx.font = `${size || 11}px sans-serif`;
      ctx.fillText(str, q.x + 4, q.y - 4);
    };

    // 柜体
    rect(sc.cabinet, tech ? '#111' : C.line);
    text('窥视柜', { x: sc.cabinet.x0, y: sc.cabinet.y0 }, dim);

    // 厚玻璃（技术插图模式用斜线填充）
    const slab = sc.slab;
    if (tech) {
      const a = tr.pt({ x: slab.x0, y: slab.y0 }), b = tr.pt({ x: slab.x1, y: slab.y1 });
      ctx.save();
      ctx.beginPath(); ctx.rect(a.x, a.y, b.x - a.x, b.y - a.y); ctx.clip();
      ctx.strokeStyle = '#111'; ctx.lineWidth = 0.5;
      for (let x = a.x - (b.y - a.y); x < b.x; x += 6) {
        ctx.beginPath(); ctx.moveTo(x, b.y); ctx.lineTo(x + (b.y - a.y), a.y); ctx.stroke();
      }
      ctx.restore();
      rect(slab, '#111');
    } else {
      rect(slab, '#6cf', [], C.glass);
    }
    text(`厚玻璃 ${material().name} n=${material().n}`, { x: slab.x0, y: slab.y0 - 4 }, tech ? '#111' : '#6cf');

    // 活动区（镜座行程与眼位区）
    if (hints) {
      rect(sc.lens.zone, tech ? '#111' : C.line, [4, 4]);
      rect(sc.frontEye.zone, tech ? '#111' : C.front, [4, 4]);
      rect(sc.sideEye.zone, tech ? '#111' : C.side, [4, 4]);
      if (!tech) {
        text('镜座行程', { x: sc.lens.zone.x0, y: sc.lens.zone.y0 }, dim);
        text('前排眼位区', { x: sc.frontEye.zone.x0, y: sc.frontEye.zone.y0 }, C.front);
        text('侧席眼位区', { x: sc.sideEye.zone.x0, y: sc.sideEye.zone.y0 }, C.side);
      }
    }

    // 表冠（滚花圆）
    const crown = (c, r, color, dash) => {
      const q = tr.pt(c), rk = r * tr.k;
      ctx.strokeStyle = color; ctx.lineWidth = 1.6; ctx.setLineDash(dash || []);
      ctx.beginPath(); ctx.arc(q.x, q.y, rk, 0, Math.PI * 2); ctx.stroke();
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(q.x + Math.cos(a) * rk, q.y + Math.sin(a) * rk);
        ctx.lineTo(q.x + Math.cos(a) * (rk + 3), q.y + Math.sin(a) * (rk + 3));
        ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.fillStyle = color;
      ctx.beginPath(); ctx.arc(q.x, q.y, 1.6, 0, Math.PI * 2); ctx.fill();
    };
    crown(sc.crowns.A.c, sc.crowns.A.r, ink);
    crown(sc.crowns.B.c, sc.crowns.B.r, ink);
    crown(sc.crowns.R.c, sc.crowns.R.r, tech ? '#111' : '#9aa4af', [5, 4]);
    text('表冠A', sc.crowns.A.c, dim);
    text('表冠B（玻后）', { x: sc.crowns.B.c.x, y: sc.crowns.B.c.y + sc.crowns.B.r + 8 }, dim);
    text('参照R·不参与选择', { x: sc.crowns.R.c.x - 10, y: sc.crowns.R.c.y + sc.crowns.R.r + 8 }, tech ? '#111' : '#9aa4af');

    // 钢印与借展标签
    if (hints) {
      const sp = tr.pt(sc.crowns.B.c);
      ctx.strokeStyle = tech ? '#111' : C.bad; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(sp.x - 4, sp.y); ctx.lineTo(sp.x + 4, sp.y); ctx.stroke();
      text(`钢印 ${sc.stamp.text} h=${sc.stamp.h}mm`, { x: sc.crowns.B.c.x + 8, y: sc.crowns.B.c.y - 8 }, tech ? '#111' : C.bad);
    }
    const lp = O.labelPos(sc);
    {
      const q = tr.pt(lp);
      ctx.fillStyle = tech ? '#fff' : 'rgba(240,147,43,0.2)';
      ctx.strokeStyle = tech ? '#111' : C.side; ctx.lineWidth = 1;
      ctx.fillRect(q.x, q.y - 4 * tr.k, 10 * tr.k, 8 * tr.k);
      ctx.strokeRect(q.x, q.y - 4 * tr.k, 10 * tr.k, 8 * tr.k);
      if (hints) text(`借展标签 ${sc.label.text}`, { x: lp.x + 12, y: lp.y }, tech ? '#111' : C.side);
    }

    // 实际视线（折射折线）
    if (hints && ev) {
      line(ev.frontPath.pts, tech ? '#111' : C.front, 1.6);
      line(ev.sidePath.pts, tech ? '#111' : C.side, 1.6);
      if (ev.sideStampPath.hitSlab || profile().stampFrontOnly) {
        line(ev.sideStampPath.pts, tech ? '#555' : 'rgba(240,147,43,0.35)', 1, [3, 3]);
      }
      // 表观位置鬼影
      const g = tr.pt(ev.apparent.B);
      ctx.strokeStyle = tech ? '#111' : C.front; ctx.setLineDash([3, 3]); ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(g.x, g.y, sc.crowns.B.r * tr.k, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
      text('B 表观位置', { x: ev.apparent.B.x + sc.crowns.B.r, y: ev.apparent.B.y }, tech ? '#111' : C.front);
    }

    // 镜座（每柜唯一）
    {
      const q = tr.pt(sc.lens.c), rk = sc.lens.r * tr.k;
      const servColor = ev && ev.service === 'front' ? C.front : ev && ev.service === 'side' ? C.side : ink;
      ctx.strokeStyle = tech ? '#111' : servColor; ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.arc(q.x, q.y, rk, 0, Math.PI * 2); ctx.stroke();
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(q.x - rk - 4, q.y); ctx.lineTo(q.x + rk + 4, q.y);
      ctx.moveTo(q.x, q.y - rk - 4); ctx.lineTo(q.x, q.y + rk + 4); ctx.stroke();
      if (ev && ev.contention && !tech) {
        ctx.strokeStyle = C.bad; ctx.setLineDash([3, 3]);
        ctx.beginPath(); ctx.arc(q.x, q.y, rk + 5, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([]);
      }
      text(`镜座 f=${sc.lens.f}`, { x: sc.lens.c.x + sc.lens.r + 4, y: sc.lens.c.y }, tech ? '#111' : servColor);
    }

    // 眼点
    const eye = (p, color, name) => {
      const q = tr.pt(p);
      ctx.fillStyle = color;
      ctx.beginPath(); ctx.arc(q.x, q.y, 7, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = tech ? '#fff' : '#0d1117';
      ctx.beginPath(); ctx.arc(q.x, q.y, 2.6, 0, Math.PI * 2); ctx.fill();
      if (hints) text(name, { x: p.x + 10, y: p.y }, color);
    };
    eye(sc.frontEye.p, tech ? '#111' : C.front, '前排眼点');
    eye(sc.sideEye.p, tech ? '#111' : C.side, '侧席眼点');

    // 图注与读数
    if (tech) {
      ctx.fillStyle = '#111'; ctx.font = '13px serif';
      ctx.fillText('图1  折射窥视柜俯视技术插图', 14, H - 12);
    } else if (hints && ev) {
      ctx.fillStyle = C.dim; ctx.font = '11px sans-serif';
      ctx.fillText(`钢印θ ${(ev.stamp.theta * 1000).toFixed(1)} mrad · 泄露角 ${ev.label.leakAngleDeg.toFixed(1)}° · θB/θR ${ev.ref.ratio.toFixed(3)}`, 14, H - 12);
    }
  }

  // ---------- 实见图 ----------
  function drawView(canvas, eyeP, kind) {
    const ctx = canvas.getContext('2d');
    const W = canvas.width, H = canvas.height;
    const fov = (40 * Math.PI) / 180;
    const cab = state.scene.cabinet;
    const center = { x: (cab.x0 + cab.x1) / 2, y: (cab.y0 + cab.y1) / 2 };
    const fwd = O.norm(O.sub(center, eyeP));
    const bearing = (p) => {
      const to = O.norm(O.sub(p, eyeP));
      return Math.atan2(fwd.x * to.y - fwd.y * to.x, fwd.x * to.x + fwd.y * to.y);
    };
    const X = (b) => W / 2 + (b / fov) * (W / 2);
    const SZ = (ang) => (ang / fov) * (W / 2);

    const grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, '#101722'); grad.addColorStop(1, '#0a0e14');
    ctx.fillStyle = grad; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = '#1d2632'; ctx.beginPath(); ctx.moveTo(0, H * 0.72); ctx.lineTo(W, H * 0.72); ctx.stroke();

    if (state.hints) {
      ctx.fillStyle = '#445'; ctx.font = '9px sans-serif'; ctx.textAlign = 'center';
      for (let d = -30; d <= 30; d += 10) {
        const x = X((d * Math.PI) / 180);
        ctx.beginPath(); ctx.moveTo(x, H - 14); ctx.lineTo(x, H - 10); ctx.strokeStyle = '#445'; ctx.stroke();
        ctx.fillText(`${d}°`, x, H - 3);
      }
      ctx.textAlign = 'left';
    }

    const sc = state.scene;
    const drawBall = (pos, r, color, ghost, tag) => {
      const d = O.dist(eyeP, pos);
      const b = bearing(pos), x = X(b), rad = SZ(Math.atan(r / d));
      if (x < -rad || x > W + rad) return;
      ctx.save();
      if (ghost) ctx.globalAlpha = 0.85;
      ctx.strokeStyle = color; ctx.lineWidth = 2;
      ctx.setLineDash(ghost ? [4, 3] : []);
      ctx.beginPath(); ctx.arc(x, H * 0.55, rad, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(x + Math.cos(a) * rad, H * 0.55 + Math.sin(a) * rad);
        ctx.lineTo(x + Math.cos(a) * (rad + 3), H * 0.55 + Math.sin(a) * (rad + 3));
        ctx.stroke();
      }
      ctx.restore();
      if (tag && state.hints) {
        ctx.fillStyle = color; ctx.font = '10px sans-serif'; ctx.textAlign = 'center';
        ctx.fillText(tag, x, H * 0.55 + rad + 13); ctx.textAlign = 'left';
      }
      return { x, rad };
    };

    const appB = kind === 'front' ? ev.apparent.B : O.apparentFrom(sc.crowns.B.c, eyeP, slabN());
    drawBall(sc.crowns.A.c, sc.crowns.A.r, '#8b949e', false, 'A');
    const bPos = drawBall(appB, sc.crowns.B.r, '#6cf', true, 'B（厚玻璃后）');
    drawBall(sc.crowns.R.c, sc.crowns.R.r, '#666', true, '参照R');

    if (kind === 'front') {
      // 钢印：可辨则在镜中像内清晰显示，否则只是一点
      if (bPos) {
        if (ev.stamp.ok && ev.fHit.hit) {
          ctx.strokeStyle = C.front; ctx.lineWidth = 1.6;
          ctx.beginPath(); ctx.arc(bPos.x, H * 0.55, 30, 0, Math.PI * 2); ctx.stroke();
          ctx.fillStyle = '#eaf6ff'; ctx.font = 'bold 15px monospace'; ctx.textAlign = 'center';
          ctx.fillText(sc.stamp.text, bPos.x, H * 0.55 + 5); ctx.textAlign = 'left';
          if (state.hints) { ctx.fillStyle = C.front; ctx.font = '10px sans-serif'; ctx.fillText('镜中像·可辨', bPos.x - 26, H * 0.55 - 36); }
        } else {
          ctx.fillStyle = ev.fHit.hit ? '#888' : '#555';
          ctx.beginPath(); ctx.arc(bPos.x, H * 0.55, 2, 0, Math.PI * 2); ctx.fill();
          if (state.hints && ev.fHit.hit) { ctx.fillStyle = '#888'; ctx.font = '10px sans-serif'; ctx.fillText('失焦', bPos.x + 6, H * 0.55); }
        }
      }
    } else {
      // 借展标签：可见才画；被镜口放大可读 → 泄露
      if (ev.label.visible) {
        const lp = ev.apparent.label;
        const b = bearing(lp), x = X(b);
        if (ev.label.leak) {
          ctx.strokeStyle = C.bad; ctx.lineWidth = 1.6;
          ctx.strokeRect(x - 34, H * 0.42 - 12, 68, 24);
          ctx.fillStyle = '#ffe9e7'; ctx.font = 'bold 12px sans-serif'; ctx.textAlign = 'center';
          ctx.fillText(sc.label.text, x, H * 0.42 + 4); ctx.textAlign = 'left';
          if (state.hints) { ctx.fillStyle = C.bad; ctx.font = '10px sans-serif'; ctx.fillText(`泄露 ${ev.label.leakAngleDeg.toFixed(1)}°`, x - 30, H * 0.42 - 18); }
        } else {
          ctx.fillStyle = 'rgba(240,147,43,0.5)';
          ctx.fillRect(x - 3, H * 0.42 - 2, 6, 4);
        }
      }
    }

    // 服务指示
    const served = ev.service === kind;
    ctx.fillStyle = served ? (kind === 'front' ? C.front : C.side) : '#556';
    ctx.font = '11px sans-serif';
    ctx.fillText(served ? '● 镜座服务本席' : '○ 镜座未服务本席', 8, 16);
    if (ev.contention) { ctx.fillStyle = C.bad; ctx.fillText('争用中', W - 52, 16); }
  }

  // ---------- 读数面板 ----------
  function drawReadouts() {
    const mrad = (t) => (t * 1000).toFixed(1);
    const servName = { front: '前排', side: '侧席', null: '无' }[String(ev.service)] || '无';
    const stampState = ev.stamp.ok ? `<span class="v-ok">可辨</span>` : `<span class="v-bad">${ev.stamp.mode === 'defocus' ? '失焦' : '不可辨'}</span>`;
    const leakState = ev.label.leak ? `<span class="v-bad">泄露！</span>` : `<span class="v-ok">无泄露</span>`;
    const verdict = ev.violations.length
      ? `<span class="v-bad">违规：${ev.violations.join('、')}</span>` : `<span class="v-ok">合规</span>`;
    $('readouts').innerHTML = `
      <div><span class="k">镜座服务：</span>${servName}${ev.contention ? ' <span class="v-warn">（争用）</span>' : ''}</div>
      <div><span class="k">当班许可：</span>${profile().name}</div>
      <div><span class="k">钢印张角：</span>${mrad(ev.stamp.theta)} mrad ${stampState}</div>
      <div><span class="k">借展标签：</span>${leakState}（${ev.label.leakAngleDeg.toFixed(1)}°）</div>
      <div><span class="k">判定：</span>${verdict}</div>
      <div><span class="k">参照对照：</span>θB ${mrad(ev.ref.thetaB)} / θR ${mrad(ev.ref.thetaR)}</div>
      <div><span class="k">材料档案：</span>${material().name} n=${material().n} t=${state.scene.slab.y1 - state.scene.slab.y0}mm</div>
      <div><span class="k">保留可读范围：</span>${rangeText()}</div>`;
  }

  // 当前镜座高度处的安全可读 x 区间（保留范围）
  function rangeText() {
    if (!grid) return '—';
    const z = grid.zone;
    const y = state.scene.lens.c.y;
    const iy = Math.floor(((y - z.y0) / (z.y1 - z.y0)) * grid.ny);
    if (iy < 0 || iy >= grid.ny) return '—';
    const xs = [];
    for (let ix = 0; ix < grid.nx; ix++) {
      if (grid.cells[iy * grid.nx + ix].cls === 'ok') xs.push(grid.cells[iy * grid.nx + ix].c.x);
    }
    if (!xs.length) return '本高度无安全位';
    return `x ∈ [${xs[0].toFixed(0)}, ${xs[xs.length - 1].toFixed(0)}] mm`;
  }

  // ---------- 渲染总入口 ----------
  function draw() {
    recompute();
    drawPlan(plan.getContext('2d'), baseTr, { hints: state.hints, tech: state.tech, w: plan.width, h: plan.height });
    drawView($('viewFront'), state.scene.frontEye.p, 'front');
    drawView($('viewSide'), state.scene.sideEye.p, 'side');
    drawReadouts();
  }

  // ---------- 局部放大镜（原入口） ----------
  const mag = $('magnifier'), magAudit = $('magAudit'), planWrap = $('planWrap');
  const MAG_Z = 3;
  function drawMagnifier(cx, cy) {
    const center = s2w(cx, cy);
    const mctx = mag.getContext('2d');
    const tr = {
      k: VIEW.k * MAG_Z,
      pt: (p) => ({ x: (p.x - center.x) * VIEW.k * MAG_Z + mag.width / 2, y: (p.y - center.y) * VIEW.k * MAG_Z + mag.height / 2 }),
    };
    mctx.save();
    mctx.beginPath(); mctx.arc(mag.width / 2, mag.height / 2, mag.width / 2 - 2, 0, Math.PI * 2); mctx.clip();
    drawPlan(mctx, tr, { hints: state.magHints, tech: state.tech, w: mag.width, h: mag.height });
    mctx.restore();
    magAudit.textContent = `材料：${material().name} n=${material().n} · t=${state.scene.slab.y1 - state.scene.slab.y0}mm · 原入口`;
  }
  function placeMagnifier(cx, cy) {
    const wrap = planWrap.getBoundingClientRect();
    const x = Math.min(Math.max(cx + 24, 0), wrap.width - mag.width);
    const y = Math.min(Math.max(cy + 24, 0), wrap.height - mag.height - 18);
    mag.style.left = `${x}px`; mag.style.top = `${y}px`;
    magAudit.style.left = `${x}px`; magAudit.style.top = `${y + mag.height + 2}px`;
  }

  // ---------- 交互 ----------
  let drag = null;
  const planPos = (e) => {
    const r = plan.getBoundingClientRect();
    return { sx: e.clientX - r.left, sy: e.clientY - r.top };
  };
  plan.addEventListener('pointerdown', (e) => {
    const { sx, sy } = planPos(e);
    const w = s2w(sx, sy);
    const sc = state.scene;
    if (O.dist(w, sc.lens.c) <= sc.lens.r + 6) drag = 'lens';
    else if (O.dist(w, sc.frontEye.p) <= 12) drag = 'front';
    else if (O.dist(w, sc.sideEye.p) <= 12) drag = 'side';
    if (drag) plan.setPointerCapture(e.pointerId);
  });
  plan.addEventListener('pointermove', (e) => {
    const { sx, sy } = planPos(e);
    if (state.magOn) {
      mag.classList.remove('hidden'); magAudit.classList.remove('hidden');
      placeMagnifier(sx, sy); drawMagnifier(sx, sy);
    } else {
      mag.classList.add('hidden'); magAudit.classList.add('hidden');
    }
    if (!drag) return;
    const w = s2w(sx, sy);
    const sc = state.scene;
    if (drag === 'lens') sc.lens.c = O.clampZone(w, sc.lens.zone);
    else if (drag === 'front') { sc.frontEye.p = O.clampZone(w, sc.frontEye.zone); gridDirty = true; }
    else if (drag === 'side') { sc.sideEye.p = O.clampZone(w, sc.sideEye.zone); gridDirty = true; }
    draw(); save();
  });
  plan.addEventListener('pointerup', () => { drag = null; });

  // ---------- 截取与结算 ----------
  $('btnSnap').addEventListener('click', () => {
    state.staged = {
      front: $('viewFront').toDataURL('image/png'),
      side: $('viewSide').toDataURL('image/png'),
      m: {
        theta: ev.stamp.theta, ok: ev.stamp.ok,
        leak: ev.label.leak, angle: ev.label.leakAngleDeg,
      },
    };
    const m = state.staged.m;
    $('stageInfo').innerHTML =
      `钢印可辨处 θ=<b>${(m.theta * 1000).toFixed(1)}</b> mrad（${m.ok ? '可辨' : '不可辨'}）` +
      ` · 标签泄露角 <b>${m.angle.toFixed(1)}°</b>（${m.leak ? '泄露' : '无泄露'}）`;
    $('btnSettle').disabled = false;
  });

  $('btnSettle').addEventListener('click', () => {
    if (!state.staged) return;
    const rec = {
      ts: new Date().toLocaleString('zh-CN', { hour12: false }),
      profile: profile().name,
      material: material().name,
      lens: { x: +state.scene.lens.c.x.toFixed(1), y: +state.scene.lens.c.y.toFixed(1) },
      service: { front: '前排', side: '侧席' }[ev.service] || '无',
      contention: ev.contention,
      stampTheta: +(ev.stamp.theta * 1000).toFixed(2),
      stampOk: ev.stamp.ok,
      leak: ev.label.leak,
      leakAngle: +ev.label.leakAngleDeg.toFixed(1),
      violations: ev.violations,
      verdict: ev.verdict,
      thetaB: +(ev.ref.thetaB * 1000).toFixed(2),
      thetaR: +(ev.ref.thetaR * 1000).toFixed(2),
      ratio: +ev.ref.ratio.toFixed(3),
      imgs: state.staged ? { front: state.staged.front, side: state.staged.side } : null,
    };
    state.log.unshift(rec);
    state.log = state.log.slice(0, 50);
    state.staged = null;
    $('btnSettle').disabled = true;
    $('stageInfo').textContent = '已结算，等待下一次截取';
    save(); renderLog();
  });

  function renderLog() {
    const tb = $('logTable').querySelector('tbody');
    tb.innerHTML = '';
    for (const r of state.log) {
      const tr = document.createElement('tr');
      const vio = r.violations && r.violations.length ? ` title="${r.violations.join('、')}"` : '';
      tr.innerHTML =
        `<td>${r.ts}</td><td>${r.profile}</td><td>${r.material}</td>` +
        `<td>(${r.lens.x}, ${r.lens.y})</td><td>${r.service}${r.contention ? '·争用' : ''}</td>` +
        `<td>${r.stampTheta}${r.stampOk ? ' ✓' : ''}</td>` +
        `<td>${r.leakAngle}°${r.leak ? ' 泄露' : ''}</td>` +
        `<td>${r.thetaB}/${r.thetaR}</td>` +
        `<td class="${r.verdict === '合规' ? 'ok' : 'bad'}"${vio}>${r.verdict}</td>` +
        `<td>${r.imgs ? `<img src="${r.imgs.front}" alt="前排实见"><img src="${r.imgs.side}" alt="侧席实见">` : ''}</td>`;
      tb.appendChild(tr);
    }
  }

  $('btnExport').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(state.log, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `窥视柜结算日志_${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  });
  $('btnClear').addEventListener('click', () => {
    if (!confirm('清空全部结算日志？')) return;
    state.log = []; save(); renderLog();
  });

  // ---------- 开关 ----------
  const toggleBtn = (btn, on) => btn.classList.toggle('active', on);
  $('btnMag').addEventListener('click', () => {
    state.magOn = !state.magOn; toggleBtn($('btnMag'), state.magOn);
    if (!state.magOn) { mag.classList.add('hidden'); magAudit.classList.add('hidden'); }
  });
  $('btnTech').addEventListener('click', () => {
    state.tech = !state.tech; toggleBtn($('btnTech'), state.tech); draw();
  });
  $('hints').addEventListener('change', (e) => { state.hints = e.target.checked; draw(); save(); });
  $('magHints').addEventListener('change', (e) => { state.magHints = e.target.checked; save(); });
  $('btnReset').addEventListener('click', () => {
    const log = state.log;
    state = defaults();
    state.log = log;
    $('hints').checked = state.hints; $('magHints').checked = state.magHints;
    $('profile').value = state.profileId; $('material').value = state.scene.slab.material;
    toggleBtn($('btnMag'), false); toggleBtn($('btnTech'), false);
    mag.classList.add('hidden'); magAudit.classList.add('hidden');
    gridDirty = true; draw(); save();
  });
  window.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'SELECT' || e.target.tagName === 'INPUT') return;
    const k = e.key.toLowerCase();
    if (k === 'm') $('btnMag').click();
    else if (k === 't') $('btnTech').click();
    else if (k === 'h') { $('hints').checked = !$('hints').checked; $('hints').dispatchEvent(new Event('change')); }
  });

  // ---------- 初始化 ----------
  load();
  const selP = $('profile'), selM = $('material');
  for (const p of Object.values(O.PROFILES)) selP.add(new Option(p.name, p.id));
  for (const m of Object.values(O.MATERIALS)) selM.add(new Option(`${m.name} n=${m.n}`, m.id));
  selP.value = state.profileId;
  selM.value = state.scene.slab.material;
  selP.addEventListener('change', () => { state.profileId = selP.value; gridDirty = true; draw(); save(); });
  selM.addEventListener('change', () => { state.scene.slab.material = selM.value; gridDirty = true; draw(); save(); });
  $('hints').checked = state.hints;
  $('magHints').checked = state.magHints;
  draw();
  renderLog();
})();
