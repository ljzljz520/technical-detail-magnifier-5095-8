/* 折射窥视柜 · 光学模型单元测试（node test/optics.test.js） */
'use strict';
const assert = require('node:assert');
const O = require('../js/optics.js');

const { SCENE, MATERIALS, PROFILES } = O;
const slab = { ...SCENE.slab, n: MATERIALS.k9.n };
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b} (tol ${tol})`);

// 1. 正入射方向不变
{
  const d = O.refract({ x: 0, y: 1 }, { x: 0, y: -1 }, 1, 1.5168);
  near(d.x, 0, 1e-12, '正入射 x 分量');
  near(d.y, 1, 1e-12, '正入射 y 分量');
}

// 2. 平板玻璃：出射光与入射光平行，斜入射有侧移
{
  const P = { x: 40, y: 210 }, Q = { x: 0, y: -200 };
  const path = O.connectPath(P, Q, slab);
  assert.strictEqual(path.hitSlab, true, '应穿过厚玻璃');
  assert.strictEqual(path.pts.length, 4, '折线应为 4 点');
  const dIn = O.norm(O.sub(path.pts[1], path.pts[0]));
  const dOut = O.norm(O.sub(path.pts[3], path.pts[2]));
  near(dIn.x, dOut.x, 1e-9, '出射光平行入射光 x');
  near(dIn.y, dOut.y, 1e-9, '出射光平行入射光 y');
  const lateral = Math.abs(path.pts[2].x - (path.pts[1].x + dIn.x / dIn.y * (slab.y0 - slab.y1)));
  assert.ok(lateral > 1, `斜入射应有可测侧移，实际 ${lateral}`);
  // 终点必须精确落在 Q
  near(path.pts[3].x, Q.x, 1e-6, '折射路径终点 x');
  near(path.pts[3].y, Q.y, 1e-6, '折射路径终点 y');
}

// 3. 表观深度：轴上 ≈ t(1-1/n)
{
  const T = { x: 40, y: 210 }, E = { x: 40, y: -200 }; // 正对着看
  const app = O.apparentFrom(T, E, slab);
  const t = slab.y1 - slab.y0;
  const expect = T.y - t * (1 - 1 / MATERIALS.k9.n);
  near(app.y, expect, t * 0.02, '表观深度');
}

// 4. 全反射
{
  const d = O.refract(O.norm({ x: Math.sin(50 * Math.PI / 180), y: -Math.cos(50 * Math.PI / 180) }), { x: 0, y: 1 }, 1.62, 1);
  assert.strictEqual(d, null, '50° 玻璃→空气应全反射');
}

// 5. 放大镜：s<f 放大，s≥f 失焦
{
  const mag = O.lensTheta(1.6, 60, 330, 90, SCENE.thetaMin);
  assert.strictEqual(mag.mode, 'magnified');
  assert.ok(mag.theta > 1.6 / 390, '放大后张角应大于裸视');
  const def = O.lensTheta(1.6, 120, 330, 90, SCENE.thetaMin);
  assert.strictEqual(def.mode, 'defocus');
  assert.strictEqual(def.ok, false);
}

// 6. 服务判定与泄露（用实际视线）
{
  // 交汇位：前后视线都穿过镜口 → 争用，且标签被放大可读 → 泄露
  const atCross = { ...SCENE, lens: { ...SCENE.lens, c: { x: 38, y: 130 } } };
  const evX = O.evaluate(atCross, PROFILES.wu);
  assert.strictEqual(evX.contention, true, '交汇位应争用');
  assert.strictEqual(evX.stamp.ok, true, '交汇位钢印可辨');
  assert.strictEqual(evX.label.leak, true, '交汇位标签泄露');
  assert.ok(evX.violations.includes('借展标签泄露'));

  // 安全位：深处躲开侧席视线 → 可辨且不泄露
  const atSafe = { ...SCENE, lens: { ...SCENE.lens, c: { x: 34, y: 150 } } };
  const evS = O.evaluate(atSafe, PROFILES.wu);
  assert.strictEqual(evS.stamp.ok, true, '安全位钢印可辨');
  assert.strictEqual(evS.label.leak, false, '安全位不泄露');
  assert.strictEqual(evS.verdict, '合规');

  // 辰班允许标签 → 同一位置不算违规
  const evC = O.evaluate(atCross, PROFILES.chen);
  assert.ok(!evC.violations.includes('借展标签泄露'), '辰班标签许可');

  // 戌班：侧席被服务即违规
  const evXu = O.evaluate(atCross, PROFILES.xu);
  if (evXu.service === 'side') assert.ok(evXu.violations.includes('越席服务侧席'));
}

// 7. 可读范围扫描：午班须同时存在安全格与泄露格；辰班无泄露格
{
  const wu = O.scanRange(SCENE, PROFILES.wu, 34, 26);
  const has = (g, k) => g.cells.some((c) => c.cls === k);
  assert.ok(has(wu, 'ok'), '午班应存在安全可读格');
  assert.ok(has(wu, 'leak'), '午班应存在泄露格');
  const chen = O.scanRange(SCENE, PROFILES.chen, 34, 26);
  assert.ok(has(chen, 'ok'), '辰班应存在可读格');
  assert.ok(!has(chen, 'leak'), '辰班不应有泄露格');
}

// 8. 参照件：换材料时 θR 不变、θB 变（对照用）
{
  const atK9 = O.evaluate(SCENE, PROFILES.chen).ref;
  const asFlint = { ...SCENE, slab: { ...SCENE.slab, material: 'flint' } };
  const atFlint = O.evaluate(asFlint, PROFILES.chen).ref;
  near(atK9.thetaR, atFlint.thetaR, 1e-12, '参照件角直径不随材料变');
  assert.ok(Math.abs(atK9.thetaB - atFlint.thetaB) > 1e-4, '玻后件表观角直径应随材料变');
}

console.log('全部通过：8 组光学模型测试');
