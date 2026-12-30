/* «Вершина» срезами земли, форма подъёма — приложение. Песочница идей, 30.12.2026.
   Владелец: «у тебя были морфирующие формы среза земли и там показывалась выдача, а курсор как бы поднимал
   поверхность, только теперь форма подъёма у нас не рандомная клякса, а форма приложения, стиль там тоже
   сохранить свой — из полосок, уходящих вниз и в фейд».
   Основа — прежняя «Вершина» изолиниями (ideas/archive/scenes.js): та же камера, те же линии срезов, те же цвета
   и времена. Поменялось одно: холм и подъём под курсором меряются не кругом, а суперэллипсом — формой иконки
   приложения, повёрнутой углом к зрителю, как плитка поля. Поэтому каждый срез холма — контур приложения.
   Кривые владельца приходят снаружи (E.easeIn / E.easeOut). */
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const QUERIES = ['доставка еды', 'такси', 'онлайн-банк', 'учить английский', 'фитнес дома'];
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
function brandOf(hero) {
  const b = hero.querySelector('.cta-button__fill') || hero.querySelector('button');   // заливка кнопки лежит на вложенном слое
  const m = b ? getComputedStyle(b).backgroundColor.match(/[\d.]+/g) : null;
  return m && m.length >= 3 && +m[0] + +m[1] + +m[2] > 90 ? m.slice(0, 3).map(Number) : [235, 68, 90];
}

/* Крутилки (из адреса): n — насколько форма квадратная (2 — круг, 4 — иконка приложения, больше — почти квадрат;
   при n = 4 и pw = 2 / 2.5 / 3 / 4 форма считается без степеней — так сцена не тяжелее прежней); steps — шагов луча;
   rot — поворот формы на земле, градусы (45 — углом к зрителю, как плитка); pw — профиль склона (2 — колокол,
   больше — плоская макушка и крутые стенки); lev — срезов на единицу высоты; ground — сила рельефа вокруг холмов
   (0 — ровная земля); blend — до какой высоты холм ещё смешан с рельефом; size — размер холмов; cur — высота подъёма под
   курсором, curR — его размер; curJoin — как подъём под курсором входит в поверхность: 'tile' — отдельным контуром приложения,
   который выступает из поверхности и стыкуется с ней по верхнему, как холмы между собой (30.12, владелец: «чтоб как форма
   апки присоединялось, а не амёба»); 'sum' — прежнее: прибавляется к поверхности и мнёт срезы вокруг (оставлено для сравнения). */
export const PEAK_DEFAULTS = { n: 4, rot: 45, pw: 2, steps: 36, lev: 11, ground: 0.75, blend: 0.3, size: 1, cur: 0.3, curR: 0.16, curJoin: 'tile' };

