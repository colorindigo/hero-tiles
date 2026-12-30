/*
 * Appbooster — интерактивное поле плиток для хиро.
 * Перенос сцены Spline «App_old» на чистый WebGL2: одна геометрия плитки,
 * инстансинг, материал слой в слой со Spline (см. spline-source.md).
 *
 *   import { mountTilesHero } from './tiles-hero.js';
 *   const field = mountTilesHero(document.querySelector('.hero__scene'));
 *   // field.destroy();
 *
 * Без зависимостей. Нет WebGL2 → возвращает null, и хиро остаётся как было.
 */

/* ---------- Кривые владельца (правило 45) ---------- */
export const EASE_ENTER = [0.72, 0, 0, 1]; // вперёд: подъём, разгорание, гребень волны
export const EASE_EXIT = [1, 0, 0.28, 1];  // назад: падение, угасание, возврат волны

/* ---------- Значения, снятые со Spline (единицы Spline) ---------- */
const SPLINE = {
  tile: { size: 1034, radius: 280, depth: 128, bevel: 15 },
  pitch: 1137.5,
  elevationDeg: 47.6,    // камера превью Spline — Camera_out
  azimuthDeg: 45,
  cameraDistance: 3830,  // от Camera_out до поля: от этой точки слои считают взгляд
  icon: {
    baseY: -216.11,      // мировой низ иконки: группа клонов стоит на −216.11
    liftY: 322,
    rest: {
      originY: 206, near: -410.8587, far: 224.2288,
      steps: [0.5039, 0.6305, 0.7558, 0.8691, 1],
      colors: [[0, 0, 0], [0.3301, 0.11, 0.11], [1, 0.4272, 0.4272], [1, 0.6893, 0.6893], [1, 0.8608, 0.8608]],
    },
    hover: {
      originY: -104, near: 54.8256, far: 336.2262,
      steps: [0.2477, 0.5085, 0.8097, 0.9789, 1],
      colors: [[0, 0, 0], [0.4256, 0, 0], [1, 0.3786, 0.3786], [1, 0.6893, 0.6893], [1, 0.8447, 0.8447]],
    },
  },
  socket: {
    baseY: -245.34,      // мировой низ гнезда
    liftY: 17,
    // В покое верх гнезда горит красным, но спрятан внутри иконки: его открывает волна, когда иконка проседает.
    rest: {
      originY: -252, near: -410.8587, far: 224.2288,
      steps: [0.6893, 0.7831, 0.8943, 1, 1],
      colors: [[0, 0, 0], [0.3301, 0.11, 0.11], [1, 0.4272, 0.4272], [1, 0.6893, 0.6893], [1, 0.6893, 0.6893]],
    },
    // В наведении гнездо уходит в чёрный — под поднятой иконкой видна тёмная лунка.
    hover: {
      originY: -492, near: 54.8256, far: 336.2262,
      steps: [0.1972, 0.5211, 0.715, 0.9999, 1],
      colors: [[0, 0, 0], [0.2824, 0.0941, 0.0941], [0.3301, 0.11, 0.11], [0, 0, 0], [0, 0, 0]],
    },
  },
  // Матовая основа (color + toon 8 %), уровни 0..255 сняты со скрина владельца 26.11.2026
  // (плитка 232 px по ширине). Блик фаски: верх + bevelGain · (к камере)^bevelPow + bevelSide · вправо.
  matte: { top: 11.5, wallLeft: 10, wallFront: 19.5, sideDropLeft: 4.5, sideDropRight: 14,
    bevelGain: 41.5, bevelPow: 2.84, bevelSide: 6 },
  // factor работает как множитель: так кромки сходятся с замером рендера Spline (#14–#21 на чёрном)
  fresnel: { color: 0.4903, bias: -0.03, scale: 0.76, intensity: 5.74, factor: 0.12 },
};

const DEFAULTS = {
  // Шаг ромбов по горизонтали, CSS px. Функция от ширины хоста.
  // Шаг ромбов, CSS px. Ноутбук и шире — ширина / 11 (1440 → 130, потолок 130), планшет 768 — 72.
  // Телефон (480 и уже) — ширина / 2.75, не больше 144: 390 → 142, 360 → 131; крайние ромбы уходят за край экрана.
  // Между 480 и 768 — плавный переход, скачков при изменении ширины нет.
  // Владелец, 27.11.2026: «для мобилки прям сильно крупнее плитки должны быть» (35 → 71 px на 390),
  // затем «увеличить размер плиток где-то в 2 [раза], чтоб ушли за экран по ширине» (71 → 142).
  tilePx: (w) => {
    const desk = Math.min(130, Math.max(w / 11, Math.min(w / 5.5, 72)));
    const phone = Math.min(w / 2.75, 144);
    const t = Math.min(1, Math.max(0, (w - 480) / (768 - 480)));
    return phone + (desk - phone) * t;
  },
  maxDpr: 2,
  minDpr: 1,
  riseMs: 500,
  fallMs: 1000,
  hoverRadius: 0.55,     // в шагах сетки, от центра плитки
  // Курсор, который стоит без движения столько, считается ушедшим: плитка под ним опускается, начинаются образы.
  // Владелец, 26.11.2026: «после времени курсор не становится неактивным под плиткой, всё так висит».
  cursorIdleMs: 5000,
  // Угол камеры над полем. В сцене Camera_out — 47.6°; владелец выбрал вид со своего скрина (26.11.2026).
  elevationDeg: 45,
  // Песочница идей, 24.12.2026: «плитки не плавают, а в объёме вверх поднимаются изредка, или вообще другой ракурс».
  // camera.type 'ortho' — как было (угол над полем elevationDeg, поворот azimuthDeg);
  // 'persp' — взгляд вдоль поля к горизонту: глаз на высоте height над полем, наклон pitchDeg вниз,
  // shiftY — сдвиг кадра по вертикали (горизонт при наклоне 0 стоит на этой доле от центра к верху),
  // far — докуда рисуем поле, шагов сетки; дальше туман съедает его в чёрный.
  camera: { type: 'ortho', azimuthDeg: 45, fovDeg: 34, height: 4200, pitchDeg: 0, shiftY: 0.4, far: 44, fogFrom: 0.35 },
  // Столбы: плитка не взлетает, а вытягивается вверх — низ стоит на месте, стенка растёт.
  // topFrom — с какого места градиента наведения начинается верх самого низкого столба (0.25 — граница чёрного):
  // у одиночных столбов 0.45, низкий столб уже тёмно-красный; у горы из плиток 0.27 — подножие выходит из чёрного поля.
  columns: { enabled: false, height: 2600, hoverHeight: 620, topFrom: 0.45 },
  // Поток (песочница идей, 29.12.2026). Владелец: «нужна ненавязчивая анимация по всей поверхности… на базе этого ракурса…
  // движение плиток вверх по типу как делали на ранкфордже с пунктирами, а тут все плитки медленно поднимаются, но какие-то
  // взлетают — показать это в динамике, зажиганием цвета и скоростью». Числа сняты с «Поля» Rankforge (E39):
  // поле едет на 0.2 ряда в секунду (там 7 px/с при ряде 34 px), светлых одновременно пять, экран плюс 160 px
  // они проходят за 2.4–4.6 с ровным ходом.
  flow: {
    enabled: false,
    speedRows: 0.2,          // течение всего поля вверх по экрану, рядов плиток в секунду
    flyers: 4,               // сколько плиток летит одновременно (на узком экране меньше); на Rankforge светлых штрихов пять, плитка заметно крупнее штриха
    crossS: [2.4, 4.6],      // крейсерская скорость вылета: за столько секунд проходит высоту экрана + 160 px
    igniteMs: 500,           // плитка загорается и поднимается на месте — как под курсором, кривая «вперёд»
    startAfterMs: 250,       // с какого момента зажигания начинает набирать ход
    rampMs: 900,             // набор скорости от хода поля до крейсерской, кривая «вперёд»
    gapMs: [400, 1600],      // пауза между вылетами
    from: [0.3, 1.02],       // откуда взлетают: доля высоты экрана, сверху вниз
    regrowDelayMs: 500,      // место пустует столько, потом снизу выезжает замена
    regrowMs: 900,           // замена поднимается на место, кривая «вперёд»
    sink: 1300,              // с какой глубины выезжает замена, единиц Spline
    calmPx: 36,              // у текста горящая плитка гаснет на этом расстоянии от своего края до его рамки
    calm: null,              // () => рамки текста [l, t, r, b] в CSS px от канваса
    // Шлейф. Владелец, 29.12.2026: «при потоке есть трейлы, которые строковые, как мы делаем всегда, и они опускаются вниз
    // и в фейд». Контур — тот же, что у образов: полоса по краю верха плитки (shapes.outlinePx, shapes.outlineColor).
    // Летящая плитка оставляет контур через каждые полряда пути; контур съезжает на ряд вниз по экрану, садится на поле и тает.
    // Через ряд контуры стояли порознь и шлейфом не читались; через полряда они заходят друг на друга цепочкой под плиткой.
    trail: {
      enabled: true,
      everyRows: 0.5,        // как часто остаётся контур, в рядах пути
      backRows: 1,           // на сколько рядов съезжает вниз по экрану
      lifeMs: 900,           // спуск — кривая «вперёд», угасание — кривая «назад»
      landY: 40,             // на какой высоте над верхом плиток остаётся, единиц Spline
    },
  },
  wave: {
    enabled: true,
    // 'ocean'  — зыбь: всё поле плавно качается вверх-вниз, как на волне океана; плитка с гнездом
    //            качаются вместе, цвет не меняется. Под курсором подъём наведения важнее волны.
    // 'spline' — как в сцене Spline: иконка проседает на 364 и открывает красное гнездо.
    mode: 'ocean',
    // ocean: высота качания в единицах Spline (±). Цвет считается от положения покоя,
    // поэтому плитка остаётся чёрной при любом размахе; подъём наведения — 322.
    swell: 220,
    // ocean: слагаемые зыби — длина волны в шагах сетки, период в секундах, направление на земле, вес.
    // По умолчанию одна волна вдоль мировой X, как брусок волны в Spline: гребень идёт рядом плиток,
    // параллельным оси Z, размах у всех плиток один. Решение владельца, 26.11.2026.
    // Длина 16 шагов: перепад между соседними рядами ≤ 86 единиц (у толщины плитки 128), поэтому щели
    // под поднятым рядом почти не раскрываются — самая большая чёрная дыра 31 px против 26 в покое и 36 при длине 8.
    swells: [
      { length: 16, period: 3.4, dir: [-1, 0], weight: 1 },
    ],
    // spline: просадка иконки и прохождение фронта
    amplitude: -364,
    upMs: 2000,          // к гребню, кривая «вперёд»
    downMs: 2000,        // возврат, кривая «назад»
    speed: 1,            // шагов сетки в секунду
    spacing: 14,         // шагов сетки между волнами
    direction: [-1, 0],  // по мировой X: на экране — из левого верхнего угла в правый нижний
  },
  // Образы без наведения: плитки собираются в фигуру, проявляются волной от центра и растворяются вразнобой.
  // Плитка образа приподнята и обведена белым контуром по краю верха, сама остаётся чёрной: владелец сначала
  // попросил серый вместо белого, затем — «не серый, а белый контур у иконок» (26.11.2026).
  shapes: {
    enabled: true,
    list: ['heart', 'chevrons', 'play'],   // ▶ — сторы и видеореклама, тема сайта; смайл владелец снял
    size: 6,              // ширина фигуры в шагах ромбов (не больше 95 % ширины и 90 % высоты хиро)
    lift: 200,            // подъём плиток образа, единиц Spline (наведение — 322)
    outlinePx: 2.4,       // ширина контура от края плитки внутрь, CSS px — одинаковая на любом размере плитки
    outlineColor: 0x80,   // белый, приглушённый вдвое по просьбе владельца (26.11.2026: «бордер приглушить раза в 2»)
    idleMs: 1200,         // курсор ушёл — через столько начинается образ
    inMs: 500, spreadInMs: 700,      // подъём плитки и разброс по времени: волной от центра фигуры
    holdMs: 1800,
    outMs: 1000, spreadOutMs: 900,   // падение плитки и разброс: вразнобой
    gapMs: 1400,          // пауза между образами
  },
  background: [0, 0, 0],
  pointerTarget: null,   // элемент, на котором слушать курсор; по умолчанию window
  // Браузер вернул сброшенный WebGL (телефоны сбрасывают его при нехватке памяти или в фоне).
  // Поле само себя не пересобирает: обвязка снимает его destroy() и монтирует заново (см. TilesHero.tsx).
  onContextRestored: null,
  debug: false,
};

