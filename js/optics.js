/* 折射窥视柜 · 光学模型（纯函数，浏览器与 Node 共用）
 * 坐标系：俯视平面图，x 沿席位方向，y 向柜内深处，单位 mm。
 * 视线一律用 connectPath 求真实折射折线（费马路径），不用直线近似。
 */
(function (root, factory) {
  const M = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = M;
  else root.Optics = M;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---------- 向量 ----------
  const add = (a, b) => ({ x: a.x + b.x, y: a.y + b.y });
  const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y });
  const scale = (a, s) => ({ x: a.x * s, y: a.y * s });
  const dot = (a, b) => a.x * b.x + a.y * b.y;
  const len = (a) => Math.hypot(a.x, a.y);
  const norm = (a) => { const l = len(a) || 1; return { x: a.x / l, y: a.y / l }; };
  const dist = (a, b) => len(sub(a, b));

  // ---------- 材料与班次 ----------
  const MATERIALS = {
    k9:     { id: 'k9',     name: 'K9 冕牌玻璃', n: 1.5168 },
    quartz: { id: 'quartz', name: '熔石英',      n: 1.4585 },
    flint:  { id: 'flint',  name: '重火石玻璃',  n: 1.6200 },
  };

  // 换班 = 换借展方，许可随之改变
  const PROFILES = {
    chen: { id: 'chen', name: '借展方·辰', labelAllowed: true,  sideServable: true,  stampFrontOnly: false },
    wu:   { id: 'wu',   name: '借展方·午', labelAllowed: false, sideServable: true,  stampFrontOnly: false },
    xu:   { id: 'xu',   name: '借展方·戌', labelAllowed: false, sideServable: false, stampFrontOnly: true  },
  };

  // ---------- 场景默认值 ----------
  const SCENE = {
    cabinet: { x0: -180, y0: 0, x1: 340, y1: 240 },
    slab: { x0: -60, x1: 140, y0: 90, y1: 130, material: 'k9' }, // 厚玻璃
    crowns: {
      A: { c: { x: -64, y: 156 }, r: 23 },   // 空气中的表冠（缩小实物，正面看与 B 等大）
      B: { c: { x: 40, y: 210 }, r: 26 },    // 厚玻璃后的表冠，钢印在此
      R: { c: { x: 210, y: 196 }, r: 26 },   // 参照件：不参与选择，仅作对照
    },
    stamp: { text: 'ST-19', h: 1.6 },        // 钢印字高 mm
    label: { text: '借展 NO.7', h: 2.0 },    // 借展标签，贴在 A 的 +x 侧
    lens: {
      c: { x: 38, y: 60 }, r: 14, f: 90,     // 每柜唯一可移动镜座
      zone: { x0: -160, x1: 180, y0: 20, y1: 150 },
    },
    frontEye: { p: { x: 0, y: -200 },   zone: { x0: -160, x1: 160, y0: -260, y1: -140 } },
    sideEye:  { p: { x: 260, y: 60 },   zone: { x0: 230, x1: 330, y0: 40,  y1: 160 } },
    thetaMin: 0.006,                          // 儿童可辨最小张角 rad
  };

  const clampZone = (p, z) => ({
    x: Math.min(z.x1, Math.max(z.x0, p.x)),
    y: Math.min(z.y1, Math.max(z.y0, p.y)),
  });

  const labelPos = (scene) => {
    const A = scene.crowns.A;
    return { x: A.c.x + A.r + 4, y: A.c.y };
  };

  // ---------- 折射 ----------
  // d 为入射单位方向，n 为界面法线（函数内部统一翻转到与 d 反向）
  function refract(d, n, n1, n2) {
    const nn = dot(d, n) > 0 ? scale(n, -1) : n;
    const cosI = -dot(d, nn);
    const eta = n1 / n2;
    const sinT2 = eta * eta * (1 - cosI * cosI);
    if (sinT2 > 1) return null; // 全反射
    const cosT = Math.sqrt(1 - sinT2);
    return norm(add(scale(d, eta), scale(nn, eta * cosI - cosT)));
  }

  // 射线与轴对齐矩形求交（无限射线），返回进入/离开参数与法线
  function rayRect(P, d, rect) {
    let t0 = -Infinity, t1 = Infinity, nEnter = null, nExit = null;
    const axes = [
      { lo: rect.x0, hi: rect.x1, p: P.x, v: d.x, nLo: { x: -1, y: 0 }, nHi: { x: 1, y: 0 } },
      { lo: rect.y0, hi: rect.y1, p: P.y, v: d.y, nLo: { x: 0, y: -1 }, nHi: { x: 0, y: 1 } },
    ];
    for (const a of axes) {
      if (Math.abs(a.v) < 1e-12) {
        if (a.p < a.lo || a.p > a.hi) return null;
        continue;
      }
      let tA = (a.lo - a.p) / a.v, tB = (a.hi - a.p) / a.v;
      let nA = a.nLo, nB = a.nHi;
      if (tA > tB) { [tA, tB] = [tB, tA]; [nA, nB] = [nB, nA]; }
      if (tA > t0) { t0 = tA; nEnter = nA; }
      if (tB < t1) { t1 = tB; nExit = nB; }
    }
    if (t0 >= t1 || t1 <= 0) return null;
    return { tEnter: Math.max(t0, 0), tExit: t1, enterNormal: nEnter, exitNormal: nExit };
  }

  const inRect = (p, r) => p.x > r.x0 && p.x < r.x1 && p.y > r.y0 && p.y < r.y1;

  // 真实折射折线：从 P 到 Q，若直线穿过厚玻璃则解算费马路径。
  // 在入射面上做一维求根，使出射光线恰好落到 Q。
  function connectPath(P, Q, slab) {
    const straight = [P, Q];
    if (!slab) return { pts: straight, hitSlab: false };
    const d = sub(Q, P);
    const hit = rayRect(P, d, slab);
    if (!hit || hit.tEnter >= 1) return { pts: straight, hitSlab: false };
    if (inRect(P, slab) || inRect(Q, slab)) return { pts: straight, hitSlab: false };

    const n = slab.n;
    // 入射面上的一点：用法线确定入射面，参数 u ∈ [0,1] 沿面扫描
    const en = hit.enterNormal;
    const face = en.x !== 0
      ? { fixed: en.x > 0 ? slab.x1 : slab.x0, axis: 'y', lo: slab.y0, hi: slab.y1 }
      : { fixed: en.y > 0 ? slab.y1 : slab.y0, axis: 'x', lo: slab.x0, hi: slab.x1 };
    const facePoint = (u) => face.axis === 'x'
      ? { x: face.lo + u * (face.hi - face.lo), y: face.fixed }
      : { x: face.fixed, y: face.lo + u * (face.hi - face.lo) };

    // 给定入射点，追迹并返回出射光线相对 Q 的偏差（带符号）
    function miss(u) {
      const Pe = facePoint(u);
      const dIn = refract(norm(sub(Pe, P)), en, 1, n);
      if (!dIn) return null;
      const out = rayRect(Pe, dIn, slab);
      if (!out || out.tExit <= 1e-9) return null;
      const Px = add(Pe, scale(dIn, out.tExit));
      const dOut = refract(dIn, out.exitNormal, n, 1);
      if (!dOut) return null; // 全反射
      // Q 到出射光线的有向距离（沿出射法向分量）
      const w = sub(Q, Px);
      const perp = { x: -dOut.y, y: dOut.x };
      return { err: dot(w, perp), Pe, Px, dOut };
    }

    // 扫描找变号区间，再二分
    const N = 60;
    let prev = null, bracket = null;
    for (let i = 0; i <= N; i++) {
      const u = i / N;
      const m = miss(u);
      if (!m) { prev = null; continue; }
      if (prev && prev.m.err * m.err <= 0) { bracket = [prev.u, u]; break; }
      prev = { u, m };
    }
    if (!bracket) return { pts: straight, hitSlab: false }; // 无可行折射路径，按直线处理
    let [a, b] = bracket, ma = miss(a);
    for (let i = 0; i < 60; i++) {
      const mid = (a + b) / 2, mm = miss(mid);
      if (!mm) break;
      if (ma.err * mm.err <= 0) b = mid; else { a = mid; ma = mm; }
    }
    const sol = miss((a + b) / 2);
    if (!sol) return { pts: straight, hitSlab: false };
    return { pts: [P, sol.Pe, sol.Px, Q], hitSlab: true, entryNormal: en };
  }

  // 表观位置：从 T 向眼点瞳孔两端追迹，出射光线反向延长求交
  function apparentFrom(T, E, slab) {
    if (!slab) return T;
    const dir = norm(sub(E, T));
    const perp = { x: -dir.y, y: dir.x };
    const eps = 1.5;
    const p1 = connectPath(T, add(E, scale(perp, eps)), slab);
    const p2 = connectPath(T, add(E, scale(perp, -eps)), slab);
    if (!p1.hitSlab || !p2.hitSlab) return paraxial(T, E, slab);
    const s1 = lastSeg(p1.pts), s2 = lastSeg(p2.pts);
    const X = lineX(s1.a, s1.b, s2.a, s2.b);
    return X || paraxial(T, E, slab);
  }

  function lastSeg(pts) { return { a: pts[pts.length - 2], b: pts[pts.length - 1] }; }

  function lineX(a, b, c, d) {
    const r = sub(b, a), s = sub(d, c);
    const den = r.x * s.y - r.y * s.x;
    if (Math.abs(den) < 1e-12) return null;
    const t = ((c.x - a.x) * s.y - (c.y - a.y) * s.x) / den;
    return add(a, scale(r, t));
  }

  // 旁轴近似：表观深度移近 t(1-1/n)
  function paraxial(T, E, slab) {
    const path = connectPath(T, E, slab);
    if (!path.hitSlab) return T;
    const t = slab.y1 - slab.y0;
    const shift = t * (1 - 1 / slab.n);
    const n = path.entryNormal || { x: 0, y: -1 };
    return add(T, scale(n, shift)); // 法线指向眼侧，即表观位置向眼移近
  }

  // ---------- 镜座服务判定 ----------
  function distPointSeg(c, a, b) {
    const ab = sub(b, a);
    const t = Math.max(0, Math.min(1, dot(sub(c, a), ab) / (dot(ab, ab) || 1)));
    return dist(c, add(a, scale(ab, t)));
  }

  function pathLensHit(pts, lens) {
    let min = Infinity;
    for (let i = 0; i + 1 < pts.length; i++) {
      min = Math.min(min, distPointSeg(lens.c, pts[i], pts[i + 1]));
    }
    return { hit: min <= lens.r, minDist: min };
  }

  // 简单放大镜：物距 s < f 成正立放大虚像；s ≥ f 失焦
  function lensTheta(h, s, de, f, thetaMin) {
    if (s >= f) return { theta: 0, mode: 'defocus', ok: false, m: 0 };
    const si = Math.abs(1 / (1 / f - 1 / s)); // 虚像距取正
    const m = si / s;
    const theta = (h * m) / (si + de);
    return { theta, mode: 'magnified', ok: theta >= thetaMin, m };
  }

  function segCircleHit(a, b, c, r) {
    return distPointSeg(c, a, b) < r;
  }

  function occluded(pts, crowns, ignoreKey) {
    for (const [k, cr] of Object.entries(crowns)) {
      if (k === ignoreKey) continue;
      for (let i = 0; i + 1 < pts.length; i++) {
        if (segCircleHit(pts[i], pts[i + 1], cr.c, cr.r)) return k;
      }
    }
    return null;
  }

  // ---------- 总评估：给定场景与班次，返回全部结论 ----------
  function evaluate(scene, profile) {
    const slab = { ...scene.slab, n: MATERIALS[scene.slab.material].n };
    const lens = scene.lens;
    const stampP = scene.crowns.B.c;
    const labelP = labelPos(scene);
    const thMin = scene.thetaMin;

    // 实际视线（折射折线）
    const frontPath = connectPath(scene.frontEye.p, stampP, slab);       // 前排→钢印
    const sidePath = connectPath(scene.sideEye.p, labelP, slab);         // 侧席→借展标签
    const sideStampPath = connectPath(scene.sideEye.p, stampP, slab);    // 侧席→钢印（越席核查）

    // 镜座服务哪席：看谁的真实视线穿过镜口；都穿过则离光轴近者占优
    const fHit = pathLensHit(frontPath.pts, lens);
    const sHit = pathLensHit(sidePath.pts, lens);
    let service = null, contention = false;
    if (fHit.hit && sHit.hit) {
      contention = true;
      service = fHit.minDist <= sHit.minDist ? 'front' : 'side';
    } else if (fHit.hit) service = 'front';
    else if (sHit.hit) service = 'side';

    // 钢印（前排）：物距取“镜座所见表观位置”，眼距取几何距离
    const appB_lens = apparentFrom(stampP, lens.c, slab);
    const sF = dist(lens.c, appB_lens);
    const deF = dist(lens.c, scene.frontEye.p);
    const appB_eye = apparentFrom(stampP, scene.frontEye.p, slab);
    const nakedF = scene.stamp.h / dist(scene.frontEye.p, appB_eye);
    const stamp = fHit.hit
      ? lensTheta(scene.stamp.h, sF, deF, lens.f, thMin)
      : { theta: nakedF, mode: 'naked', ok: nakedF >= thMin, m: 1 };

    // 借展标签（侧席）：朝向 + 遮挡 + 是否被镜口放大
    const toEye = norm(sub(scene.sideEye.p, labelP));
    const facing = toEye.x > 0.15; // 标签朝 +x
    const blockedBy = occluded(sidePath.pts, scene.crowns, 'A');
    const visible = facing && !blockedBy;
    const appL_lens = apparentFrom(labelP, lens.c, slab);
    const sS = dist(lens.c, appL_lens);
    const deS = dist(lens.c, scene.sideEye.p);
    const appL_eye = apparentFrom(labelP, scene.sideEye.p, slab);
    const nakedS = scene.label.h / dist(scene.sideEye.p, appL_eye);
    const labelRead = sHit.hit
      ? lensTheta(scene.label.h, sS, deS, lens.f, thMin)
      : { theta: nakedS, mode: 'naked', ok: nakedS >= thMin, m: 1 };
    const leak = visible && sHit.hit && labelRead.ok; // 经镜口被放大可读才算泄露

    // 泄露角：靠眼一侧出射段与柜体法线（朝前 -y）的夹角
    const outDir = norm(sub(sidePath.pts[0], sidePath.pts[1])); // 光线射向眼的方向
    const leakAngleDeg = Math.acos(Math.max(-1, Math.min(1, -outDir.y))) * 180 / Math.PI;

    // 侧席越席读钢印（戌班核查）
    const ssHit = pathLensHit(sideStampPath.pts, lens);
    const sSB = dist(lens.c, apparentFrom(stampP, lens.c, slab));
    const sideStamp = ssHit.hit
      ? lensTheta(scene.stamp.h, sSB, deS, lens.f, thMin)
      : { theta: 0, mode: 'none', ok: false, m: 0 };

    // 许可结算
    const violations = [];
    if (leak && !profile.labelAllowed) violations.push('借展标签泄露');
    if (service === 'side' && !profile.sideServable) violations.push('越席服务侧席');
    if (profile.stampFrontOnly && sideStamp.ok) violations.push('钢印越席可读');

    // 参照件对照：B 的表观角直径 / R 的角直径（R 不参与选择，恒定对照）
    const thetaB = (2 * scene.crowns.B.r) / dist(scene.frontEye.p, appB_eye);
    const thetaR = (2 * scene.crowns.R.r) / dist(scene.frontEye.p, scene.crowns.R.c);

    return {
      frontPath, sidePath, sideStampPath,
      service, contention, fHit, sHit,
      stamp, label: { pos: labelP, visible, blockedBy, throughLens: sHit.hit, read: labelRead, leak, leakAngleDeg },
      sideStamp,
      apparent: { B: appB_eye, BfromLens: appB_lens, label: appL_eye },
      violations,
      verdict: violations.length ? '违规' : '合规',
      ref: { thetaB, thetaR, ratio: thetaB / thetaR },
    };
  }

  // ---------- 可读范围扫描：镜座全场分级 ----------
  // ok=钢印可辨且无违规；leak=可辨但违规；no=不可辨
  function scanRange(scene, profile, nx, ny) {
    const z = scene.lens.zone;
    const cells = [];
    for (let iy = 0; iy < ny; iy++) {
      for (let ix = 0; ix < nx; ix++) {
        const c = {
          x: z.x0 + ((ix + 0.5) / nx) * (z.x1 - z.x0),
          y: z.y0 + ((iy + 0.5) / ny) * (z.y1 - z.y0),
        };
        const s = { ...scene, lens: { ...scene.lens, c } };
        const ev = evaluate(s, profile);
        let cls = 'no';
        if (ev.stamp.ok) cls = ev.violations.length ? 'leak' : 'ok';
        cells.push({ c, cls });
      }
    }
    return { cells, nx, ny, zone: z };
  }

  return {
    MATERIALS, PROFILES, SCENE,
    add, sub, scale, dot, len, norm, dist, clampZone, labelPos,
    refract, rayRect, connectPath, apparentFrom,
    distPointSeg, pathLensHit, lensTheta, evaluate, scanRange,
  };
});