export function mountPeak(host, hero, E, knobs = {}) {
  const O = { ...PEAK_DEFAULTS, ...knobs };
  const brand = brandOf(hero).map((v) => v / 255);
  const cv = document.createElement('canvas');
  cv.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;';
  cv.setAttribute('aria-hidden', 'true');
  const gl = cv.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: true });
  if (!gl) return null;
  host.appendChild(cv);
  const st = document.createElement('style');
  st.textContent = `.pk { position: absolute; left: 0; top: 0; z-index: 1; pointer-events: none; opacity: 0; white-space: nowrap; will-change: transform, opacity;
    font: 500 14px/1.2 Onest, system-ui, sans-serif; color: #fff; text-shadow: 0 0 3px #000, 0 0 8px #000, 0 0 14px #000; } .pk span { color: #9a959f; }`;
  document.head.appendChild(st);
  // Земля — плоскость в перспективе: глубина d = C / (HOR − y), вбок x·d / F. Высота поднимает точку на экране на h·K / d.
  const F = 3, C = 3, HOR = 1.35, K = 0.78;
  const f1 = (x) => (Number.isInteger(x) ? x.toFixed(1) : String(x));
  const rot = (O.rot * Math.PI) / 180;
  // квадрат «радиуса» формы: при n = 4 — корень из x⁴ + y⁴, без pow
  const R2 = O.n === 4 ? 'vec2 e = d * d; return sqrt(dot(e, e));'
    : `d = abs(d); float r = pow(pow(d.x, ${f1(O.n)}) + pow(d.y, ${f1(O.n)}), ${f1(1 / O.n)}); return r * r;`;
  // профиль склона exp(−q^(pw/2)), q — квадрат расстояния в размерах холма
  const PROF = { 2: 'q', 2.5: 'q * sqrt(sqrt(q))', 3: 'q * sqrt(q)', 4: 'q * q' }[O.pw] || `pow(q, ${f1(O.pw / 2)})`;
  const TILE = O.curJoin !== 'sum', GMAX = f1(+(O.ground * 0.18).toFixed(4)), TOPH = f1(Math.max(1.5, 1.15 + O.cur));
  const TURN = `vec2(p.x * ${f1(Math.cos(rot))} - p.y * ${f1(Math.sin(rot))}, p.x * ${f1(Math.sin(rot))} + p.y * ${f1(Math.cos(rot))})`;
  const VS = '#version 300 es\nvoid main(){ vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }';
  const FS = `#version 300 es
precision highp float;
uniform vec2 uRes; uniform float uT; uniform float uPx; uniform vec4 uPk[5]; uniform vec3 uBrand; uniform float uPhone; uniform vec2 uCur;
out vec4 o;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
// форма иконки приложения: суперэллипс; точка уже повёрнута углом к зрителю. Возвращает квадрат «радиуса»
float appR2(vec2 d) { ${R2} }
// uPk[0..3] — холмы: xy — центр (повёрнутый), z — высота, w — 1 / размер². uPk[4] — курсор: z — ход подъёма 0…1
float bump(int i, vec2 r) { float q = appR2(r - uPk[i].xy) * uPk[i].w; return uPk[i].z * exp(-(${PROF})); }
// холмы не складываются, а берутся по верхнему: срез остаётся контуром приложения и там, где холмы встретились
float hills(vec2 r) {
  float hill = max(max(bump(0, r), bump(1, r)), max(bump(2, r), bump(3, r)));
  return hill${TILE ? '' : ` + ${f1(O.cur)} * bump(4, r)`}; }
// рельеф вокруг живёт как раньше; на холме он затухает, чтобы срезы шли чистой формой
float ground(vec2 p, float hill) {
  return ${f1(O.ground)} * (0.13 * noise(p * 1.25 + vec2(uT * 0.012, 0.0)) + 0.05 * noise(p * 2.9 - vec2(0.0, uT * 0.009))) * (1.0 - smoothstep(0.0, ${f1(O.blend)}, hill)); }
// подъём под курсором — отдельный контур приложения: растёт из поверхности сразу вверх и вширь, а в поверхность входит
// по верхнему, как холмы между собой. Внутри него срезы — чистая форма, вокруг поверхность не меняется.
float gBase;                                                    // высота поверхности под курсором, считается раз на пиксель
// Это такой же холм, как остальные: тот же контур и тот же склон, макушка — на высоту cur над поверхностью под курсором.
// Пока он растёт, он ещё и узкий (размер идёт вместе с высотой), поэтому на склоне из поверхности ничего не торчит заранее.
float tile(vec2 r) { float t = uPk[4].z; if (t <= 0.0) return -1.0;
  float q = appR2(r - uPk[4].xy) * uPk[4].w / (t * t);
  return (gBase + ${f1(O.cur)} * t) * exp(-(${PROF})); }
float Hh(vec2 p) { vec2 r = ${TURN}; float hill = hills(r); return ${TILE ? 'max(hill + ground(p, hill), tile(r))' : 'hill + ground(p, hill)'}; }
void main() {
  // камера стоит на высоте C / K и смотрит вдоль земли; луч идёт от ближнего к дальнему и берёт первый склон —
  // дальняя сторона холма прячется за ближней, поэтому холм читается объёмом
  vec2 s = (gl_FragCoord.xy * 2.0 - uRes) / uRes.y;
  float m = ${HOR.toFixed(2)} - s.y;
  ${TILE ? '{ vec2 p = uCur; vec2 r = ' + TURN + '; float hill = hills(r); gBase = hill + ground(p, hill); }' : 'gBase = 0.0;'}
  float d0 = (${C.toFixed(1)} - ${TOPH} * ${K.toFixed(2)}) / m, d1 = ${C.toFixed(1)} / m, dd = (d1 - d0) / ${f1(O.steps)};
  float d = d0, prev = d0;
  for (int i = 0; i < ${Math.round(O.steps)}; i++) {
    d += dd;
    // рельеф не выше ${GMAX}: пока луч идёт выше холма с таким запасом, считать его незачем
    vec2 p = vec2(s.x * d / ${F.toFixed(1)}, d), r = ${TURN}; float top = (${C.toFixed(1)} - m * d) / ${K.toFixed(2)}, hill = hills(r);
    ${TILE ? 'if (tile(r) >= top) break;' : ''}
    if (hill + ${GMAX} >= top && hill + ground(p, hill) >= top) break;
    prev = d;
  }
  float lo = prev, hi = d;
  for (int i = 0; i < 6; i++) {
    float mid = 0.5 * (lo + hi);
    if (Hh(vec2(s.x * mid / ${F.toFixed(1)}, mid)) >= (${C.toFixed(1)} - m * mid) / ${K.toFixed(2)}) hi = mid; else lo = mid;
  }
  vec2 p = vec2(s.x * hi / ${F.toFixed(1)}, hi);
  float h = Hh(p), v = h * ${f1(O.lev)}, w = fwidth(v);
  // срезы стоят на высотах k + 0.1: макушка холма не попадает ровно на срез и не рисуется точкой
  float dv = abs(fract(v - 0.6) - 0.5) / max(w, 1e-5);
  float jump = fwidth(p.y) / p.y;                               // скачок глубины — край холма на фоне дальнего
  float line = (1.0 - smoothstep(0.5 * uPx, 1.3 * uPx, dv)) * (1.0 - smoothstep(0.04, 0.09, jump));
  line = max(line, smoothstep(0.05, 0.12, jump) * 0.85);
  float fog = 1.0 - smoothstep(3.2, 8.0, p.y);
  float face = (Hh(p + vec2(0.0, 0.03)) - Hh(p - vec2(0.0, 0.03))) / 0.06;
  float lit = mix(0.4, 1.0, smoothstep(-0.5, 0.35, face));      // склон к зрителю ярче
  // под текстом рельеф гаснет: слева на широком экране, сверху на телефоне
  vec2 uv = gl_FragCoord.xy / uRes;
  float quiet = mix(mix(0.22, 1.0, smoothstep(0.34, 0.66, uv.x)), mix(0.2, 1.0, smoothstep(0.3, 0.12, uv.y)), uPhone);
  // полоски уходят вниз и гаснут: макушка светлая, ниже — цвет кнопки сайта, у земли — серый
  vec3 col = mix(vec3(0.24, 0.215, 0.245), uBrand, smoothstep(0.2, 0.46, h));
  col = mix(col, vec3(1.0, 0.87, 0.87), smoothstep(0.6, 0.95, h));
  o = vec4(col * line * fog * lit * quiet, 1.0);
}`;
  const sh = (type, src) => { const x = gl.createShader(type); gl.shaderSource(x, src); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(x)); return x; };
  const prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
  gl.useProgram(prog);
  const U = {}; for (const n of ['uRes', 'uT', 'uPx', 'uPk', 'uBrand', 'uPhone', 'uCur']) U[n] = gl.getUniformLocation(prog, n);
  gl.uniform3f(U.uBrand, brand[0], brand[1], brand[2]);
  // вершины: место на экране (доли ширины и высоты), высота, размер, запрос, место в выдаче — как в прежней версии
  const RISE = 2400, FALL = 3000;
  const PK = [
    { u: 0.86, v: 0.6, a: 1.0, r: 0.3, q: QUERIES[0], place: 1, at: 600, hold: 6200, rest: 2600 },
    { u: 0.66, v: 0.72, a: 0.62, r: 0.22, q: QUERIES[1], place: 3, at: 2100, hold: 5200, rest: 3400 },
    { u: 0.49, v: 0.87, a: 0.44, r: 0.16, q: QUERIES[2], place: 7, at: 3500, hold: 4600, rest: 4200 },
    { u: 0.95, v: 0.8, a: 0.52, r: 0.18, q: QUERIES[4], place: 5, at: 4700, hold: 5000, rest: 3000 },
  ];
  for (const p of PK) { p.el = document.createElement('div'); p.el.className = 'pk'; p.el.setAttribute('aria-hidden', 'true'); p.el.innerHTML = `<span>${p.q}</span> · ${p.place} место`; host.appendChild(p.el); }
  let W = 1, H = 1, dpr = 1, clock = 0;
  const cur = { g: [0, 9], px: null, py: 0, amp: 0, from: 0, to: 0, t0: 0, last: -1e9 };
  const turn = (g) => [g[0] * Math.cos(rot) - g[1] * Math.sin(rot), g[0] * Math.sin(rot) + g[1] * Math.cos(rot)];   // тот же поворот, что в расчёте формы
  const toGround = (px, py) => { const sx = (px * 2 - W) / H, sy = 1 - (py * 2) / H, d = C / Math.max(HOR - sy, 0.02); return [(sx * d) / F, d]; };
  // Высота холмов в точке земли — та же формула, что в расчёте кадра (без рельефа вокруг).
  const r2 = (x, y) => (O.n === 4 ? Math.sqrt(x ** 4 + y ** 4) : Math.pow(Math.pow(Math.abs(x), O.n) + Math.pow(Math.abs(y), O.n), 2 / O.n));
  const hillsAt = (gx, gy) => {
    const [rx, ry] = turn([gx, gy]); let h = 0;
    for (const p of PK) { if (!(p.now > 0)) continue; const [cx, cy] = turn(p.g); h = Math.max(h, p.now * p.k * Math.exp(-Math.pow(r2(rx - cx, ry - cy) / (p.rr * p.rr), O.pw / 2))); }
    return h;
  };
  // Точка поверхности под курсором: луч взгляда идёт от ближнего к дальнему до первого склона. Раньше курсор ложился на
  // плоскость земли, и на холме подъём вставал не под курсором, а позади вершины.
  const TOP = Math.max(1.5, 1.15 + O.cur);
  const pick = (px, py) => {
    const sx = (px * 2 - W) / H, sy = 1 - (py * 2) / H, m = Math.max(HOR - sy, 0.02);
    const over = (d) => hillsAt((sx * d) / F, d) >= (C - m * d) / K;
    const d0 = (C - TOP * K) / m, d1 = C / m, N = 64; let lo = d0, hi = d1;
    for (let i = 1; i <= N; i++) { const d = d0 + ((d1 - d0) * i) / N; if (over(d)) { hi = d; break; } lo = d; }
    for (let i = 0; i < 10; i++) { const mid = 0.5 * (lo + hi); if (over(mid)) hi = mid; else lo = mid; }
    return [(sx * hi) / F, hi];
  };
  const ampOf = (p, now) => {   // подъём — кривая «вперёд», спад — «назад»
    const period = RISE + p.hold + FALL + p.rest; let t = (now - p.at) % period; if (now < p.at) return 0;
    if (t < RISE) return p.a * E.easeIn(t / RISE);
    t -= RISE; if (t < p.hold) return p.a;
    t -= p.hold; if (t < FALL) return p.a * (1 - E.easeOut(t / FALL));
    return 0;
  };
  function layout() {
    const r = host.getBoundingClientRect();
    W = Math.max(1, r.width); H = Math.max(1, r.height); dpr = Math.min(1.5, devicePixelRatio || 1);
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    gl.viewport(0, 0, cv.width, cv.height);
    const phone = W < 600;
    gl.uniform1f(U.uPhone, phone ? 1 : 0);
    // на телефоне вершины стоят ниже кнопки и уже
    for (const p of PK) { p.g = toGround(W * (phone ? 0.12 + 0.76 * (p.u - 0.49) / 0.46 : p.u), H * (phone ? 0.84 + (p.v - 0.6) * 0.4 : p.v)); p.rr = (phone ? p.r * 0.5 : p.r) * O.size; p.k = phone ? 0.4 : 1; p.w = p.el.offsetWidth; }
    render();
  }
  function render() {
    const now = reduce ? 5200 : clock, data = new Float32Array(20);
    PK.forEach((p, i) => {
      p.now = ampOf(p, now);
      data.set([...turn(p.g), p.now * p.k, 1 / (p.rr * p.rr)], i * 4);
      const sy = HOR - C / p.g[1] + (p.now * p.k * K) / p.g[1], px = W / 2 + ((p.g[0] * F) / p.g[1]) * (H / 2), py = ((1 - sy) / 2) * H;
      p.sx = px; p.sy = py;
      // подпись стоит над вершиной, как флажок, и поднимается вместе с ней
      p.lx = Math.min(px - p.w / 2, W - 14 - p.w); p.ly = py - 34;
      p.el.style.opacity = W < 600 ? 0 : clamp01((p.now / p.a) * 1.8 - 0.7).toFixed(3);
      p.el.style.transform = `translate(${p.lx.toFixed(1)}px, ${p.ly.toFixed(1)}px)`;
    });
    // курсор приподнимает поверхность под собой: подъём 0.5 с «вперёд», спад 1 с «назад», через 2.5 с покоя курсора
    if (cur.px !== null) cur.g = pick(cur.px, cur.py);            // холмы растут и опадают — точка под курсором едет с ними
    const want = clock - cur.last < 2500 ? O.cur : 0;
    if (want !== cur.to) { cur.from = cur.amp; cur.to = want; cur.t0 = clock; }
    const cp = clamp01((clock - cur.t0) / (cur.to > cur.from ? 500 : 1000));
    cur.amp = cur.to > cur.from ? cur.from + (cur.to - cur.from) * E.easeIn(cp) : cur.from + (cur.to - cur.from) * E.easeOut(cp);
    data.set([...turn(cur.g), O.cur > 0 ? cur.amp / O.cur : 0, 1 / (O.curR * O.size) ** 2], 16);
    gl.uniform2f(U.uCur, cur.g[0], cur.g[1]);
    gl.uniform4fv(U.uPk, data);
    gl.uniform2f(U.uRes, cv.width, cv.height); gl.uniform1f(U.uT, now / 1000); gl.uniform1f(U.uPx, Math.max(1, dpr * 0.85));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  const point = (px, py) => { cur.px = px; cur.py = py; cur.last = clock; };
  hero.addEventListener('pointermove', (e) => { const r = cv.getBoundingClientRect(); point(e.clientX - r.left, e.clientY - r.top); }, { passive: true });
  new ResizeObserver(layout).observe(host);
  layout();
  let last = performance.now();
  const frame = (now) => { requestAnimationFrame(frame); const dt = Math.min(50, now - last); last = now; if (!api.frozen) { clock += dt; render(); } };
  if (!reduce) requestAnimationFrame(frame);
  // set(ms) останавливает часы и рисует кадр сразу; point(x, y) — курсор в точке холста (для проверок)
  const api = { kind: 'peak', frozen: false, PK, RISE, FALL, gl, canvas: cv, knobs: O, cur, point, pick, hillsAt, proj: { F, C, HOR, K },
    set(ms) { api.frozen = true; clock = ms; render(); }, run() { api.frozen = false; last = performance.now(); }, get clock() { return clock; }, get size() { return [W, H, dpr]; } };
  return api;
}