/* ---------- Кубическая Безье → таблица ---------- */
export function makeEase([x1, y1, x2, y2], n = 1024) {
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
  const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
  const X = (s) => ((ax * s + bx) * s + cx) * s;
  const Y = (s) => ((ay * s + by) * s + cy) * s;
  const lut = new Float32Array(n + 1);
  for (let i = 0; i <= n; i++) {
    const x = i / n; let lo = 0, hi = 1;
    for (let k = 0; k < 28; k++) { const m = (lo + hi) / 2; if (X(m) < x) lo = m; else hi = m; }
    lut[i] = Y((lo + hi) / 2);
  }
  return (p) => {
    if (p <= 0) return 0; if (p >= 1) return 1;
    const f = p * n, i = f | 0; return lut[i] + (lut[i + 1] - lut[i]) * (f - i);
  };
}

/* ---------- Образы ---------- */
// Фигуры нарисованы в клетках решётки ромбов: ix — полшага ромба вправо, iy — ряд вниз, ix + iy чётно.
// Линии идут там, где плитки смыкаются углами: по диагонали, по вертикали (через ряд) и по горизонтали (через полшага),
// поэтому штрих в одну плитку выходит сплошным. Залитые фигуры читались сеткой контуров, а не знаком.
const art = (rows) => {
  const set = new Set(rows.map(([x, y]) => x + ',' + y));
  const w = Math.max(...rows.map(([x]) => Math.abs(x))) + 1;   // ширина в шагах ромбов
  const ys = rows.map(([, y]) => y);
  return Object.assign((u, v, ix, iy) => set.has(ix + ',' + iy),
    { minTiles: w, maxX: w - 1, minY: Math.min(...ys), maxY: Math.max(...ys) });
};
const mirror = (half) => half.concat(half.filter(([x]) => x !== 0).map(([x, y]) => [-x, y]));
export const SHAPES = {
  // сердце контуром: острие внизу, две половинки, выемка по центру
  heart: art(mirror([[0, 4], [1, 3], [2, 2], [3, 1], [4, 0], [5, -1], [5, -3], [4, -4], [3, -5], [1, -5], [0, -4]])),
  // двойной шеврон вверх: две галочки ^ в одну плитку толщиной, без утолщений на концах и в вершине
  chevrons: art(mirror([[0, -4], [1, -3], [2, -2], [3, -1], [4, 0], [0, 0], [1, 1], [2, 2], [3, 3], [4, 4]])),
  // ▶ — плей: Google Play, сторы, видеореклама
  play: art([[-2, -6], [-2, -4], [-2, -2], [-2, 0], [-2, 2], [-2, 4], [-2, 6],
    [-1, -5], [0, -4], [1, -3], [2, -2], [3, -1], [4, 0], [3, 1], [2, 2], [1, 3], [0, 4], [-1, 5]]),
};
// Малые версии для узких экранов (телефон, плитка ~70 px): ширина 3–4 шага ромба вместо 5–6
// песочница идей: знаки по теме — «1» (первое место), три растущих столбика, стрелка роста
SHAPES.one = art([[0, -6], [0, -4], [0, -2], [0, 0], [0, 2], [0, 4], [0, 6], [-1, -5], [-2, -4], [-2, 6], [2, 6]]);
SHAPES.bars = art([[-4, 6], [-4, 4], [0, 6], [0, 4], [0, 2], [0, 0], [4, 6], [4, 4], [4, 2], [4, 0], [4, -2], [4, -4]]);
SHAPES.trend = art([[-5, 5], [-4, 4], [-3, 3], [-2, 2], [-1, 1], [0, 0], [1, -1], [2, -2], [3, -3], [1, -3], [-1, -3], [3, -1], [3, 1]]);
SHAPES.heart.small = art(mirror([[0, 4], [1, 3], [2, 2], [3, 1], [3, -1], [2, -2], [1, -3], [0, -2]]));
SHAPES.chevrons.small = art(mirror([[0, -4], [1, -3], [2, -2], [3, -1], [0, 0], [1, 1], [2, 2], [3, 3]]));
SHAPES.play.small = art([[-2, -4], [-2, -2], [-2, 0], [-2, 2], [-2, 4],
  [-1, -3], [0, -2], [1, -1], [2, 0], [1, 1], [0, 2], [-1, 3]]);
// Самые малые — для телефона с плиткой ~140 px, где в ширину помещается меньше трёх ромбов: 5 полшагов в ширину,
// крайние ромбы могут уйти за край экрана не больше чем на четверть. У плея малая версия уже такой ширины.
SHAPES.heart.tiny = art(mirror([[0, 2], [1, 1], [2, 0], [1, -1], [0, 0]]));
SHAPES.chevrons.tiny = art(mirror([[0, -2], [1, -1], [2, 0], [0, 2], [1, 3], [2, 4]]));
SHAPES.play.tiny = SHAPES.play.small;

/* ---------- Геометрия плитки: скруглённый квадрат, стенка + фаска + крышка ---------- */
function buildTile({ size, radius, depth, bevel }, cornerSeg = 10, bevelSeg = 5) {
  const h = size / 2, c = h - radius;
  const ox = [], oz = [], nx = [], nz = [];
  const centers = [[c, c], [-c, c], [-c, -c], [c, -c]];
  for (let k = 0; k < 4; k++) {
    for (let i = 0; i <= cornerSeg; i++) {
      const a = (k * 90 + (90 * i) / cornerSeg) * Math.PI / 180;
      const ca = Math.cos(a), sa = Math.sin(a);
      ox.push(centers[k][0] + radius * ca); oz.push(centers[k][1] + radius * sa);
      nx.push(ca); nz.push(sa);
    }
  }
  const N = ox.length;
  // Профиль: [inset, y, угол нормали от горизонта]
  const prof = [[0, 0, 0], [0, depth - bevel, 0]];
  for (let k = 1; k <= bevelSeg; k++) {
    const p = (Math.PI / 2) * (k / bevelSeg);
    prof.push([bevel * (1 - Math.cos(p)), depth - bevel + bevel * Math.sin(p), p]);
  }
  const pos = [], nrm = [], idx = [];
  for (const [inset, y, th] of prof) {
    const ch = Math.cos(th), sh = Math.sin(th);
    for (let i = 0; i < N; i++) {
      pos.push(ox[i] - nx[i] * inset, y, oz[i] - nz[i] * inset);
      nrm.push(nx[i] * ch, sh, nz[i] * ch);
    }
  }
  for (let r = 0; r < prof.length - 1; r++) {
    for (let i = 0; i < N; i++) {
      const a = r * N + i, b = r * N + ((i + 1) % N), cc = (r + 1) * N + i, d = (r + 1) * N + ((i + 1) % N);
      idx.push(a, cc, b, b, cc, d);
    }
  }
  // Крышка: центр + последнее кольцо (у него нормаль уже вверх)
  const center = pos.length / 3;
  pos.push(0, depth, 0); nrm.push(0, 1, 0);
  const top = (prof.length - 1) * N;
  for (let i = 0; i < N; i++) idx.push(center, top + ((i + 1) % N), top + i);
  return {
    positions: new Float32Array(pos), normals: new Float32Array(nrm),
    indices: new Uint16Array(idx), vertexCount: pos.length / 3,
  };
}

/* ---------- Шейдеры ---------- */
const VERT = `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNrm;
layout(location=2) in vec2 aOffset;
layout(location=3) in vec3 aDyn;      // x — подъём наведения 0..1, y — волна, z — образ 0..1
layout(location=4) in float aCol;     // столб: насколько плитка вытянута вверх, 0..1
uniform mat4 uViewProj;
uniform vec4 uY;                      // base, lift, wave, насколько наведение гасит волну (0..1)
uniform float uWaveTint;              // 1 — волна меняет цвет (spline), 0 — только двигает (ocean)
uniform vec4 uShape;                  // подъём образа, ширина контура от края, яркость контура, 1 — иконки / 0 — гнёзда
uniform vec3 uCol;                    // столбы: высота полного столба, высота столба под курсором, 1 — режим столбов
uniform float uColTop;                // столбы: с какого места градиента начинается верх самого низкого столба
out float vRel;                       // столбы: 0 — низ плитки, 1 — всё, что выше стенки
out float vTop;                       // столбы: до какого места градиента доходит верх этого столба
// centroid: на скосе, который стоит почти ребром к камере, треугольники вырождаются, и без него сглаживание
// берёт значения за краем треугольника — на вершине силуэта вылезал одиночный красный пиксель.
centroid out float vColorY;           // высота, по которой красит слой depth
centroid out vec3 vWorld;
centroid out vec3 vNrm;
out float vLift;
out float vShape;                     // сила образа на плитке 0..1 (уже за вычетом наведения)
centroid out vec2 vLocal;             // точка в плоскости плитки: по ней считается контур
centroid out float vH;                         // высота точки внутри плитки, 0 — низ, 1 — верх
void main() {
  vH = aPos.y / 128.0;
  float hov = aDyn.x;
  float shp = aDyn.z * (1.0 - hov) * uShape.w;          // наведение важнее образа
  float waveY = (1.0 - hov * uY.w) * aDyn.y * uY.z;
  float y = uY.x + hov * uY.y + shp * uShape.x + waveY;
  float colA = clamp(aCol, 0.0, 1.0);
  float up1 = step(0.5, aPos.y);                         // всё, кроме нижнего кольца стенки
  float ext = (colA * uCol.x + hov * uCol.y) * uCol.z;
  vRel = up1;
  // выше столб — светлее верх; под курсором столб низкий, но горит полностью
  vTop = max(hov, smoothstep(0.0, 0.06, colA) * (uColTop + (1.0 - uColTop) * colA));
  vec3 w = vec3(aPos.x + aOffset.x, aPos.y + y + up1 * ext, aPos.z + aOffset.y);
  vWorld = w;
  // подъём образа не красит плитку: свечение по высоте — только у наведения
  vColorY = w.y - waveY * (1.0 - uWaveTint) - shp * uShape.x;
  vNrm = aNrm;
  vLift = hov;
  vShape = shp;
  vLocal = aPos.xz;
  gl_Position = uViewProj * vec4(w, 1.0);
}`;

const FRAG = `#version 300 es
precision highp float;
centroid in vec3 vWorld;
centroid in vec3 vNrm;
in float vLift;
in float vShape;
centroid in vec2 vLocal;
centroid in float vH;
centroid in float vColorY;
uniform vec3 uCamPos;                 // камера Spline: слои считают взгляд от её точки
uniform vec3 uCamH;                   // горизонталь к камере
uniform vec3 uCamR;                   // горизонталь вправо по экрану
uniform vec4 uMatte;                  // верх, стенка слева, стенка к камере и справа, спад стенки у правого угла
uniform vec4 uBevel;                  // блик фаски: сила, степень спада от ближнего угла, перекос вправо; спад у левого угла
uniform vec3 uC0[5];                  // depth: цвета покоя
uniform vec3 uC1[5];                  // depth: цвета наведения
uniform float uS0[5];
uniform float uS1[5];
uniform vec4 uNF;                     // near0, far0, near1, far1
uniform vec2 uOrigin;                 // originY покоя, наведения
uniform vec4 uFres;                  // цвет, bias, scale, intensity
uniform vec4 uShape;                  // подъём образа, ширина контура от края, яркость контура, —
uniform vec2 uTile;                   // половина стороны плитки без скругления, радиус скругления
uniform vec3 uCol;
uniform vec4 uFog;                    // глаз на земле (x, z), где туман начинается и где съедает всё
uniform float uGhost;                 // 1 — рисуем шлейф потока: от плитки остаётся только контур по краю верха
in float vRel;
in float vTop;
out vec4 outColor;

vec3 screenB(vec3 a, vec3 b) { return 1.0 - (1.0 - a) * (1.0 - b); }

void main() {
  vec3 N = normalize(vNrm);
  if (uGhost > 0.5) {
    // тот же контур, что у образов: полоса от края верха внутрь; сила приходит в vShape
    vec2 gq = abs(vLocal) - vec2(uTile.x);
    float gd = -(length(max(gq, 0.0)) + min(max(gq.x, gq.y), 0.0) - uTile.y);
    float ga = fwidth(gd);
    float gband = 1.0 - smoothstep(uShape.y - ga, uShape.y + ga, gd);
    float a = clamp(vShape, 0.0, 1.0) * gband * smoothstep(0.15, 0.5, N.y);
    if (a < 0.003) discard;
    outColor = vec4(vec3(uShape.z) * a, a);
    return;
  }
  float L = clamp(vLift, 0.0, 1.0);
  vec3 c = vec3(0.0);                                   // color: чёрный

  // Матовая основа: color + toon 8 % Spline. Уровни сняты со скрина владельца 26.11.2026 (плитка 232 px):
  // верх #0b; стенка слева #0a, к камере и справа #13; на фаске узкий блик — #35 на ближнем к камере
  // углу, к боковым углам гаснет до цвета верха; зазор #00.
  float up = clamp(N.y, 0.0, 1.0);
  vec2 nh = N.xz;
  float nl = length(nh);
  vec2 hd = nl > 1e-4 ? nh / nl : vec2(0.0);
  float s = max(dot(hd, uCamH.xz), 0.0);               // к камере по горизонтали: 1 — ближний угол
  float r = dot(hd, uCamR.xz);                           // вправо по экрану: −1 … 1
  // к боковым углам стенка темнеет: там её добирает fresnel, а на скрине она #0a–#0c
  float side = clamp((abs(r) - 0.7) / 0.23, 0.0, 1.0) * (r > 0.0 ? uMatte.w : uBevel.w);
  float wall = mix(uMatte.y, uMatte.z, smoothstep(-0.5, 0.0, r)) - side;
  float bev = uMatte.x + uBevel.x * pow(s, uBevel.y) + uBevel.z * r * s;
  float wallW = 1.0 - smoothstep(0.0, 0.25, up);
  float topW = smoothstep(0.8, 0.99, up);
  float bevW = max(1.0 - wallW - topW, 0.0);
  c = vec3(wallW * wall + bevW * bev + topW * uMatte.x);

  // depth, screen: линейный градиент по мировой Y; все числа тянутся от покоя к наведению вместе с подъёмом
  float oy = mix(uOrigin.x, uOrigin.y, L);
  float nr = mix(uNF.x, uNF.z, L);
  float fr = mix(uNF.y, uNF.w, L);
  float t = clamp((vColorY - oy - nr) / (fr - nr), 0.0, 1.0);
  // столбы: градиент наведения идёт по высоте самого столба — от чёрного низа к его верху
  // низ стенки стоит на границе чёрного (первая четверть градиента наведения чёрная): краснеть столб начинает от самого пола
  if (uCol.z > 0.5) { L = 1.0; t = vTop * mix(0.25, 1.0, clamp(vRel, 0.0, 1.0)); }
  vec3 g = mix(uC0[0], uC1[0], L);
  float prev = mix(uS0[0], uS1[0], L);
  for (int i = 1; i < 5; i++) {
    float s = mix(uS0[i], uS1[i], L);
    vec3 col = mix(uC0[i], uC1[i], L);
    g = mix(g, col, clamp((t - prev) / max(s - prev, 1e-5), 0.0, 1.0));
    prev = s;
  }
  c = screenB(c, g);

  // fresnel, screen: светлый край там, где поверхность уходит от взгляда
  vec3 V = normalize(uCamPos - vWorld);
  float f = clamp(uFres.y + uFres.z * pow(1.0 - clamp(dot(N, V), 0.0, 1.0), uFres.w), 0.0, 1.0);
  c = screenB(c, vec3(uFres.x * f));

  // образ: белый контур по краю верха плитки — на скосе и полосой на крышке
  if (vShape > 0.0) {
    vec2 q = abs(vLocal) - vec2(uTile.x);
    float d = -(length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - uTile.y);   // от края внутрь, единиц
    float aa = fwidth(d);
    float band = 1.0 - smoothstep(uShape.y - aa, uShape.y + aa, d);
    float onTop = smoothstep(0.15, 0.5, N.y);
    c = mix(c, vec3(uShape.z), clamp(vShape * band * onTop, 0.0, 1.0));
  }

  c *= 1.0 - smoothstep(uFog.z, uFog.w, distance(vWorld.xz, uFog.xy));
  outColor = vec4(c, 1.0);
}`;

/* ---------- Матрицы ---------- */
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]); return [a[0] / l, a[1] / l, a[2] / l]; };
function mul4(a, b) {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  }
  return o;
}

function compile(gl, type, src) {
  const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
  return s;
}

/* ---------- Монтирование ---------- */
export function mountTilesHero(host, userOpts = {}) {
  const o = { ...DEFAULTS, ...userOpts, wave: { ...DEFAULTS.wave, ...(userOpts.wave || {}) },
    shapes: { ...DEFAULTS.shapes, ...(userOpts.shapes || {}) },
    camera: { ...DEFAULTS.camera, ...(userOpts.camera || {}) }, columns: { ...DEFAULTS.columns, ...(userOpts.columns || {}) }, flow: { ...DEFAULTS.flow, ...(userOpts.flow || {}) } };
  const canvas = document.createElement('canvas');
  canvas.className = 'tiles-hero__canvas';
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;';
  const gl = canvas.getContext('webgl2', {
    antialias: true, alpha: false, depth: true, stencil: false,
    powerPreference: 'high-performance', preserveDrawingBuffer: false,
  });
  if (!gl) return null;
  host.appendChild(canvas);

  const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const easeIn = makeEase(EASE_ENTER);
  const easeOut = makeEase(EASE_EXIT);

  /* программа */
  const prog = gl.createProgram();
  gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, VERT));
  gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, FRAG));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
  const U = {};
  for (const n of ['uViewProj', 'uY', 'uWaveTint', 'uCamPos', 'uCamH', 'uCamR', 'uMatte', 'uBevel', 'uC0', 'uC1', 'uS0', 'uS1',
    'uNF', 'uOrigin', 'uFres', 'uShape', 'uTile', 'uCol', 'uColTop', 'uFog', 'uGhost']) U[n] = gl.getUniformLocation(prog, n);

  /* геометрия */
  // в перспективе плиток втрое больше и дальние занимают считаные пиксели — форма проще
  const geo = o.camera.type === 'persp' ? buildTile(SPLINE.tile, 5, 2) : buildTile(SPLINE.tile);
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const mkBuf = (data, loc, size, target = gl.ARRAY_BUFFER, usage = gl.STATIC_DRAW) => {
    const b = gl.createBuffer(); gl.bindBuffer(target, b); gl.bufferData(target, data, usage);
    if (loc != null) { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0); }
    return b;
  };
  const posBuf = mkBuf(geo.positions, 0, 3);
  const nrmBuf = mkBuf(geo.normals, 1, 3);
  const idxBuf = mkBuf(geo.indices, null, 0, gl.ELEMENT_ARRAY_BUFFER);
  const offBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, offBuf);
  gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 0, 0); gl.vertexAttribDivisor(2, 1);
  const dynBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, dynBuf);
  gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 3, gl.FLOAT, false, 0, 0); gl.vertexAttribDivisor(3, 1);
  const colBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, colBuf);
  gl.enableVertexAttribArray(4); gl.vertexAttribPointer(4, 1, gl.FLOAT, false, 0, 0); gl.vertexAttribDivisor(4, 1);
  // шлейф потока: своя пачка экземпляров на той же геометрии — место, высота и сила каждого контура
  const GH_MAX = 64;
  const gOff = new Float32Array(GH_MAX * 2), gDyn = new Float32Array(GH_MAX * 3);
  const gvao = gl.createVertexArray();
  gl.bindVertexArray(gvao);
  gl.bindBuffer(gl.ARRAY_BUFFER, posBuf); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, nrmBuf); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idxBuf);
  const gOffBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, gOffBuf); gl.bufferData(gl.ARRAY_BUFFER, gOff, gl.DYNAMIC_DRAW);
  gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 0, 0); gl.vertexAttribDivisor(2, 1);
  const gDynBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, gDynBuf); gl.bufferData(gl.ARRAY_BUFFER, gDyn, gl.DYNAMIC_DRAW);
  gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 3, gl.FLOAT, false, 0, 0); gl.vertexAttribDivisor(3, 1);
  gl.bindVertexArray(null);

  /* материал: постоянная часть */
  gl.useProgram(prog);
  const F = SPLINE.fresnel;
  gl.uniform4f(U.uFres, F.color * F.factor, F.bias, F.scale, F.intensity);
  const setDepth = (a, b) => {
    gl.uniform3fv(U.uC0, a.colors.flat()); gl.uniform3fv(U.uC1, b.colors.flat());
    gl.uniform1fv(U.uS0, a.steps); gl.uniform1fv(U.uS1, b.steps);
    gl.uniform4f(U.uNF, a.near, a.far, b.near, b.far);
    gl.uniform2f(U.uOrigin, a.originY, b.originY);
  };

  gl.enable(gl.DEPTH_TEST);
  gl.enable(gl.CULL_FACE);
  gl.clearColor(o.background[0], o.background[1], o.background[2], 1);

  /* камера */
  const cam = o.camera, persp = cam.type === 'persp';
  const el = (persp ? cam.pitchDeg : o.elevationDeg) * Math.PI / 180, az = cam.azimuthDeg * Math.PI / 180;
  const toCam = norm([-Math.cos(el) * Math.sin(az), Math.sin(el), -Math.cos(el) * Math.cos(az)]);
  const target = [0, -150, 0];
  const topY0 = SPLINE.icon.baseY + SPLINE.tile.depth;
  // persp: глаз стоит над полем на высоте height от верха плиток и смотрит вдоль поля
  const eye = persp ? [0, topY0 + cam.height, 0]
    : [target[0] + toCam[0] * 30000, target[1] + toCam[1] * 30000, target[2] + toCam[2] * 30000];
  const zA = toCam, xA = norm(cross([0, 1, 0], zA)), yA = cross(zA, xA);
  const view = new Float32Array([
    xA[0], yA[0], zA[0], 0, xA[1], yA[1], zA[1], 0, xA[2], yA[2], zA[2], 0,
    -dot(xA, eye), -dot(yA, eye), -dot(zA, eye), 1,
  ]);
  // Камера превью Spline стоит в 3830 от поля; от этой точки слои считают взгляд (fresnel).
  const cd = SPLINE.cameraDistance;
  const camSpline = persp ? eye : [target[0] + toCam[0] * cd, target[1] + toCam[1] * cd, target[2] + toCam[2] * cd];
  gl.uniform3f(U.uCamPos, ...camSpline);
  const pF = 1 / Math.tan(cam.fovDeg * Math.PI / 360);
  let pAsp = 1;
  if (persp) gl.uniform4f(U.uFog, eye[0], eye[2], cam.far * SPLINE.pitch * cam.fogFrom, cam.far * SPLINE.pitch * 0.97);
  else gl.uniform4f(U.uFog, 0, 0, 1e9, 2e9);
  const hz = norm([toCam[0], 0, toCam[2]]);
  gl.uniform3f(U.uCamH, hz[0], 0, hz[2]);
  gl.uniform3f(U.uCamR, xA[0], 0, xA[2]);
  gl.uniform2f(U.uTile, SPLINE.tile.size / 2 - SPLINE.tile.radius, SPLINE.tile.radius);
  const M = SPLINE.matte;
  gl.uniform4f(U.uMatte, M.top / 255, M.wallLeft / 255, M.wallFront / 255, M.sideDropRight / 255);
  gl.uniform4f(U.uBevel, M.bevelGain / 255, M.bevelPow, M.bevelSide / 255, M.sideDropLeft / 255);

  let worldPerPx = 1;
  let W = 1, H = 1, dpr = Math.min(o.maxDpr, window.devicePixelRatio || 1), halfW = 1, halfH = 1, viewProj = null;
  let count = 0, offsets = null, dyn = null;
  let sceneV = null, colV = null, sceneCb = null, layoutCb = null;   // песочница идей: внешний подъём плиток
  let liftV, liftFrom, phase, tStart;   // состояние наведения на плитку
  // поток: место плитки в своей колонке, глубина замены, подъём летящих; после lattice идут запасные плитки — ими рисуются вылеты
  const FL = o.flow, flowOn = FL.enabled && !persp && !reduceMotion;
  let fA0, fStart, fSpan, fBx, fBz, fWrap, fCol, sinkV, sinkT, flowLift, lattice = 0, flowE = [0, 0], maxFly = 0, flowRects = [], flowSpeed = 0, tileHalfPx = 0;
  const fly = [], spare = [], fl = { nextAt: -1, born: 0, done: 0, gaps: 0, last: -Infinity };
  // шлейф: улетевшие за верх плитки ещё держат свои последние контуры; ghosts — что нарисовано в этом кадре (для проверок)
  const TR = { ...DEFAULTS.flow.trail, ...(FL.trail || {}) }, gone = [], ghosts = [];
  let nGhost = 0;
  // песочница идей: сцена снаружи может обвести плитку контуром образа и сдвинуть её по земле
  let baseOff = null, ext = { shape: new Float32Array(0), shift: new Float32Array(0), move: false };
  let shapeV, shapeFrom, shapeDelay, shapeMember;   // образ: сила на плитке, с чего падает, задержка, входит ли
  const shape = { phase: 0, t: 0, k: -1, lastActive: 0, first: true };   // 0 пауза, 1 проявление, 2 держим, 3 растворение

  const P = SPLINE.pitch;
  const toScreen = (p) => {
    if (!persp) { const d = sub(p, eye); return [dot(d, xA) / halfW, dot(d, yA) / halfH, 1]; }
    const m = viewProj, x = p[0], y = p[1], z = p[2];
    const w = m[3] * x + m[7] * y + m[11] * z + m[15];
    return [(m[0] * x + m[4] * y + m[8] * z + m[12]) / w, (m[1] * x + m[5] * y + m[9] * z + m[13]) / w, w];
  };
  const toGround = (ndcX, ndcY, y) => {
    if (persp) {
      const dx = ndcX * pAsp / pF, dy = (ndcY - cam.shiftY) / pF;
      const d = [xA[0] * dx + yA[0] * dy - zA[0], xA[1] * dx + yA[1] * dy - zA[1], xA[2] * dx + yA[2] * dy - zA[2]];
      if (d[1] > -1e-4) return [eye[0] + d[0] * 1e7, eye[2] + d[2] * 1e7];   // выше горизонта: земли под лучом нет
      const k = (y - eye[1]) / d[1];
      return [eye[0] + d[0] * k, eye[2] + d[2] * k];
    }
    const p = [eye[0] + xA[0] * ndcX * halfW + yA[0] * ndcY * halfH,
      eye[1] + xA[1] * ndcX * halfW + yA[1] * ndcY * halfH,
      eye[2] + xA[2] * ndcX * halfW + yA[2] * ndcY * halfH];
    const s = (p[1] - y) / zA[1];
    return [p[0] - zA[0] * s, p[2] - zA[2] * s];
  };

  // Плотность пикселей меняет только размер канваса: поле и состояние плиток не трогаем
  function resizeCanvas() {
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    gl.viewport(0, 0, canvas.width, canvas.height);
  }

  function layout() {
    const r = host.getBoundingClientRect();
    W = Math.max(1, r.width); H = Math.max(1, r.height);
    resizeCanvas();
    worldPerPx = (P * Math.SQRT2) / o.tilePx(W, H);
    halfW = (W / 2) * worldPerPx; halfH = (H / 2) * worldPerPx;
    let proj;
    if (persp) {
      pAsp = W / H;
      const zn = 300, zf = 400000;
      // shiftY: кадр сдвинут по вертикали, как у архитектурного объектива, — вертикали остаются вертикальными
      proj = new Float32Array([pF / pAsp, 0, 0, 0, 0, pF, 0, 0, 0, -cam.shiftY, (zf + zn) / (zn - zf), -1, 0, 0, (2 * zf * zn) / (zn - zf), 0]);
    } else {
      proj = new Float32Array([
        1 / halfW, 0, 0, 0, 0, 1 / halfH, 0, 0, 0, 0, -2 / 60000, 0, 0, 0, -1, 1,
      ]);
      // ortho: near 0 / far 60000 вдоль −Z камеры
      proj[14] = -(60000 + 0) / 60000;
    }
    viewProj = mul4(proj, view);

    const list = [];
    if (persp) {
      // всё, что ближе far шагов и попадает в кадр вместе со столбом над собой
      const R = cam.far * P, colH = o.columns.height + SPLINE.tile.depth;
      for (let i = Math.floor((eye[0] - R) / P); i <= Math.ceil((eye[0] + R) / P); i++) {
        for (let j = Math.floor((eye[2] - R) / P); j <= Math.ceil((eye[2] + R) / P); j++) {
          const x = i * P, z = j * P;
          if ((x - eye[0]) ** 2 + (z - eye[2]) ** 2 > R * R) continue;
          const a = toScreen([x, topY0, z]);
          if (!(a[2] > 300)) continue;
          const mx = (P * pF / pAsp) / a[2], up = (colH * pF) / a[2], my = (P * pF) / a[2];
          if (a[0] < -1 - mx || a[0] > 1 + mx || a[1] > 1 + my || a[1] < -1 - up - my) continue;
          list.push(x, z);
        }
      }
    } else {
      // какие ячейки видны: углы экрана на плоскостях низа и верхнего подъёма
      const pts = [];
      const hiY = o.columns.enabled ? o.columns.height + 240 : 240;
      // поток: плитка уходит за верх и возвращается снизу — оба конца колонки должны быть за кадром целиком
      for (const [nx_, ny_] of (flowOn ? [[-1.2, -1.9], [1.2, -1.9], [1.2, 1.7], [-1.2, 1.7]] : [[-1.2, -1.4], [1.2, -1.4], [1.2, 1.2], [-1.2, 1.2]])) {
        pts.push(toGround(nx_, ny_, -620), toGround(nx_, ny_, hiY));
      }
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      for (const [x, z] of pts) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z); }
      for (let i = Math.floor(minX / P) - 1; i <= Math.ceil(maxX / P) + 1; i++) {
        for (let j = Math.floor(minZ / P) - 1; j <= Math.ceil(maxZ / P) + 1; j++) {
          const x = i * P, z = j * P;
          const a = toScreen([x, -600, z]), b = toScreen([x, hiY, z]);
          const mx = (P / halfW) * 1.0, my = (P / halfH) * (flowOn ? 1.7 : 1.0);
          const inX = Math.max(a[0], b[0]) > -1 - mx && Math.min(a[0], b[0]) < 1 + mx;
          const inY = Math.max(a[1], b[1]) > -1 - my && Math.min(a[1], b[1]) < 1 + my;
          if (inX && inY) list.push(x, z);
        }
      }
    }
    // Состояние наведения переносим по месту в сетке: смена высоты хиро (на телефоне — уход
    // адресной строки) не должна сбрасывать поднятые плитки рывком
    const prev = new Map();
    const key = (x, z) => Math.round(x / P) + ',' + Math.round(z / P);
    for (let i = 0; i < count; i++) {
      if (phase[i] !== 0) prev.set(key(offsets[i * 2], offsets[i * 2 + 1]), [liftV[i], liftFrom[i], phase[i], tStart[i]]);
    }
    lattice = list.length / 2;
    if (flowOn) {
      maxFly = W < 600 ? Math.min(2, FL.flyers) : W < 1000 ? Math.min(3, FL.flyers) : FL.flyers;
      for (let k = 0; k < maxFly + 1; k++) list.push(1e7, 1e7);       // запасные стоят далеко за кадром, пока не летят
    }
    count = list.length / 2;
    offsets = new Float32Array(list);
    baseOff = offsets.slice();
    ext = { shape: new Float32Array(count), shift: new Float32Array(count * 2), move: false };
    dyn = new Float32Array(count * 3);
    shapeV = new Float32Array(count); shapeFrom = new Float32Array(count);
    sceneV = new Float32Array(count); colV = new Float32Array(count);
    shapeDelay = new Float32Array(count); shapeMember = new Uint8Array(count);
    if (shape.phase !== 0) { shape.phase = 0; shape.t = performance.now(); }   // раскладка сменилась — образ заново
    liftV = new Float32Array(count); liftFrom = new Float32Array(count);
    phase = new Uint8Array(count); tStart = new Float64Array(count);
    if (prev.size) {
      for (let i = 0; i < count; i++) {
        const s = prev.get(key(offsets[i * 2], offsets[i * 2 + 1]));
        if (s) { liftV[i] = s[0]; liftFrom[i] = s[1]; phase[i] = s[2]; tStart[i] = s[3]; }
      }
    }
    if (flowOn) flowLayout();
    gl.bindBuffer(gl.ARRAY_BUFFER, offBuf); gl.bufferData(gl.ARRAY_BUFFER, offsets, flowOn ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, dynBuf); gl.bufferData(gl.ARRAY_BUFFER, dyn, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, colBuf); gl.bufferData(gl.ARRAY_BUFFER, colV, gl.DYNAMIC_DRAW);
  }

  /* курсор */
  let pointer = null;   // [x, z] на плоскости верха плиток или null
  let pointerT = 0;     // когда курсор двигался в последний раз (часы цикла)
  const pointerEl = o.pointerTarget || window;
  const onMove = (e) => {
    const r = canvas.getBoundingClientRect();
    const px = e.clientX - r.left, py = e.clientY - r.top;
    if (px < 0 || py < 0 || px > r.width || py > r.height) { pointer = null; return; }
    pointer = toGround((px / r.width) * 2 - 1, 1 - (py / r.height) * 2, SPLINE.icon.baseY + SPLINE.tile.depth);
    pointerT = frozen ?? performance.now();
  };
  // Палец поднят — источника больше нет: плитка доходит до верха и падает
  const onUp = (e) => { if (e.pointerType !== 'mouse') pointer = null; };
  const onOut = (e) => { if (!e.relatedTarget) pointer = null; };
  const onBlur = () => { pointer = null; };
  pointerEl.addEventListener('pointermove', onMove, { passive: true });
  pointerEl.addEventListener('pointerdown', onMove, { passive: true });
  pointerEl.addEventListener('pointerup', onUp, { passive: true });
  pointerEl.addEventListener('pointercancel', onUp, { passive: true });
  document.addEventListener('pointerout', onOut);
  window.addEventListener('blur', onBlur);

  /* цикл */
  const t0 = performance.now();
  shape.lastActive = shape.t = t0;
  let frozen = null;   // отладка: остановленные часы для снимков
  let raf = 0, running = false, last = t0, frames = 0, acc = 0, fps = 0, slow = 0;
  const R2 = (o.hoverRadius * P) ** 2;
  const wv = o.wave, waveOn = wv.enabled && !reduceMotion, ocean = wv.mode !== 'spline';
  const socketsOn = waveOn && !ocean;
  // зыбь: волновой вектор (рад/ед.) и угловая частота (рад/мс) каждого слагаемого
  const swellK = (wv.swells || []).map((s) => {
    const l = Math.hypot(s.dir[0], s.dir[1]), k = (2 * Math.PI) / (s.length * P);
    return { kx: (s.dir[0] / l) * k, kz: (s.dir[1] / l) * k, w: (2 * Math.PI) / (s.period * 1000), a: s.weight };
  });
  const swellNorm = swellK.reduce((s, c) => s + c.a, 0) || 1;
  const wDir = (() => { const l = Math.hypot(wv.direction[0], wv.direction[1]); return [wv.direction[0] / l, wv.direction[1] / l]; })();
  const wSpacing = wv.spacing * P, wSpeed = wv.speed * P / 1000;   // единиц в мс

  // луч курсора: на сколько уезжает точка на земле, если плитка выше покоя на 1 единицу
  const rayK = [zA[0] / zA[1], zA[2] / zA[1]];

  // волна в точке (x, z) в момент now: −1…1 (ocean) или 0…1 (spline)
  function waveAt(x, z, now) {
    let w = 0;
    if (waveOn && ocean) {
      // сумма бегущих синусоид: непрерывное колебание поля, а не переход, поэтому без кривых пары
      const tt = now - t0;
      for (let k = 0; k < swellK.length; k++) {
        const c = swellK[k];
        w += c.a * Math.sin(c.kx * x + c.kz * z - c.w * tt + k * 1.7);
      }
      w /= swellNorm;
    } else if (waveOn) {
      const d = x * wDir[0] + z * wDir[1];
      const span = wSpacing;
      const front = (now - t0) * wSpeed;
      let tau = ((front - d) % span + span) % span / wSpeed;   // мс с прихода гребня
      if (tau < wv.upMs) w = easeIn(tau / wv.upMs);
      else if (tau < wv.upMs + wv.downMs) w = 1 - easeOut((tau - wv.upMs) / wv.downMs);
    }
    return w;
  }

  /* образы: плитки собираются в фигуру, когда курсора на поле нет (правило 38 — источник эффекта: отсутствие курсора) */
  // «Уменьшение движения»: волны нет, плитки образа не поднимаются — образ только проявляется контуром и гаснет
  const sh = o.shapes, shapesOn = sh.enabled && sh.list.length > 0;
  let seed = 0x2f6b1;   // свой генератор: одинаковые прогоны дают одинаковые кадры
  const rnd = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
  const topRest = SPLINE.icon.baseY + SPLINE.tile.depth;
  function startShape(now) {
    const tile = o.tilePx(W, H);
    const size = Math.min(sh.size * tile, 0.95 * W - tile, 0.95 * H - tile / 2), R = size / 2;
    // шаг решётки на экране: полшага ромба по горизонтали и ряд по вертикали
    const s0 = toScreen([0, topRest, 0]), s1 = toScreen([P, topRest, 0]);
    const la = Math.abs((s1[0] - s0[0]) / 2) * W, lb = Math.abs((s1[1] - s0[1]) / 2) * H;
    // следующая фигура, которая помещается (нарисованным в клетках нужен свой минимум)
    let f = null, crop = false;
    const fits = (g) => g && !(g.minTiles && size < g.minTiles * tile);
    // самая малая версия на телефоне: по центру экрана, крайние ромбы уходят за край не больше чем на четверть
    const fitsCrop = (g) => g && g.maxX * la + la / 2 <= W / 2
      && (g.maxY - g.minY + 2) * lb + tile / 2 <= 0.95 * H;
    for (let n = 0; n < sh.list.length && !f; n++) {
      shape.k = (shape.k + 1) % sh.list.length;
      const g = SHAPES[sh.list[shape.k]];
      f = fits(g) ? g : fits(g && g.small) ? g.small : null;   // не влезает — малая версия
      if (!f && fitsCrop(g && g.tiny)) { f = g.tiny; crop = true; }
    }
    if (!f) { shape.t = now; return; }   // ни одна фигура не помещается: пропускаем круг
    // место — случайное, с запасом в плитку от краёв (поднятые плитки рисуются выше своего места);
    // центр притягивается к центру ближайшей плитки, чтобы фигура складывалась симметрично
    const mx = R + tile / 2, my = R + tile / 2;
    let cx = mx + rnd() * Math.max(0, W - 2 * mx), cy = my + rnd() * Math.max(0, H - 2 * my);
    if (crop) {
      // по горизонтали — центр экрана; по вертикали — случайно, от краёв фигуры до краёв экрана
      const top = (-f.minY + 1) * lb + tile / 2, bot = (f.maxY + 1) * lb;
      cx = W / 2; cy = top + rnd() * Math.max(0, H - top - bot);
    }
    const scr = new Float32Array(count * 2);
    let best = Infinity;
    for (let i = 0; i < count; i++) {
      const p = toScreen([offsets[i * 2], topRest, offsets[i * 2 + 1]]);
      scr[i * 2] = ((p[0] + 1) / 2) * W; scr[i * 2 + 1] = ((1 - p[1]) / 2) * H;
      const d = (scr[i * 2] - cx) ** 2 + (scr[i * 2 + 1] - cy) ** 2;
      if (d < best) best = d, shape.snap = i;
    }
    cx = scr[shape.snap * 2]; cy = scr[shape.snap * 2 + 1];
    let maxD = 1e-6;
    for (let i = 0; i < count; i++) {
      const u = (scr[i * 2] - cx) / R, v = -(scr[i * 2 + 1] - cy) / R;
      const ix = Math.round((scr[i * 2] - cx) / la), iy = Math.round((scr[i * 2 + 1] - cy) / lb);
      shapeMember[i] = f(u, v, ix, iy, la, lb) ? 1 : 0;
      shapeDelay[i] = Math.hypot(u, v);
      if (shapeMember[i]) maxD = Math.max(maxD, shapeDelay[i]);
    }
    // проявление волной от центра фигуры
    for (let i = 0; i < count; i++) shapeDelay[i] = shapeMember[i] ? (shapeDelay[i] / maxD) * sh.spreadInMs : 0;
    Object.assign(shape, { phase: 1, t: now, cx, cy, size });
  }
  function startOut(now, quick) {
    // растворение вразнобой; если пришёл курсор — быстрее, наведение важнее образа
    for (let i = 0; i < count; i++) { shapeFrom[i] = shapeV[i]; shapeDelay[i] = shapeMember[i] ? rnd() * sh.spreadOutMs * (quick ? 0.3 : 1) : 0; }
    shape.phase = 3; shape.t = now;
  }
  // курсор на поле и двигался недавно
  const pointerActive = (now) => pointer !== null && now - pointerT < o.cursorIdleMs;

  function updateShape(now) {
    if (!shapesOn) return;
    const idle = !pointerActive(now);
    if (!idle) shape.lastActive = now;
    switch (shape.phase) {
      case 0:
        if (idle && now - shape.lastActive >= sh.idleMs && (shape.first || now - shape.t >= sh.gapMs)) { shape.first = false; startShape(now); }
        break;
      case 1:
        if (!idle) startOut(now, true);
        else if (now - shape.t >= sh.spreadInMs + sh.inMs) { shape.phase = 2; shape.t = now; }
        break;
      case 2:
        if (!idle || now - shape.t >= sh.holdMs) startOut(now, !idle);
        break;
      case 3:
        if (now - shape.t >= sh.spreadOutMs + sh.outMs) { shape.phase = 0; shape.t = now; shapeMember.fill(0); }
        break;
    }
    for (let i = 0; i < count; i++) {
      if (!shapeMember[i] || shape.phase === 0) { shapeV[i] = 0; continue; }
      const p = clamp01((now - shape.t - shapeDelay[i]) / (shape.phase === 3 ? sh.outMs : sh.inMs));
      shapeV[i] = shape.phase === 1 ? easeIn(p) : shape.phase === 2 ? 1 : shapeFrom[i] * (1 - easeOut(p));
    }
  }

  /* ---------- поток: поле едет вверх, отдельные плитки загораются и уходят вверх с разгоном ---------- */
  const between = ([a, b]) => a + (b - a) * rnd();
  // путь при наборе скорости: интеграл кривой «вперёд» — скорость растёт по кривой владельца, путь её накапливает
  const FI = (() => { const n = 256, t = new Float32Array(n + 1); let acc = 0; for (let k = 1; k <= n; k++) { acc += (easeIn((k - 1) / n) + easeIn(k / n)) / (2 * n); t[k] = acc; } return t; })();
  const fint = (p) => { if (p <= 0) return 0; if (p >= 1) return FI[256]; const x = p * 256, k = Math.floor(x); return FI[k] + (FI[k + 1] - FI[k]) * (x - k); };
  // насколько близко текст: 1 — плитка уже у рамки, 0 — дальше calmPx от неё
  const calmAt = (x, y) => {
    let m = 0;
    for (const r of flowRects) {
      const dx = Math.max(r[0] - x, 0, x - r[2]), dy = Math.max(r[1] - y, 0, y - r[3]);
      const v = 1 - Math.min(1, Math.max(0, Math.hypot(dx, dy) - tileHalfPx) / FL.calmPx);
      if (v > m) m = v;
    }
    return m * m * (3 - 2 * m);
  };
  const px2 = (x, y, z) => { const sp = toScreen([x, y, z]); return [((sp[0] + 1) / 2) * W, ((1 - sp[1]) / 2) * H]; };
  function flowLayout() {
    const l = Math.hypot(yA[0], yA[2]);
    flowE = [yA[0] / l, yA[2] / l];                        // «вверх по экрану» на земле: при повороте 45° — диагональ сетки
    const ex = flowE[0], ez = flowE[1], step = P * Math.SQRT2, colW = P / Math.SQRT2;
    flowSpeed = (FL.speedRows * step) / 1000;              // единиц в мс
    tileHalfPx = (SPLINE.tile.size * Math.SQRT1_2) / worldPerPx;
    fA0 = new Float32Array(count); fStart = new Float32Array(count); fSpan = new Float32Array(count);
    fBx = new Float32Array(count); fBz = new Float32Array(count); fWrap = new Int32Array(count); fCol = new Int32Array(count);
    sinkV = new Float32Array(count); sinkT = new Float64Array(count).fill(-1); flowLift = new Float32Array(count);
    const cols = new Map();
    for (let i = 0; i < lattice; i++) {
      const x = offsets[i * 2], z = offsets[i * 2 + 1], a = x * ex + z * ez, b = x * ez - z * ex, c = Math.round(b / colW);
      fCol[i] = c; fA0[i] = a; fBx[i] = ez * b; fBz[i] = -ex * b;
      const g = cols.get(c);
      if (!g) cols.set(c, { min: a, max: a, n: 1 }); else { g.n++; if (a < g.min) g.min = a; if (a > g.max) g.max = a; }
    }
    fl.gaps = 0;
    for (const g of cols.values()) { g.rows = Math.round((g.max - g.min) / step) + 1; if (g.rows !== g.n) fl.gaps += g.rows - g.n; }
    for (let i = 0; i < lattice; i++) { const g = cols.get(fCol[i]); fStart[i] = g.min; fSpan[i] = g.rows * step; fA0[i] -= g.min; }
    fl.cols = cols.size;
    fly.length = 0; spare.length = 0; gone.length = 0; fl.nextAt = -1;
    for (let k = lattice; k < count; k++) spare.push(k);
    flowRects = typeof FL.calm === 'function' ? FL.calm() : [];
  }
  const alongAt = (i, t) => { const u = fA0[i] + flowSpeed * (t - t0); return fStart[i] + (u - Math.floor(u / fSpan[i]) * fSpan[i]); };
  // путь летящей плитки сверх течения поля через tau мс после начала хода: скорость набирается по кривой «вперёд», дальше ровно
  const relOf = (f, tau) => (tau <= 0 ? 0 : tau < FL.rampMs ? f.v * FL.rampMs * fint(tau / FL.rampMs) : f.v * (FL.rampMs * FI[256] + tau - FL.rampMs));
  // обратное: через сколько мс после начала хода плитка прошла путь d — так контур шлейфа знает, когда он оставлен
  const tauOf = (f, d) => {
    const ramp = f.v * FL.rampMs * FI[256];
    if (d >= ramp) return FL.rampMs + (d - ramp) / f.v;
    const y = d / (f.v * FL.rampMs);
    let lo = 0, hi = 1;
    for (let k = 0; k < 24; k++) { const m = (lo + hi) / 2; if (fint(m) < y) lo = m; else hi = m; }
    return ((lo + hi) / 2) * FL.rampMs;
  };
  // Шлейф считается от часов, а не копится по кадрам: контур k оставлен в тот миг, когда плитка прошла k рядов.
  // Поэтому кадр на любом времени выходит одинаковым, как бы часы до него ни шли.
  function trailOf(f, now, endTau) {
    const ex = flowE[0], ez = flowE[1], step = P * Math.SQRT2 * TR.everyRows, back = P * Math.SQRT2 * TR.backRows;
    const tauNow = Math.min(now - f.t0 - FL.startAfterMs, endTau);
    if (tauNow < 0) return;
    for (let k = Math.floor(relOf(f, tauNow) / step); k >= 0 && nGhost < GH_MAX; k--) {
      const te = f.t0 + FL.startAfterMs + tauOf(f, k * step), p = (now - te) / TR.lifeMs;
      if (p >= 1) break;                                                   // старше — уже растаяли
      const e = easeIn(clamp01(p));
      const a = f.a0 + flowSpeed * (now - f.t0) + k * step - back * e;     // оставлен над плиткой, едет с полем и съезжает на ряд ниже
      const x = f.bx + ex * a, z = f.bz + ez * a;
      const y0 = SPLINE.icon.liftY * easeIn(clamp01((te - f.t0) / FL.igniteMs));   // высота плитки в тот миг
      const y = y0 + (TR.landY - y0) * e;
      const [px, py] = px2(x, topRest + y, z);
      const m = calmAt(px, py);                                            // у текста шлейфа нет
      const al = (1 - easeOut(clamp01(p))) * (1 - m);
      if (al <= 0.003) continue;
      gOff[nGhost * 2] = x; gOff[nGhost * 2 + 1] = z;
      gDyn[nGhost * 3] = 0; gDyn[nGhost * 3 + 1] = y; gDyn[nGhost * 3 + 2] = al;
      ghosts.push({ k, te: te - t0, p, px, py, y, a: al, m, slot: f.slot });
      nGhost++;
    }
  }
  function spawnFlyer(ts) {
    if (!spare.length) return;
    // на телефоне текст занимает весь экран, свободного места под взлёт нет: тогда плитка стартует и под текстом,
    // но там она тлеет на половине подъёма и вспыхивает только в просветах
    const cand = [], under = [];
    for (let i = 0; i < lattice; i++) {
      if (sinkT[i] >= 0 || phase[i] !== 0 || liftV[i] > 0) continue;
      const [px, py] = px2(offsets[i * 2], topRest, offsets[i * 2 + 1]);
      if (px < W * 0.03 || px > W * 0.97 || py < H * FL.from[0] || py > H * FL.from[1]) continue;
      let busy = false; for (const f of fly) if (f.col === fCol[i]) { busy = true; break; }
      if (busy) continue;
      if (calmAt(px, py) > 0.02) under.push(i); else cand.push(i);
    }
    const pool = cand.length ? cand : under;
    if (!pool.length) return;
    const i = pool[Math.floor(rnd() * pool.length)], inst = spare.pop();
    const pxMs = (H + 160) / (between(FL.crossS) * 1000);                 // крейсерский ход на экране, px в мс
    fly.push({ inst, slot: i, col: fCol[i], bx: fBx[i], bz: fBz[i], a0: alongAt(i, ts), t0: ts, pxMs,
      v: (pxMs * worldPerPx) / Math.sin(el) - flowSpeed, px: 0, py: 0, m: 0 });
    sinkT[i] = ts + FL.regrowDelayMs; sinkV[i] = FL.sink;                 // место пустеет: замена выедет снизу чуть позже
    fl.born++;
  }
  function flowStep(now) {
    // часы пошли назад (после остановленных часов проверки) — вылеты и пустые места начинаются заново
    if (now < fl.last - 1) {
      for (const f of fly) { offsets[f.inst * 2] = 1e7; offsets[f.inst * 2 + 1] = 1e7; flowLift[f.inst] = 0; spare.push(f.inst); }
      fly.length = 0; gone.length = 0; sinkT.fill(-1); fl.nextAt = -1;
    }
    fl.last = now;
    const s = flowSpeed * (now - t0), ex = flowE[0], ez = flowE[1];
    for (let i = 0; i < lattice; i++) {
      const u = fA0[i] + s, k = Math.floor(u / fSpan[i]);
      // ушла за верх — возвращается снизу новой плиткой, без прежнего состояния
      if (k !== fWrap[i]) { fWrap[i] = k; liftV[i] = 0; phase[i] = 0; sinkT[i] = -1; }
      const a = fStart[i] + (u - k * fSpan[i]);
      offsets[i * 2] = fBx[i] + ex * a; offsets[i * 2 + 1] = fBz[i] + ez * a;
      let sk = 0;
      if (sinkT[i] >= 0) { const p = (now - sinkT[i]) / FL.regrowMs; if (p >= 1) sinkT[i] = -1; else sk = FL.sink * (1 - easeIn(clamp01(p))); }
      sinkV[i] = sk;
    }
    if (fl.nextAt < 0) fl.nextAt = now + 700;
    for (let g = 0; fl.nextAt <= now && g < 4; g++) { if (fly.length < maxFly) spawnFlyer(fl.nextAt); fl.nextAt += between(FL.gapMs); }
    if (fl.nextAt < now) fl.nextAt = now;
    const liftY = SPLINE.icon.liftY;
    for (let k = fly.length - 1; k >= 0; k--) {
      const f = fly[k], t = now - f.t0, tau = t - FL.startAfterMs;
      const rel = relOf(f, tau);
      const a = f.a0 + flowSpeed * t + rel, x = f.bx + ex * a, z = f.bz + ez * a;
      const [px, py] = px2(x, topRest + liftY, z);
      if (py < -(tileHalfPx + 24) || t < 0) {                              // ушла за верх: запасная плитка свободна
        offsets[f.inst * 2] = 1e7; offsets[f.inst * 2 + 1] = 1e7; flowLift[f.inst] = 0; liftV[f.inst] = 0; phase[f.inst] = 0;
        // когда именно она пересекла верх, считаем по пути, а не по кадру: последние контуры шлейфа дотаивают без неё
        if (TR.enabled && t >= 0) {
          const pyNow = (y) => px2(f.bx + ex * y, topRest + liftY, f.bz + ez * y)[1];
          const edge = -(tileHalfPx + 24), py0 = pyNow(f.a0 + flowSpeed * t), perUnit = (pyNow(f.a0 + flowSpeed * t + 1000) - py0) / 1000;
          const endTau = perUnit < 0 ? Math.min(tau, tauOf(f, Math.max(0, (edge - py0) / perUnit))) : tau;
          gone.push({ f, endTau, until: f.t0 + FL.startAfterMs + endTau + TR.lifeMs });
        }
        spare.push(f.inst); fly.splice(k, 1); fl.done++; continue;
      }
      offsets[f.inst * 2] = x; offsets[f.inst * 2 + 1] = z;
      f.px = px; f.py = py; f.m = calmAt(px, py);
      // у текста плитка гаснет до половины подъёма: ниже половины материал не светится, а над соседями она ещё проходит
      flowLift[f.inst] = easeIn(clamp01(t / FL.igniteMs)) * (1 - 0.5 * f.m);
    }
    nGhost = 0; ghosts.length = 0;
    if (TR.enabled) {
      for (let k = gone.length - 1; k >= 0; k--) { if (now >= gone[k].until) gone.splice(k, 1); else trailOf(gone[k].f, now, gone[k].endTau); }
      for (const f of fly) trailOf(f, now, Infinity);
    }
  }

  function update(now) {
    updateShape(now);
    if (sceneCb) sceneCb(now, sceneV, pointerActive(now), colV, ext);
    if (flowOn) flowStep(now);
    else if (ext.move) { const s = ext.shift; for (let i = 0; i < count * 2; i++) offsets[i] = baseOff[i] + s[i]; }
    const ptr = pointerActive(now) ? pointer : null;
    for (let i = 0; i < count; i++) {
      const x = offsets[i * 2], z = offsets[i * 2 + 1];
      const w = waveAt(x, z, now);

      // Курсор ловит плитку там, где она была нарисована на волне, когда курсор двигался в последний раз.
      // Пока курсор стоит, место попадания не уезжает вместе с волной, и горящая плитка не гаснет под ним
      // (жалоба владельца 26.11.2026: «через 2–3 секунды простоя плитка гаснет»).
      const wp = waveOn ? waveAt(x, z, pointerT) : 0;
      const dy = !waveOn ? 0 : ocean ? wp * wv.swell : (1 - liftV[i]) * wp * wv.amplitude;
      const near = ptr && !(flowOn && (sinkV[i] > 1 || i >= lattice)) ? ((x - ptr[0] - rayK[0] * dy) ** 2 + (z - ptr[1] - rayK[1] * dy) ** 2 < R2) : false;
      let v = liftV[i];
      switch (phase[i]) {
        case 0: // покой
          if (near) { phase[i] = 1; liftFrom[i] = v; tStart[i] = now; }
          break;
        case 1: { // подъём — доходит до верха, даже если курсор уже ушёл
          const p = (now - tStart[i]) / o.riseMs;
          v = liftFrom[i] + (1 - liftFrom[i]) * easeIn(p);
          if (p >= 1) { v = 1; phase[i] = 2; }
          break;
        }
        case 2: // наверху, пока курсор на плитке
          if (!near) { phase[i] = 3; liftFrom[i] = v; tStart[i] = now; }
          break;
        case 3: { // падение и угасание
          if (near) { phase[i] = 1; liftFrom[i] = v; tStart[i] = now; break; }
          const p = (now - tStart[i]) / o.fallMs;
          v = liftFrom[i] * (1 - easeOut(p));
          if (p >= 1) { v = 0; phase[i] = 0; }
          break;
        }
      }
      liftV[i] = v;
      let lv = sceneV[i] > v ? sceneV[i] : v;
      if (flowOn && flowLift[i] > lv) lv = flowLift[i];
      dyn[i * 3] = lv;
      // поток: канал волны несёт высоту в единицах — зыбь, если включена, минус глубина замены
      dyn[i * 3 + 1] = flowOn ? (waveOn && ocean ? w * wv.swell : 0) - sinkV[i] : w;
      dyn[i * 3 + 2] = ext.shape[i] > shapeV[i] ? ext.shape[i] : shapeV[i];
    }
  }

  let soloIdx = -1;    // отладка: рисовать одну плитку на чёрном
  function draw() {
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(prog);
    gl.uniformMatrix4fv(U.uViewProj, false, viewProj);
    gl.uniform1f(U.uWaveTint, ocean ? 0 : 1);
    gl.uniform3f(U.uCol, o.columns.height, o.columns.hoverHeight, o.columns.enabled ? 1 : 0);
    gl.uniform1f(U.uColTop, o.columns.topFrom);
    gl.bindVertexArray(vao);
    let n = count;
    if (soloIdx >= 0) {
      n = 1;
      gl.bindBuffer(gl.ARRAY_BUFFER, offBuf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, offsets.subarray(soloIdx * 2, soloIdx * 2 + 2));
      gl.bindBuffer(gl.ARRAY_BUFFER, dynBuf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, dyn.subarray(soloIdx * 3, soloIdx * 3 + 3));
    } else {
      if (flowOn || ext.move) { gl.bindBuffer(gl.ARRAY_BUFFER, offBuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, offsets); }
      gl.bindBuffer(gl.ARRAY_BUFFER, dynBuf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, dyn);
      gl.bindBuffer(gl.ARRAY_BUFFER, colBuf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, colV);
    }
    // Гнёзда нужны только волне `spline`: она открывает их красный верх. В остальных режимах гнездо
    // под поднятой иконкой повторяет её силуэт на старом месте, и подъём читается как вытягивание
    // плитки в высоту. Без гнезда под иконкой — тёмная лунка, и плитка поднимается целиком.
    if (socketsOn) {
      const S = SPLINE.socket;
      setDepth(S.rest, S.hover);
      gl.uniform4f(U.uY, S.baseY, S.liftY, 0, 0);
      gl.uniform4f(U.uShape, 0, 0, 0, 0);
      // стенки гнезда совпадают со стенками иконки — отодвигаем по глубине, без мерцания
      gl.enable(gl.POLYGON_OFFSET_FILL);
      gl.polygonOffset(1, 8);
      gl.drawElementsInstanced(gl.TRIANGLES, geo.indices.length, gl.UNSIGNED_SHORT, 0, n);
      gl.disable(gl.POLYGON_OFFSET_FILL);
    }
    // иконки
    const I = SPLINE.icon;
    setDepth(I.rest, I.hover);
    // ocean: подъём наведения идёт поверх волны — плитка поднимается на liftY от того места, где она сейчас
    // (решение владельца 26.11.2026). spline: наведение гасит просадку, иначе иконка уходит в гнездо.
    gl.uniform4f(U.uY, I.baseY, o.columns.enabled ? 0 : I.liftY, flowOn ? 1 : waveOn ? (ocean ? wv.swell : wv.amplitude) : 0, ocean ? 0 : 1);
    gl.uniform4f(U.uShape, reduceMotion ? 0 : sh.lift, sh.outlinePx * worldPerPx, sh.outlineColor / 255, 1);
    gl.uniform1f(U.uGhost, 0);
    gl.drawElementsInstanced(gl.TRIANGLES, geo.indices.length, gl.UNSIGNED_SHORT, 0, n);
    // шлейф потока: контуры поверх поля; глубину не пишут, но проверяют — ближняя плитка их закрывает
    if (flowOn && nGhost > 0 && soloIdx < 0) {
      gl.bindVertexArray(gvao);
      gl.bindBuffer(gl.ARRAY_BUFFER, gOffBuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, gOff.subarray(0, nGhost * 2));
      gl.bindBuffer(gl.ARRAY_BUFFER, gDynBuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, gDyn.subarray(0, nGhost * 3));
      gl.uniform4f(U.uShape, 0, sh.outlinePx * worldPerPx, sh.outlineColor / 255, 1);
      gl.uniform1f(U.uGhost, 1);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
      gl.drawElementsInstanced(gl.TRIANGLES, geo.indices.length, gl.UNSIGNED_SHORT, 0, nGhost);
      gl.depthMask(true); gl.disable(gl.BLEND);
      gl.uniform1f(U.uGhost, 0);
    }
    gl.bindVertexArray(null);
  }

  function frame(now) {
    raf = requestAnimationFrame(frame);
    const dt = now - last; last = now;
    frames++; acc += dt;
    if (acc >= 1000) {
      fps = (frames * 1000) / acc; frames = 0; acc = 0;
      // просел кадр — уменьшаем плотность пикселей ступенями
      if (fps < 50 && dpr > o.minDpr) { slow++; if (slow >= 2) { dpr = Math.max(o.minDpr, dpr - 0.25); resizeCanvas(); slow = 0; } } else slow = 0;
      if (o.debug && api.onStats) api.onStats({ ...api.stats, fps });
    }
    update(frozen ?? now);
    draw();
    if (api.onFrame) api.onFrame(gl, frozen ?? now);   // отладка: чтение пикселей в том же кадре
  }

  const start = () => { if (!running) { running = true; last = performance.now(); raf = requestAnimationFrame(frame); } };
  const stop = () => { running = false; cancelAnimationFrame(raf); };
  let visible = true, lost = false;
  const sync = () => (visible && !document.hidden && !lost ? start() : stop());
  // Сброс WebGL: без preventDefault браузер контекст не вернёт; пока его нет, цикл стоит
  const onLost = (e) => { e.preventDefault(); lost = true; stop(); };
  const onRestored = () => { if (o.onContextRestored) o.onContextRestored(); };
  canvas.addEventListener('webglcontextlost', onLost);
  canvas.addEventListener('webglcontextrestored', onRestored);
  const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; sync(); });
  io.observe(host);
  document.addEventListener('visibilitychange', sync);
  const ro = new ResizeObserver(() => { if (lost) return; layout(); if (layoutCb) layoutCb(); if (!running) { update(performance.now()); draw(); } });
  ro.observe(host);

  layout();
  update(performance.now());
  draw();
  sync();

  const offsetsNow = () => offsets;
  const api = {
    canvas,
    get stats() { return { fps, dpr, count, vertices: geo.vertexCount * count * (socketsOn ? 2 : 1), triangles: (geo.indices.length / 3) * count * (socketsOn ? 2 : 1), tilePx: Math.round(o.tilePx(W, H)), reduceMotion }; },
    onStats: null,
    onFrame: null,
    /** Песочница идей: fn(now, v, pointerActive) пишет в v подъём каждой плитки 0…1 перед кадром. */
    set onScene(fn) { sceneCb = fn; },
    set onLayout(fn) { layoutCb = fn; },
    /** Песочница идей: экранные точки центров верха плиток в покое (CSS px), шаг решётки на экране, мировые шаги. */
    get grid() {
      const top = SPLINE.icon.baseY + SPLINE.tile.depth, offsets = ext.move && baseOff ? baseOff : offsetsNow();
      const sx = new Float32Array(count), sy = new Float32Array(count), gi = new Int32Array(count), gj = new Int32Array(count);
      const colPx = new Float32Array(count), sizePx = new Float32Array(count), dist = new Float32Array(count);
      for (let i = 0; i < count; i++) {
        const p = toScreen([offsets[i * 2], top, offsets[i * 2 + 1]]);
        sx[i] = ((p[0] + 1) / 2) * W; sy[i] = ((1 - p[1]) / 2) * H;
        const pc = toScreen([offsets[i * 2], top + o.columns.height, offsets[i * 2 + 1]]);
        colPx[i] = sy[i] - ((1 - pc[1]) / 2) * H;
        sizePx[i] = persp ? (SPLINE.tile.size * pF / pAsp / p[2]) * W / 2 : o.tilePx(W, H) * (SPLINE.tile.size / P) ;
        dist[i] = Math.hypot(offsets[i * 2] - eye[0], offsets[i * 2 + 1] - eye[2]) / P;
        gi[i] = Math.round(offsets[i * 2] / P); gj[i] = Math.round(offsets[i * 2 + 1] / P);
      }
      const s0 = toScreen([0, top, 0]), s1 = toScreen([P, top, 0]), s2 = toScreen([0, top + SPLINE.icon.liftY, 0]);
      return { count, W, H, sx, sy, gi, gj, colPx, sizePx, dist, persp, la: Math.abs((s1[0] - s0[0]) / 2) * W, lb: Math.abs((s1[1] - s0[1]) / 2) * H,
        liftPx: Math.abs((s2[1] - s0[1]) / 2) * H, tilePx: o.tilePx(W, H) };
    },
    /** Отладка: образ — фаза (0 пауза, 1 проявление, 2 держим, 3 растворение), фигура, сколько плиток, где. */
    get shapeState() {
      let n = 0; for (let i = 0; i < count; i++) n += shapeMember[i];
      return { phase: shape.phase, name: shape.k >= 0 ? sh.list[shape.k] : null, tiles: n, cx: shape.cx, cy: shape.cy, size: shape.size };
    },
    /** Отладка: состояние видимых плиток — индекс сетки, подъём наведения, волна (−1…1). */
    get tiles() {
      const out = [];
      for (let i = 0; i < count; i++) {
        out.push({ i: Math.round(offsets[i * 2] / P), j: Math.round(offsets[i * 2 + 1] / P), lift: dyn[i * 3], wave: dyn[i * 3 + 1], shape: dyn[i * 3 + 2] });
      }
      return out;
    },
    /** Песочница идей: поток — ход поля и летящие плитки (экранные px от канваса). */
    get flow() {
      if (!flowOn) return { on: false };
      let holes = 0; for (let i = 0; i < lattice; i++) if (sinkT[i] >= 0) holes++;
      const rowPx = (P * Math.SQRT2 * Math.sin(el)) / worldPerPx;
      return { on: true, lattice, spare: spare.length, maxFly, cols: fl.cols, gaps: fl.gaps, born: fl.born, done: fl.done, holes, rowPx,
        speedPx: FL.speedRows * rowPx, tileHalfPx, rects: flowRects.length, opts: { igniteMs: FL.igniteMs, startAfterMs: FL.startAfterMs, rampMs: FL.rampMs, regrowDelayMs: FL.regrowDelayMs, regrowMs: FL.regrowMs },
        flyers: fly.map((f) => ({ t0: f.t0 - t0, px: f.px, py: f.py, m: f.m, cruisePx: f.pxMs * 1000, lift: flowLift[f.inst], slot: f.slot })),
        trail: { ...TR, tails: gone.length, outlinePx: sh.outlinePx, color: sh.outlineColor }, ghosts: ghosts.map((g) => ({ ...g })) };
    },
    /** Отладка: шлейф потока включён; выключить — получить тот же кадр без контуров для сравнения по пикселям. */
    set trailOn(v) { TR.enabled = !!v; },
    /** Песочница идей: начало часов поля — от него сцены считают своё время (freeze(ms) ставит часы на t0 + ms). */
    t0,
    pitch: P,
    /** Песочница идей: экранная точка центра верха плитки i в покое (CSS px) и глубина замены. */
    tileAt(i) { const p = px2(offsets[i * 2], topRest, offsets[i * 2 + 1]); return { px: p[0], py: p[1], sink: sinkV ? sinkV[i] : 0, lift: dyn[i * 3] }; },
    /** Песочница идей: насколько вытянута каждая плитка, 0…1 — то, что ушло в отрисовку. */
    get columns() { return Array.from(colV); },
    /** Отладка: экранная точка центра верха плитки, ближайшей к (px, py) в CSS px. */
    probe(px, py) {
      const r = canvas.getBoundingClientRect();
      const g = toGround((px / r.width) * 2 - 1, 1 - (py / r.height) * 2, SPLINE.icon.baseY + SPLINE.tile.depth);
      const i = Math.round(g[0] / P), j = Math.round(g[1] / P);
      const proj = (y) => { const s = toScreen([i * P, y, j * P]); return [(s[0] + 1) / 2 * r.width, (1 - s[1]) / 2 * r.height]; };
      const top0 = SPLINE.icon.baseY + SPLINE.tile.depth;
      return { rest: proj(top0), lifted: proj(top0 + SPLINE.icon.liftY), riseMs: o.riseMs, fallMs: o.fallMs };
    },
    /** Отладка: рисовать только плитку под точкой (CSS px); null — всё поле. */
    solo(px, py) {
      if (px == null) {
        soloIdx = -1;
        gl.bindBuffer(gl.ARRAY_BUFFER, offBuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, offsets);
        return -1;
      }
      const r = canvas.getBoundingClientRect();
      const g = toGround((px / r.width) * 2 - 1, 1 - (py / r.height) * 2, SPLINE.icon.baseY + SPLINE.tile.depth);
      let best = 0, bd = Infinity;
      for (let i = 0; i < count; i++) {
        const d = (offsets[i * 2] - g[0]) ** 2 + (offsets[i * 2 + 1] - g[1]) ** 2;
        if (d < bd) { bd = d; best = i; }
      }
      soloIdx = best;
      return best;
    },
    /** Отладка: остановить часы анимации на ms от старта (null — пустить снова). */
    freeze(ms) {
      frozen = ms == null ? null : t0 + ms;
      // рисуем сразу, не дожидаясь кадра: в фоновой панели кадры приходят редко
      const t = frozen ?? performance.now(); update(t); draw(); if (api.onFrame) api.onFrame(gl, t);
    },
    destroy() {
      stop(); io.disconnect(); ro.disconnect();
      pointerEl.removeEventListener('pointermove', onMove);
      pointerEl.removeEventListener('pointerdown', onMove);
      pointerEl.removeEventListener('pointerup', onUp);
      pointerEl.removeEventListener('pointercancel', onUp);
      document.removeEventListener('pointerout', onOut);
      document.removeEventListener('visibilitychange', sync);
      window.removeEventListener('blur', onBlur);
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
      if (!lost) gl.getExtension('WEBGL_lose_context')?.loseContext();
      canvas.remove();
    },
  };
  return api;
}
