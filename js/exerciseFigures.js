// Disegni schematici degli esercizi: figure stilizzate in SVG, tutte nello stesso stile,
// generate da una posa (angoli delle articolazioni) e da pochi oggetti di scena
// (palla, elastico, superficie instabile, bersaglio). Ogni esercizio ha una o due
// immagini (partenza e posizione finale). Le immagini non sono foto: servono a far
// capire la posizione, il testo dell'esercizio resta la guida.
import { exerciseLibrary } from './exerciseLibrary.js';

const G = 146; // linea del pavimento
const L = { to: 40, ua: 18, fa: 17, th: 30, sh: 28, ne: 5, hr: 7, ft: 7 };
const rad = (d) => (d * Math.PI) / 180;
const pt = (p, len, deg) => [p[0] + len * Math.cos(rad(deg)), p[1] - len * Math.sin(rad(deg))];
const n1 = (n) => Math.round(n * 10) / 10;
const pts = (a) => a.map((p) => `${n1(p[0])},${n1(p[1])}`).join(' ');
const poly = (a, cls) => `<polyline class="${cls}" points="${pts(a)}"/>`;
const deg = (r) => (r * 180) / Math.PI;
// Cinematica inversa a due segmenti: angoli [segmento 1, segmento 2] per arrivare a 'to' partendo da 'from'.
function ik(from, to, fwd = true, l1 = L.th, l2 = L.sh) {
  const dx = to[0] - from[0]; const dy = from[1] - to[1];
  const d = Math.min(Math.hypot(dx, dy), l1 + l2 - 0.01);
  const phi = Math.atan2(dy, dx);
  const A = Math.acos(Math.max(-1, Math.min(1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d))));
  const th = phi + (fwd ? A : -A);
  const k = [from[0] + l1 * Math.cos(th), from[1] - l1 * Math.sin(th)];
  const sh = Math.atan2(k[1] - to[1], to[0] - k[0]);
  return [deg(th), deg(sh)];
}
const legsTo = (pelvis, a1, a2, fwd = true) => [ik(pelvis, a1, fwd), ik(pelvis, a2 || [a1[0] - 5, a1[1]], fwd)];

// ------------------------------------------------------------------ corpo
// Forme di base del disegno (angoli in radianti, y verso l'alto).
const xy = (p) => `${n1(p[0])},${n1(p[1])}`;
const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const angle = (a, b) => Math.atan2(a[1] - b[1], b[0] - a[0]);
const off = (p, a, d) => [p[0] + d * Math.cos(a), p[1] - d * Math.sin(a)];
const circlePath = (c, r) => `M${n1(c[0] - r)},${n1(c[1])} a${n1(r)},${n1(r)} 0 1 0 ${n1(2 * r)},0 a${n1(r)},${n1(r)} 0 1 0 ${n1(-2 * r)},0 Z`;
// segmento affusolato tra due articolazioni
function capsule(a, b, ra, rb) {
  const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (d <= Math.abs(ra - rb) + 0.2) return circlePath(a, Math.max(ra, rb));
  const t = angle(a, b);
  const al = Math.acos((ra - rb) / d);
  return `M${xy(off(a, t + al, ra))} L${xy(off(b, t + al, rb))} A${n1(rb)},${n1(rb)} 0 ${2 * al > Math.PI ? 1 : 0} 1 ${xy(off(b, t - al, rb))} L${xy(off(a, t - al, ra))} A${n1(ra)},${n1(ra)} 0 ${2 * al < Math.PI ? 1 : 0} 1 ${xy(off(a, t + al, ra))} Z`;
}
// contorno morbido che passa per tutti i punti
function smooth(points) {
  const n = points.length;
  let d = `M${xy(points[0])}`;
  for (let i = 0; i < n; i++) {
    const [p0, p1, p2, p3] = [-1, 0, 1, 2].map((k) => points[(i + k + n) % n]);
    d += ` C${xy([p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6])} ${xy([p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6])} ${xy(p2)}`;
  }
  return d + ' Z';
}

function body(p) {
  const j = {};
  j.pelvis = p.pelvis;
  j.sh = pt(p.pelvis, L.to, p.torso);
  const hd = p.headDir ?? p.torso;
  j.neck = pt(j.sh, L.ne, hd);
  j.head = pt(j.neck, L.hr, hd);
  // roll: corpo di fronte ma sdraiato sul fianco, spalle e anche si spostano di traverso al busto
  const aside = (c, d) => (p.roll ? off(c, rad(p.torso + 90), d) : [c[0] + d, c[1]]);
  const sN = p.front ? aside(j.sh, p.roll ? 6 : 8) : j.sh;
  const sF = p.front ? aside(j.sh, p.roll ? -6 : -8) : j.sh;
  const hN = p.front ? aside(j.pelvis, 5) : j.pelvis;
  const hF = p.front ? aside(j.pelvis, -5) : j.pelvis;
  const arm = (a, from) => {
    if (!a) return null;
    if (a.reach) {
      // il gomito si piega quanto serve perché la mano arrivi sul punto; oltre la portata il braccio resta teso
      const options = [true, false].map((bend) => {
        const [a1, a2] = ik(from, a.reach, bend, L.ua, L.fa);
        const e = pt(from, L.ua, a1);
        return [from, e, pt(e, L.fa, a2)];
      });
      // di profilo il gomito va verso il basso, di fronte verso l'esterno
      const score = ([, e]) => (p.front ? (from[0] >= j.sh[0] ? e[0] : -e[0]) : e[1]);
      return score(options[0]) >= score(options[1]) ? options[0] : options[1];
    }
    const e = pt(from, L.ua, a[0]);
    return [from, e, pt(e, L.fa, a[1])];
  };
  const leg = (l, from) => {
    if (!l) return null;
    const k = pt(from, L.th, l[0]);
    const a = pt(k, L.sh, l[1]);
    return [from, k, a, p.front ? pt(a, L.ft, l[0] < 270 ? 200 : 340) : pt(a, L.ft, l[1] + 90)];
  };
  const aN = arm((p.arms || [])[0], sN);
  const aF = arm((p.arms || [])[1], sF);
  const lN = leg((p.legs || [])[0], hN);
  const lF = leg((p.legs || [])[1], hF);
  j.handN = aN && aN[2]; j.elbowN = aN && aN[1]; j.handF = aF && aF[2];
  j.footN = lN && lN[2]; j.footF = lF && lF[2]; j.kneeN = lN && lN[1]; j.kneeF = lF && lF[1]; j.elbowF = aF && aF[1];
  j.shN = sN;
  // Disegno anatomico: arti affusolati, busto sagomato, profilo del viso, vestiti e scarpe.
  const side = !p.front;
  const shape = (cls, ...ds) => ds.map((d) => `<path class="fx-o" d="${d}"/>`).join('') + ds.map((d) => `<path class="${cls}" d="${d}"/>`).join('');
  const flat = (cls, d) => `<path class="${cls}" d="${d}"/>`;
  // ombra leggera sul lato posteriore dell'arto, per dare volume
  const shade = (a, b, ra, rb) => {
    const back = angle(a, b) - Math.PI / 2;
    return side ? flat('fx-shade', capsule(off(a, back, ra * 0.45), off(b, back, rb * 0.45), ra * 0.45, rb * 0.45)) : '';
  };
  const legSvg = (l, far) => {
    if (!l) return '';
    const [hip, knee, ankle, toe] = l;
    const skin = far ? 'fx-s2' : 'fx-s1';
    const belly = off(lerp(knee, ankle, 0.34), angle(knee, ankle) - Math.PI / 2, side ? 1 : 0);
    const thigh = side ? 7.4 : 6;
    let out = shape(skin, capsule(hip, knee, thigh, 4.1), capsule(knee, belly, 4.3, 4.8), capsule(belly, ankle, 4.8, 2.5));
    if (!far) out += shade(hip, knee, thigh, 4.1) + shade(knee, ankle, 4.6, 2.5);
    out += shape(far ? 'fx-h2' : 'fx-h1', capsule(hip, lerp(hip, knee, 0.56), thigh + 0.5, side ? 5.8 : 5));
    const dir = angle(ankle, toe);
    const heel = off(ankle, dir + Math.PI, 2.4);
    const down = Math.sin(dir + Math.PI / 2) < 0 ? dir + Math.PI / 2 : dir - Math.PI / 2;
    out += shape(far ? 'fx-z2' : 'fx-z1', capsule(heel, toe, 3.7, 2.6));
    out += `<path class="fx-sole" d="M${xy(off(heel, down, 3.3))} L${xy(off(toe, down, 2.3))}"/>`;
    return out;
  };
  const armSvg = (a, far) => {
    if (!a) return '';
    const [from, elbow, hand] = a;
    const skin = far ? 'fx-s2' : 'fx-s1';
    const dir = angle(elbow, hand);
    const wrist = lerp(elbow, hand, 0.82);
    let out = shape(skin, capsule(from, elbow, 4.6, 3.2), capsule(elbow, wrist, 3.4, 2.1));
    out += shape(skin, capsule(wrist, off(hand, dir, 2.6), 2.5, 1.9), capsule(wrist, off(hand, dir + 0.95, 2.6), 1.5, 1.1));
    if (!far) out += shade(from, elbow, 4.6, 3.2);
    out += shape(far ? 'fx-t2' : 'fx-t1', capsule(from, lerp(from, elbow, 0.56), 5.2, 4.1));
    return out;
  };
  // busto: larghezze davanti e dietro lungo l'asse bacino-spalle
  const axis = angle(j.pelvis, j.sh);
  const at = (u, d, dir) => off(lerp(j.pelvis, j.sh, u), axis + dir, d);
  const profile = side
    ? [[-0.1, 4, 6], [0.04, 6.2, 8], [0.32, 5.6, 5.4], [0.68, 8.8, 7.4], [0.93, 6.6, 7], [1.1, 2.6, 3.6]]
    : [[-0.1, 5, 5], [0.04, 7.8, 7.8], [0.32, 7, 7], [0.68, 10.4, 10.4], [0.95, 11.8, 11.8], [1.1, 5, 5]];
  const slice = (from, to) => {
    const rows = profile.slice(from, to);
    return smooth([...rows.map(([u, f]) => at(u, f, -Math.PI / 2)), ...rows.slice().reverse().map(([u, , b]) => at(u, b, Math.PI / 2))]);
  };
  const hips = slice(0, 3);
  const trunk = shape('fx-s1', slice(0, 6)) + flat('fx-h1', hips) + shape('fx-t1', slice(2, 6))
    + (side ? flat('fx-shade', capsule(at(0.34, 3.4, Math.PI / 2), at(0.9, 4.2, Math.PI / 2), 2, 3)) : '');
  // testa: coordinate locali (avanti, in alto) ruotate secondo l'inclinazione del capo
  const fwd = rad(hd - 90);
  const up = rad(hd);
  const loc = (x, y) => [j.head[0] + x * Math.cos(fwd) + y * Math.cos(up), j.head[1] - x * Math.sin(fwd) - y * Math.sin(up)];
  const outline = (list) => smooth(list.map(([x, y]) => loc(x, y)));
  const neckSvg = shape('fx-s1', capsule(lerp(j.pelvis, j.sh, 0.96), j.head, 3.6, 3.1));
  const eye = (x) => `<circle class="fx-eye" cx="${n1(loc(x, 0.6)[0])}" cy="${n1(loc(x, 0.6)[1])}" r="0.95"/>`;
  const headSvg = side
    ? shape('fx-s1', outline([[0, 8.4], [4.6, 7.2], [6.6, 3.6], [6.6, 1.4], [8.8, -1.2], [6.8, -2.2], [6.6, -3.8], [5.4, -6.6], [1.8, -7.4], [-2.6, -5.4], [-6.4, -2.6], [-7.6, 1.8], [-5.2, 6.6]]))
      + flat('fx-r', outline([[5.6, 4.4], [5, 8], [0, 9.6], [-5.6, 8], [-8.6, 2.4], [-7.8, -3.2], [-4.8, -4.4], [-3.4, -1], [-1.4, 2.8], [2, 4.4]]))
      + eye(4.6) + `<circle class="fx-ear" cx="${n1(loc(-1.6, -0.6)[0])}" cy="${n1(loc(-1.6, -0.6)[1])}" r="1.5"/>`
    : shape('fx-s1', outline([[0, 8.6], [5, 6.8], [6.8, 2], [6.2, -2.6], [3.8, -6.4], [0, -7.8], [-3.8, -6.4], [-6.2, -2.6], [-6.8, 2], [-5, 6.8]]))
      + flat('fx-r', outline([[-7.2, 0.6], [-6.8, 6.8], [0, 10], [6.8, 6.8], [7.2, 0.6], [5.4, 3.8], [1.6, 5.2], [-3, 5], [-5.6, 3]]))
      + eye(2.6) + eye(-2.6)
      + `<path class="fx-mouth" d="M${xy(loc(-2, -3.6))} Q${xy(loc(0, -4.8))} ${xy(loc(2, -3.6))}"/>`;

  const mark = (p.hl || []).map((h) => hlSvg(h, j, p)).join('');
  const lower = (l) => (l ? shape('fx-h1', capsule(l[0], lerp(l[0], l[1], 0.56), 7.9, 5.8)) : '');
  let s = '';
  if (side) {
    s += armSvg(aF, true) + legSvg(lF, true) + neckSvg + trunk + headSvg;
    s += legSvg(lN, false) + flat('fx-h1', hips) + (lN ? '' : lower(lF)) + armSvg(aN, false);
  } else {
    s += legSvg(lF, false) + legSvg(lN, false) + neckSvg + trunk + armSvg(aF, false) + armSvg(aN, false) + headSvg;
  }
  s += mark;
  return { s, j };
}

// Evidenziazione dei muscoli lavorati (rosso trasparente), sagomata sul corpo.
function hlSvg(name, j, p) {
  const red = (d) => `<path class="fx-hl" d="${d}"/>`;
  const side = !p.front;
  const front = Math.PI / 2;
  const muscle = (a, b, t1, t2, r1, r2, dir, d) => {
    const turn = angle(a, b) + dir;
    const shift = side ? d : 0;
    return red(capsule(off(lerp(a, b, t1), turn, shift), off(lerp(a, b, t2), turn, shift), r1, r2));
  };
  if (name === 'spalla') return muscle(j.shN || j.sh, j.elbowN || j.sh, 0, 0.32, 5, 3.4, 0, 0);
  if (name === 'core') return muscle(j.pelvis, j.sh, 0.12, 0.62, side ? 3.8 : 5.4, side ? 4.6 : 6.4, -front, 2.6);
  if (name === 'gluteo') return muscle(j.pelvis, j.sh, -0.02, 0.1, 5.6, 4.6, front, 3.2);
  if (name === 'quadricipite' && j.kneeN) return muscle(j.pelvis, j.kneeN, 0.22, 0.86, 3.8, 2.7, front, 2.3);
  if (name === 'ischiocrurali' && j.kneeN) return muscle(j.pelvis, j.kneeN, 0.22, 0.86, 3.8, 2.7, -front, 2.3);
  if (name === 'polpaccio' && j.kneeN && j.footN) return muscle(j.kneeN, j.footN, 0.14, 0.55, 3.5, 2.2, -front, 2);
  if (name === 'collo') return muscle(j.sh, j.neck, 0, 1, 3.4, 2.8, 0, 0);
  if (name === 'gomito' && j.elbowN) return red(circlePath(j.elbowN, 4.6));
  return '';
}

// ------------------------------------------------------------------- scena
const ball = (c, r = 14) => `<circle class="fx-prop fx-ball" cx="${n1(c[0])}" cy="${n1(c[1])}" r="${r}"/><path class="fx-prop" d="M${n1(c[0] - r * 0.6)},${n1(c[1] - r * 0.6)} q${n1(r * 0.5)},${n1(r * 0.55)} ${n1(r * 0.05)},${n1(r * 1.1)}"/>`;
const pad = (x, y, w = 34) => `<path class="fx-fill" d="M${n1(x - w / 2)},${n1(y)} A${n1(w / 2)},9 0 0 1 ${n1(x + w / 2)},${n1(y)} Z"/>`;
const band = (a, b) => `<line class="fx-acc fx-dash" x1="${n1(a[0])}" y1="${n1(a[1])}" x2="${n1(b[0])}" y2="${n1(b[1])}"/>`;
const arrow = (a, b) => {
  const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
  const h = (da) => [b[0] - 6 * Math.cos(ang + da), b[1] - 6 * Math.sin(ang + da)];
  const h1 = h(0.5); const h2 = h(-0.5);
  return `<line class="fx-acc" x1="${n1(a[0])}" y1="${n1(a[1])}" x2="${n1(b[0])}" y2="${n1(b[1])}"/><polyline class="fx-acc" points="${pts([h1, b, h2])}"/>`;
};
const arrow2 = (a, b) => arrow(a, b) + arrow(b, a);
const dot = (p, r = 4) => `<circle class="fx-dot" cx="${n1(p[0])}" cy="${n1(p[1])}" r="${r}"/>`;
const wall = (x) => `<line class="fx-wall" x1="${x}" y1="14" x2="${x}" y2="${G}"/>` + [30, 50, 70, 90, 110, 130].map((y) => `<line class="fx-wall" x1="${x}" y1="${y}" x2="${x + 7}" y2="${y - 7}"/>`).join('');
const target = (x, y) => `<circle class="fx-prop" cx="${x}" cy="${y}" r="9"/><circle class="fx-prop" cx="${x}" cy="${y}" r="4"/>`;
const laser = (a, b) => `<line class="fx-acc fx-dash" x1="${n1(a[0])}" y1="${n1(a[1])}" x2="${n1(b[0])}" y2="${n1(b[1])}"/>`;
const bottle = (h) => `<rect class="fx-prop fx-fillrect" x="${n1(h[0] - 3)}" y="${n1(h[1] - 11)}" width="6" height="12" rx="2"/>`;
const towel = (p) => `<rect class="fx-fill" x="${n1(p[0] - 4)}" y="${n1(p[1] - 6)}" width="8" height="12" rx="2"/>`;
const eyesClosed = (h) => `<path class="fx-acc" d="M${n1(h[0] + 1)},${n1(h[1] - 1)} q3,3 6,0"/>`;
const circ = (c, r = 11) => `<path class="fx-acc" d="M${n1(c[0] + r)},${n1(c[1])} A${r},${r} 0 1 1 ${n1(c[0] + r * 0.2)},${n1(c[1] - r * 0.98)}"/><polyline class="fx-acc" points="${pts([[c[0] + r * 0.2 - 1, c[1] - r * 0.98 - 5], [c[0] + r * 0.2 + 3, c[1] - r * 0.98], [c[0] + r * 0.2 - 3, c[1] - r * 0.98 + 3]])}"/>`;
const motion = (p) => [-6, 0, 6].map((d) => `<line class="fx-acc" x1="${n1(p[0] + d)}" y1="${n1(p[1] + 4)}" x2="${n1(p[0] + d)}" y2="${n1(p[1] + 11)}"/>`).join('');

// ------------------------------------------------------------------ pose
const stand = (x = 100, o = {}) => ({ pelvis: [x, G - 58], torso: 90, legs: [[270, 270], [270, 270]], arms: [[282, 285], null], ...o });
const stag = [[285, 262], [250, 268]]; // gamba opposta avanti
const lift = [[320, 265], [270, 270]]; // gamba del lato infortunato sollevata
const seat = (x = 92, o = {}) => ({ pelvis: [x, G - 28], torso: 90, legs: [[0, 270], [0, 270]], arms: [[282, 285], null], ...o });
const seatBall = (x = 92) => ball([x, G - 14]);
const supine = (o = {}) => ({ pelvis: [140, G - 6], torso: 180, legs: [[55, 305], [55, 305]], arms: [[90, 90], null], ...o });
const proneLie = (o = {}) => ({ pelvis: [135, G - 6], torso: 180, legs: [[0, 0], [0, 0]], arms: [[355, 355], null], ...o });
const front = (o = {}) => ({ front: true, pelvis: [100, G - 58], torso: 90, legs: [[262, 270], [278, 270]], arms: [[0, 90], [270, 270]], ...o });

// Corpo in appoggio sulle mani: spalla a altezza s, piedi a toeH oppure bacino su palla (pelvisY).
function prone(hx, s, o = {}) {
  const sh = [hx, G - s];
  let a; let pelvis;
  if (o.pelvisY != null) { pelvis = [0, o.pelvisY]; a = Math.asin(Math.max(-1, Math.min(1, (pelvis[1] - sh[1]) / L.to))); pelvis[0] = sh[0] - L.to * Math.cos(a); }
  else { a = Math.asin((s - (o.toeH ?? 0)) / (L.to + L.th + L.sh + L.ft * 0)); pelvis = [sh[0] - L.to * Math.cos(a), sh[1] + L.to * Math.sin(a)]; }
  const ang = deg(a);
  return { pelvis, torso: ang, legs: [[ang + 180, ang + 180], [ang + 180, ang + 180]], arms: o.arms || [[270, 270], null], headDir: o.headDir };
}
const quad = (hx, o = {}) => {
  const sh = [hx, G - 35];
  const a = Math.asin(5 / L.to);
  return { pelvis: [sh[0] - L.to * Math.cos(a), G - 30], torso: deg(a), legs: [[270, 180], [270, 180]], arms: o.arms || [[270, 270], null] };
};

// ------------------------------------------------------------ definizioni
const D = {};
const HL = {};
const hlFor = (id) => HL[id] || (/ginocchio|rotulea/.test(id) ? ['quadricipite'] : /spalla/.test(id) ? (/-(4[a-g]|hl-plank|hl-quadrupedia|hl-bracciata)/.test(id) ? ['spalla', 'core'] : ['spalla']) : []);
const def = (id, ...frames) => { frames.forEach((f) => { if (f.pose && !f.pose.hl) f.pose.hl = hlFor(id); }); D[id] = frames; };
const fr = (pose, extra) => ({ pose, extra });

const S = (n) => 'spalla-sinex-' + n;

// 1 - controllo scapolare
def(S('1a'),
  fr(proneLie(), () => ''),
  fr(proneLie(), (j) => dot([j.sh[0] + 2, j.sh[1] - 7], 4) + arrow([j.sh[0] + 4, j.sh[1] - 13], [j.sh[0] + 18, j.sh[1] - 13])));
def(S('1b'),
  fr(seat(), (j) => seatBall(92) + arrow([j.head[0] + 2, j.head[1] - 14], [j.head[0] - 12, j.head[1] - 14])),
  fr(seat(), (j) => seatBall(92) + arrow([j.head[0] - 2, j.head[1] - 14], [j.head[0] + 12, j.head[1] - 14])));
def(S('1c'),
  fr(seat(), () => seatBall()),
  fr(seat(92, { arms: [[80, 80], [80, 80]] }), () => seatBall()));
def(S('1d'),
  fr(seat(92, { legs: [[10, 300], [0, 270]] }), () => seatBall()),
  fr(seat(92, { legs: [[10, 300], [0, 270]], arms: [[80, 80], [80, 80]] }), () => seatBall()));
def(S('1e'),
  fr(seat(92, { legs: [[10, 300], [0, 270]] }), (j) => seatBall() + band(j.footF, j.sh)),
  fr(seat(92, { legs: [[10, 300], [0, 270]], arms: [[80, 80], [80, 80]] }), (j) => seatBall() + band(j.footF, j.handN)));
def(S('1f'),
  fr(stand(90), (j) => band(j.footF, j.handN)),
  fr(stand(90, { arms: [[80, 80], [100, 100]] }), (j) => band(j.footF, j.handN)));
def(S('1g'),
  fr(stand(90, { legs: lift }), (j) => band(j.footF, j.handN)),
  fr(stand(90, { legs: lift, arms: [[80, 80], [100, 100]] }), (j) => band(j.footF, j.handN)));

// 2 e 3 - rotazioni (supino visto dall'alto)
function plan({ abd = 90, fore = 'neutra', towelOn = true, bandTo = null }) {
  return { plan: true, abd, fore, towelOn, bandTo };
}
function drawPlan(f) {
  const hd = [34, 64]; const sh = [64, 64];
  const e = [sh[0] + 22 * Math.sin(rad(f.abd) * 1) * (f.abd < 90 ? 0.7 : 0), sh[1] + 22 * (f.abd < 90 ? 0.8 : 1)];
  let s = `<circle class="fx-head" cx="${hd[0]}" cy="${hd[1]}" r="8"/>`;
  s += `<rect class="fx-prop" x="46" y="52" width="70" height="24" rx="10"/>`;
  s += poly([[116, 58], [150, 52], [180, 52]], 'fx-b fx-far') + poly([[116, 70], [150, 76], [180, 76]], 'fx-b fx-far');
  s += poly([[sh[0], sh[1] - 4], [sh[0], sh[1] - 18], [sh[0] + 30, sh[1] - 18]], 'fx-b fx-far');
  if (f.towelOn) s += `<rect class="fx-fill" x="${e[0] - 8}" y="${e[1] - 3}" width="16" height="6" rx="2"/>`;
  s += poly([[sh[0], sh[1] + 6], e], 'fx-b');
  let h;
  if (f.fore === 'straight') { s += poly([[sh[0], sh[1] + 6], [sh[0] + (e[0] - sh[0]) * 1.7, sh[1] + 6 + (e[1] - sh[1] - 6) * 1.7]], 'fx-b'); s += dot([sh[0] + 1, sh[1] + 1], 3.5); return s; }
  if (f.fore === 'IR') h = [e[0] + 20, e[1]];
  else if (f.fore === 'ER') h = [e[0] - 20, e[1]];
  else h = null;
  if (h) s += poly([e, h], 'fx-b');
  else s += `<circle class="fx-prop" cx="${e[0]}" cy="${e[1]}" r="5"/><circle class="fx-dot" cx="${e[0]}" cy="${e[1]}" r="1.6"/>`;
  if (f.bandTo && h) s += band(h, [f.bandTo, h[1]]);
  s += dot([sh[0] + 1, sh[1] + 1], 3.5);
  return s;
}
def(S('2a'), plan({ abd: 45 }), plan({ abd: 45, fore: 'IR' }));
def(S('2b'), plan({ abd: 45, fore: 'IR' }), plan({ abd: 45, fore: 'ER' }));
def(S('2c'), plan({ fore: 'neutra' }), plan({ fore: 'IR', bandTo: 192 }));
def(S('2d'), plan({ fore: 'neutra', towelOn: false }), plan({ fore: 'IR', towelOn: false }));
def(S('3c'), plan({ fore: 'neutra' }), plan({ fore: 'ER', bandTo: 8 }));

// rotazioni in piedi (visto di fronte)
const fa = (ua, fo) => front({ arms: [[ua, fo], [270, 270]] });
const fl = (ua, fo, far) => front({ legs: [[262, 270], [268, 215]], arms: [[ua, fo], [270, 270]], ...(far || {}) });
const anchor = (j, side) => band(j.handN, [side, j.handN[1]]) + `<circle class="fx-dot" cx="${side}" cy="${n1(j.handN[1])}" r="3"/>`;
def(S('2e'), fr(fa(0, 90), (j) => anchor(j, 8)), fr(fa(0, 270), (j) => anchor(j, 8)));
def(S('2f'), fr(fa(35, 90), (j) => anchor(j, 8)), fr(fa(35, 320), (j) => anchor(j, 8)));
def(S('2g'), fr(fl(35, 90), (j) => anchor(j, 8)), fr(fl(35, 320), (j) => anchor(j, 8)));
def(S('3e'), fr(fa(0, 270), (j) => anchor(j, 8)), fr(fa(0, 90), (j) => anchor(j, 8)));
def(S('3f'), fr(fa(35, 320), (j) => anchor(j, 8)), fr(fa(35, 90), (j) => anchor(j, 8)));
def(S('3g'), fr(fl(35, 320), (j) => anchor(j, 8)), fr(fl(35, 90), (j) => anchor(j, 8)));

// 4 - co-contrazione (push-up plus)
const protr = (j) => dot([j.sh[0] - 7, j.sh[1] - 6], 4) + arrow([j.sh[0] - 12, j.sh[1] - 12], [j.sh[0] + 2, j.sh[1] - 12]);
const bp = (hx, s, arms, extra) => prone(hx, s, { pelvisY: G - 31 - Math.max(0, s - 35), arms: arms || [[270, 270], null], ...(extra || {}) });
def(S('4a'),
  fr(bp(140, 35), (j) => ball([j.pelvis[0] - 14, G - 14])),
  fr(bp(140, 35), (j) => ball([j.pelvis[0] - 14, G - 14]) + protr(j)));
def(S('4b'),
  fr(bp(140, 35), (j) => ball([j.pelvis[0] - 14, G - 14]) + protr(j) + arrow2([j.sh[0] - 14, j.sh[1] + 22], [j.sh[0] - 36, j.sh[1] + 22])),
  fr(bp(140, 35), (j) => ball([j.pelvis[0] - 14, G - 14]) + protr(j) + arrow2([j.sh[0] - 14, j.sh[1] + 22], [j.sh[0] - 36, j.sh[1] + 22])));
const wallBall = () => wall(160) + ball([142, G - 96], 17);
const lean = (reachN, reachF) => ({ pelvis: [62, G - 58], torso: 72, legs: [[270, 270], [262, 268]], arms: [{ reach: reachN }, reachF ? { reach: reachF } : { reach: [125, G - 96] }] });
def(S('4c'),
  fr(lean([125, G - 96]), () => wallBall()),
  fr(lean([125, G - 96], [128, G - 126]), () => wallBall()));
def(S('4d'),
  fr(bp(130, 35), (j) => ball([j.pelvis[0] - 40, G - 14]) + protr(j)),
  fr(bp(160, 35), (j) => ball([j.pelvis[0] - 40, G - 14]) + protr(j)));
def(S('4e'),
  fr(bp(160, 35), (j) => ball([j.pelvis[0] - 40, G - 14]) + protr(j)),
  fr(bp(160, 25, [[225, 315], null]), (j) => ball([j.pelvis[0] - 40, G - 14])));
def(S('4f'),
  fr(bp(160, 25, [[225, 315], null]), (j) => ball([j.pelvis[0] - 40, G - 14])),
  fr(bp(160, 49, [[270, 270], null]), (j) => ball([j.pelvis[0] - 40, G - 14]) + motion([j.handN[0], j.handN[1] + 4])));
def(S('4g'),
  fr(prone(130, 22, { toeH: 0, arms: [[225, 315], null] }), () => ''),
  fr(prone(130, 52, { toeH: 17, arms: [[270, 270], null] }), (j) => motion([j.handN[0], j.handN[1] + 4]) + motion([j.footN ? j.footN[0] : 40, j.footN ? j.footN[1] + 4 : 140])));

// 5 - stabilità dinamica
const wallR = () => wall(192);
const rhythm = (h) => arrow2([h[0] - 6, h[1] + 12], [h[0] + 6, h[1] + 12]);
def(S('5a'), fr(seat(92, { arms: [[270, 0], [275, 355]] }), (j) => seatBall() + towel([j.elbowN[0] - 6, j.elbowN[1] + 1]) + arrow([j.handN[0] + 20, j.handN[1]], [j.handN[0] + 6, j.handN[1]])));
def(S('5b'), fr(seat(92, { arms: [[270, 0], null] }), (j) => seatBall() + towel([j.elbowN[0] - 6, j.elbowN[1] + 1]) + wallR() + band(j.handN, [192, j.handN[1]]) + rhythm(j.handN)));
def(S('5c'), fr(seat(92, { arms: [[270, 0], null], legs: [[10, 300], [0, 270]] }), (j) => seatBall() + towel([j.elbowN[0] - 6, j.elbowN[1] + 1]) + wallR() + band(j.handN, [192, j.handN[1]]) + rhythm(j.handN)));
def(S('5d'), fr(seat(92, { arms: [[300, 5], null] }), (j) => seatBall() + wallR() + band(j.handN, [192, j.handN[1]]) + rhythm(j.handN)));
def(S('5e'),
  fr(stand(90, { arms: [[290, 290], [255, 255]] }), (j) => band(j.handN, j.handF)),
  fr(stand(90, { arms: [[80, 80], [97, 97]] }), (j) => band(j.handN, j.handF) + arrow2([j.handN[0] + 4, j.handN[1] - 8], [j.handN[0] + 4, j.handN[1] - 18])));
const throwArm = [[30, 90], null];
def(S('5f'), fr(stand(110, { legs: stag, arms: throwArm }), (j) => wall(8) + band(j.handN, [8, j.handN[1]]) + bottle(j.handN) + rhythm(j.handN)));
def(S('5g'), fr(stand(110, { legs: [[320, 265], [262, 268]], arms: throwArm }), (j) => wall(8) + band(j.handN, [8, j.handN[1]]) + bottle(j.handN) + rhythm(j.handN)));

// 6 - propriocezione con palla
const sup = (arms) => supine({ arms });
const ballAt = (h, r = 11) => ball([h[0], h[1] - r], r);
def(S('6a'),
  fr(sup([[80, 150], [80, 150]]), (j) => ballAt(j.handN)),
  fr(sup([[90, 90], [90, 90]]), (j) => ballAt(j.handN)));
def(S('6b'),
  fr(sup([[80, 150], [80, 150]]), (j) => ballAt(j.handN) + eyesClosed(j.head)),
  fr(sup([[90, 90], [90, 90]]), (j) => ballAt(j.handN) + eyesClosed(j.head)));
def(S('6c'),
  fr(sup([[80, 150], [80, 140]]), (j) => ballAt(j.handN)),
  fr(sup([[90, 90], [88, 80]]), (j) => ballAt(j.handN)));
def(S('6d'),
  fr(sup([[90, 90], [88, 80]]), (j) => ballAt(j.handN)),
  fr(sup([[125, 125], [88, 80]]), (j) => ballAt(j.handN)));
const rect = (h) => `<path class="fx-acc" d="M${n1(h[0] - 7)},${n1(h[1] - 22)} h14 v8 h-14 z"/>`;
def(S('6e'),
  fr(stand(105, { legs: stag, arms: [[270, 0], null] }), (j) => ballAt(j.handN)),
  fr(stand(105, { legs: stag, arms: [[0, 0], null] }), (j) => ballAt(j.handN) + rect(j.handN)));
def(S('6f'),
  fr(stand(105, { legs: stag, arms: [[270, 0], null] }), (j) => ballAt(j.handN) + eyesClosed(j.head)),
  fr(stand(105, { legs: stag, arms: [[0, 0], null] }), (j) => ballAt(j.handN) + rect(j.handN) + eyesClosed(j.head)));
const lunge = { pelvis: [90, G - 40], torso: 90, legs: [[335, 275], [230, 215]], arms: [[0, 0], null] };
def(S('6g'),
  fr(stand(105, { legs: stag, arms: [[0, 0], null] }), (j) => ballAt(j.handN)),
  fr(lunge, (j) => ballAt(j.handN) + arrow([j.handN[0] + 4, j.handN[1] - 24], [j.handN[0] + 18, j.handN[1] - 24])));

// 7 - puntatore laser
const TH = G - 58; const TS = G - 98; const TO = G - 128;
const lz = (y, extra) => (j) => wall(176) + target(170, y) + laser(j.handN, [170, y]) + (extra ? extra(j) : '');
const rest = (x, pose, y) => fr(stand(x, pose || {}), () => wall(176) + target(170, y));
const reachFrame = (x, pose, y, extra) => fr({ ...stand(x, pose || {}), arms: [{ reach: [170, y] }, null] }, (j) => lz(y, extra)(j));
def(S('7a'), rest(125, null, TH), reachFrame(125, null, TH));
def(S('7b'), rest(125, null, TS), reachFrame(125, null, TS));
def(S('7c'), rest(125, null, TO), reachFrame(125, null, TO));
def(S('7d'), rest(125, { legs: stag }, TO), reachFrame(125, { legs: stag }, TO));
def(S('7e'), rest(125, { legs: lift }, TO), reachFrame(125, { legs: lift }, TO));
def(S('7f'), rest(125, { legs: lift }, TO), reachFrame(125, { legs: lift }, TO, (j) => bottle(j.handN)));
def(S('7g'),
  fr(stand(125), (j) => wall(176) + target(170, TO) + band(j.footF, j.handN)),
  fr({ ...stand(125), arms: [{ reach: [170, TO] }, null] }, (j) => wall(176) + target(170, TO) + laser(j.handN, [170, TO]) + band(j.footF, j.handN)));

// Esercizi di propriocezione per atleta high level
const toPad = (x, y) => ({ ...stand(x), arms: [{ reach: [162, y] }, null] });
def('spalla-hl-cerchi-90-instabile',
  fr(toPad(118, TS), (j) => wall(172) + `<ellipse class="fx-fill" cx="165" cy="${TS}" rx="5" ry="11"/>` + circ([150, TS - 18], 7)),
  fr(front({ arms: [[0, 0], [270, 270]] }), (j) => `<ellipse class="fx-fill" cx="${n1(j.handN[0] + 4)}" cy="${n1(j.handN[1])}" rx="5" ry="9"/>` + circ([j.handN[0] + 4, j.handN[1] - 17], 7)));
def('spalla-hl-perturbazioni-90',
  fr(toPad(118, TS), (j) => wall(172) + `<ellipse class="fx-fill" cx="165" cy="${TS}" rx="5" ry="11"/>` + arrow([j.elbowN[0] + 6, j.elbowN[1] - 22], [j.elbowN[0] + 6, j.elbowN[1] - 6]) + arrow([j.elbowN[0] - 8, j.elbowN[1] + 22], [j.elbowN[0] - 8, j.elbowN[1] + 6])),
  fr(front({ arms: [[0, 0], [270, 270]] }), (j) => `<ellipse class="fx-fill" cx="${n1(j.handN[0] + 4)}" cy="${n1(j.handN[1])}" rx="5" ry="9"/>` + arrow([j.elbowN[0], j.elbowN[1] - 22], [j.elbowN[0], j.elbowN[1] - 6]) + arrow([j.elbowN[0], j.elbowN[1] + 22], [j.elbowN[0], j.elbowN[1] + 6])));
def('spalla-hl-quadrupedia-instabile',
  fr(quad(120), (j) => pad(j.handN[0], G, 36)),
  fr(quad(132), (j) => pad(j.handN[0] - 10, G, 36) + arrow([j.sh[0] - 6, j.sh[1] - 22], [j.sh[0] + 10, j.sh[1] - 22])));
def('spalla-hl-quadrupedia-instabile-monolaterale',
  fr(quad(120), (j) => pad(j.handN[0], G, 36)),
  fr(quad(120, { arms: [[270, 270], [0, 0]] }), (j) => pad(j.handN[0], G, 36)));
def('spalla-hl-plank-instabile-mani',
  fr(prone(120, 35, { toeH: 0 }), (j) => pad(j.handN[0], G, 36)),
  fr(prone(120, 35, { toeH: 0 }), (j) => pad(j.handN[0], G, 36) + arrow2([j.sh[0] - 8, j.sh[1] - 20], [j.sh[0] + 8, j.sh[1] - 20])));
def('spalla-hl-plank-instabile-bacino',
  fr(bp(150, 35), (j) => ball([j.pelvis[0] - 8, G - 14])),
  fr(bp(150, 35), (j) => ball([j.pelvis[0] - 8, G - 14]) + arrow2([j.sh[0] - 8, j.sh[1] - 20], [j.sh[0] + 8, j.sh[1] - 20])));
def('spalla-hl-plank-instabile-piedi',
  fr(prone(150, 35, { toeH: 28 }), (j) => ball([j.footN[0] - 4, G - 14])),
  fr(prone(150, 35, { toeH: 28 }), (j) => ball([j.footN[0] - 4, G - 14]) + arrow2([j.sh[0] - 8, j.sh[1] - 20], [j.sh[0] + 8, j.sh[1] - 20])));
def('spalla-hl-bracciata-secco',
  fr(quad(120), (j) => pad(j.handN[0], G, 36) + circ([j.handN[0], G - 24], 7)),
  fr(prone(120, 35, { toeH: 0 }), (j) => pad(j.handN[0], G, 36) + circ([j.handN[0], G - 24], 7)));

// ---- Spalla: altri esercizi della libreria
const tbl = (x, y, w = 56) => `<line class="fx-prop" stroke-width="3" x1="${x}" y1="${y}" x2="${x + w}" y2="${y}"/><line class="fx-prop" x1="${x + 6}" y1="${y}" x2="${x + 6}" y2="${G}"/><line class="fx-prop" x1="${x + w - 6}" y1="${y}" x2="${x + w - 6}" y2="${G}"/>`;
const chair = (x) => `<line class="fx-prop" stroke-width="3" x1="${x - 16}" y1="${G - 27}" x2="${x + 18}" y2="${G - 27}"/><line class="fx-prop" x1="${x - 14}" y1="${G - 27}" x2="${x - 14}" y2="${G}"/><line class="fx-prop" x1="${x + 16}" y1="${G - 27}" x2="${x + 16}" y2="${G}"/><line class="fx-prop" x1="${x - 16}" y1="${G - 27}" x2="${x - 16}" y2="${G - 78}"/>`;
const stickL = (a, b) => `<line class="fx-stick" x1="${n1(a[0])}" y1="${n1(a[1])}" x2="${n1(b[0])}" y2="${n1(b[1])}"/>`;
const dumb = (h) => `<rect class="fx-prop fx-fillrect" x="${n1(h[0] - 6)}" y="${n1(h[1] - 3)}" width="12" height="6" rx="2"/>`;
const bar = (y) => `<line class="fx-prop" stroke-width="3.5" x1="60" y1="${y}" x2="140" y2="${y}"/>`;
const pulley = (p) => `<circle class="fx-prop" cx="${p[0]}" cy="${p[1]}" r="5"/><line class="fx-prop" x1="${p[0]}" y1="8" x2="${p[0]}" y2="${p[1] - 5}"/>`;
const kb = (h) => `<rect class="fx-prop fx-fillrect" x="${n1(h[0] - 3)}" y="${n1(h[1] - 3)}" width="6" height="6"/><circle class="fx-prop fx-fillrect" cx="${n1(h[0])}" cy="${n1(h[1] - 10)}" r="6"/>`;
const sideLie = (o = {}) => ({ pelvis: [140, G - 9], torso: 180, legs: [[20, 340], [10, 335]], arms: [[90, 10], null], ...o });
const benT = (o = {}) => ({ pelvis: [95, G - 58], torso: 35, legs: stag, arms: [[270, 270], { reach: [150, G - 76] }], ...o });
const benchT = () => tbl(138, G - 76, 52);
const wallPush = (bent) => bent
  ? { pelvis: [88, G - 58], torso: 66, legs: [[270, 270], [262, 268]], arms: [[330, 60], [330, 60]] }
  : { pelvis: [72, G - 58], torso: 72, legs: [[270, 270], [262, 268]], arms: [[330, 100], [330, 100]] };
const wp = () => wall(160);

def('spalla-pendolo',
  fr(benT({ arms: [[250, 250], { reach: [150, G - 76] }] }), (j) => benchT() + circ([j.handN[0], j.handN[1] - 4], 8)),
  fr(benT({ arms: [[292, 292], { reach: [150, G - 76] }] }), (j) => benchT() + circ([j.handN[0], j.handN[1] - 4], 8)));
D['postchir-spalla-pendolo-precoce'] = D['spalla-pendolo'];
def('spalla-mob-circonduzione-assistita',
  fr(benT({ arms: [[250, 250], { reach: [150, G - 76] }] }), (j) => benchT() + circ([j.handN[0], j.handN[1] - 4], 10)),
  fr(benT({ arms: [[295, 295], { reach: [150, G - 76] }] }), (j) => benchT() + circ([j.handN[0], j.handN[1] - 4], 10)));
const rotE = (a, b, anc) => [fr(front({ arms: [[270, a], [270, 270]] }), (j) => band(j.handN, [anc, j.handN[1]]) + `<circle class="fx-dot" cx="${anc}" cy="${n1(j.handN[1])}" r="3"/>`), fr(front({ arms: [[270, b], [270, 270]] }), (j) => band(j.handN, [anc, j.handN[1]]) + `<circle class="fx-dot" cx="${anc}" cy="${n1(j.handN[1])}" r="3"/>`)];
def('spalla-rotazione-esterna', ...rotE(180, 0, 10));
def('spalla-rotazione-interna', ...rotE(0, 180, 190));
def('postchir-spalla-rinforzo-tardivo', ...rotE(180, 0, 10));
def('spalla-scapular-retraction',
  fr(stand(100, { arms: [[270, 355], null] }), () => ''),
  fr(stand(100, { arms: [[242, 335], null] }), (j) => dot([j.sh[0] - 7, j.sh[1] - 5], 4) + arrow([j.sh[0] + 6, j.sh[1] - 14], [j.sh[0] - 10, j.sh[1] - 14])));
def('spalla-wall-slide',
  fr(stand(60, { arms: [[300, 75], null] }), () => wall(44)),
  fr(stand(60, { arms: [[88, 88], null] }), () => wall(44) + arrow([76, 60], [76, 30])));
def('spalla-flessione-assistita',
  fr(stand(100, { arms: [{ reach: [132, G - 60] }, { reach: [132, G - 62] }] }), (j) => stickL(j.handN, j.handF)),
  fr(stand(100, { arms: [{ reach: [112, G - 134] }, { reach: [112, G - 136] }] }), (j) => stickL(j.handN, j.handF)));
def('spalla-abduzione-elastico',
  fr(front({ arms: [[290, 290], [270, 270]] }), (j) => band(j.footN, j.handN)),
  fr(front({ arms: [[0, 0], [270, 270]] }), (j) => band(j.footN, j.handN)));
const pp = (arrowOn) => fr(prone(120, 35, { toeH: 0 }), (j) => (arrowOn ? protr(j) : ''));
def('spalla-push-up-plus', pp(false), pp(true));
def('spalla-scapular-push-up', pp(false), pp(true));
def('spalla-prone-y-t-w',
  fr(proneLie({ arms: [[180, 180], null] }), () => ''),
  fr(proneLie({ arms: [[160, 160], null] }), (j) => dumb(j.handN) + arrow([j.handN[0], j.handN[1] + 8], [j.handN[0], j.handN[1] - 6])));
const sleeper = (fo) => fr(sideLie({ arms: [[90, fo], null] }), (j) => '');
def('spalla-stretch-capsula-posteriore', sleeper(10), fr(sideLie({ arms: [[90, 325], null] }), (j) => arrow([j.handN[0] + 4, j.handN[1] - 14], [j.handN[0] + 4, j.handN[1] - 2])));
D['spalla-sleeper-stretch-dinamico'] = D['spalla-stretch-capsula-posteriore'];
def('spalla-face-pull',
  fr(stand(90, { arms: [{ reach: [130, G - 98] }, null] }), (j) => wall(186) + band(j.handN, [186, G - 100])),
  fr(stand(90, { arms: [[350, 105], null] }), (j) => wall(186) + band(j.handN, [186, G - 100])));
def('spalla-diagonale-kabat',
  fr(stand(90, { arms: [[310, 310], null] }), (j) => band(j.footF, j.handN)),
  fr(stand(90, { arms: [[50, 50], null] }), (j) => band(j.footF, j.handN)));
def('spalla-push-up-parete', fr(wallPush(false), () => wp()), fr(wallPush(true), () => wp()));
def('spalla-serratus-wall-punch',
  fr(wallPush(false), () => wp()),
  fr(wallPush(false), (j) => wp() + protr(j)));
def('postchir-spalla-mobilita-passiva-assistita',
  fr(sup([[70, 150], [76, 150]]), (j) => stickL(j.handN, j.handF)),
  fr(sup([[100, 100], [106, 106]]), (j) => stickL(j.handN, j.handF)));
def('spalla-mob-bastone-elevazione',
  fr(sup([[90, 90], [96, 96]]), (j) => stickL(j.handN, j.handF)),
  fr(sup([[130, 130], [136, 136]]), (j) => stickL(j.handN, j.handF)));
def('spalla-mob-bastone-rotazione-esterna', plan({ abd: 20, fore: 'neutra' }), plan({ abd: 20, fore: 'ER' }));
def('spalla-mob-abduzione-supina', plan({ abd: 20, fore: 'straight', towelOn: false }), plan({ abd: 90, fore: 'straight', towelOn: false }));
def('postchir-spalla-isometria-protetta',
  fr(stand(100, { arms: [[270, 0], null] }), (j) => wall(150) + towel([j.elbowN[0] - 6, j.elbowN[1]]) + arrow2([j.handN[0] + 4, j.handN[1] - 6], [j.handN[0] + 16, j.handN[1] - 6])));
def('postchir-spalla-mobilita-scapolare-precoce',
  fr(seat(92, { arms: [[270, 270], null] }), (j) => chair(92) + arrow([j.sh[0] + 10, j.sh[1] - 14], [j.sh[0] + 10, j.sh[1] - 26])),
  fr(seat(92, { arms: [[270, 270], null] }), (j) => chair(92) + arrow([j.sh[0] + 10, j.sh[1] - 26], [j.sh[0] + 10, j.sh[1] - 14])));
def('postchir-spalla-carrucola',
  fr(stand(100, { arms: [[270, 270], { reach: [118, G - 140] }] }), (j) => pulley([120, 24]) + stickL(j.handN, [119, 29]) + stickL(j.handF, [121, 29])),
  fr(stand(100, { arms: [{ reach: [112, 24] }, { reach: [118, G - 108] }] }), (j) => pulley([120, 24]) + stickL(j.handN, [119, 29]) + stickL(j.handF, [121, 29])));
def('postchir-spalla-cammino-pendolo',
  fr(stand(100, { legs: [[300, 280], [245, 255]], arms: [[282, 282], null] }), () => ''),
  fr(stand(100, { legs: [[245, 255], [300, 280]], arms: [[258, 258], null] }), () => ''));
def('postchir-spalla-progressione-attiva',
  fr(stand(100, { arms: [[270, 270], null] }), () => ''),
  fr(stand(100, { arms: [[20, 20], null] }), (j) => arrow([j.handN[0] + 4, j.handN[1] + 8], [j.handN[0] + 4, j.handN[1] - 6])));
def('spalla-mob-table-slide',
  fr(seat(70, { torso: 80, arms: [{ reach: [112, G - 60] }, null] }), () => chair(70) + tbl(100, G - 60, 60)),
  fr(seat(70, { torso: 55, arms: [{ reach: [150, G - 60] }, null] }), () => chair(70) + tbl(100, G - 60, 60) + arrow([118, G - 70], [140, G - 70])));
def('spalla-mob-mano-dietro-schiena',
  fr(stand(100, { arms: [[250, 160], [75, 215]] }), (j) => stickL(j.handN, j.handF)),
  fr(stand(100, { arms: [[245, 120], [75, 215]] }), (j) => stickL(j.handN, j.handF)));
def('spalla-mob-wall-walk',
  fr({ pelvis: [95, G - 58], torso: 80, legs: [[270, 270], [262, 268]], arms: [{ reach: [156, G - 70] }, { reach: [156, G - 72] }] }, () => wall(160)),
  fr({ pelvis: [110, G - 58], torso: 84, legs: [[270, 270], [262, 268]], arms: [{ reach: [156, G - 128] }, { reach: [156, G - 130] }] }, () => wall(160)));
def('spalla-mob-cross-body',
  fr(front({ arms: [[190, 190], [260, 165]] }), () => ''),
  fr(front({ arms: [[185, 185], [255, 150]] }), (j) => arrow([j.handN[0] - 4, j.handN[1] - 12], [j.handN[0] - 18, j.handN[1] - 12])));
def('spalla-mob-preghiera-quadrupedia',
  fr(quad(120), () => ''),
  fr({ pelvis: [62, G - 22], torso: 14, legs: [[330, 180], [330, 180]], arms: [{ reach: [150, G] }, null] }, (j) => arrow([80, G - 40], [60, G - 40])));
def('spalla-mob-pettorale-porta',
  fr(stand(100, { arms: [[0, 90], null] }), () => wall(140)),
  fr(stand(112, { legs: stag, arms: [[0, 90], null], torso: 94 }), () => wall(140) + arrow([100, G - 100], [112, G - 100])));
def('spalla-mob-estensione-bastone',
  fr(stand(100, { arms: [[262, 262], [266, 266]] }), (j) => stickL(j.handN, j.handF)),
  fr(stand(100, { arms: [[240, 240], [244, 244]] }), (j) => stickL(j.handN, j.handF)));
def('spalla-mob-elevazione-scapolare',
  fr(stand(100, { arms: [[270, 270], null] }), () => ''),
  fr(stand(100, { arms: [[25, 25], null] }), (j) => arrow([j.sh[0] + 14, j.sh[1] + 16], [j.sh[0] + 14, j.sh[1] + 4])));
def('spalla-isometrici-rotatori-muro',
  fr(front({ arms: [[270, 0], [270, 270]] }), (j) => wall(j.handN[0] + 8) + arrow([j.handN[0] - 8, j.handN[1] - 8], [j.handN[0] + 4, j.handN[1] - 8])));
def('spalla-scaption-manubrio',
  fr(stand(100, { arms: [[270, 270], null] }), (j) => dumb(j.handN)),
  fr(stand(100, { arms: [[22, 22], null] }), (j) => dumb(j.handN)));
def('spalla-extrarotazione-90-elastico',
  fr(front({ arms: [[0, 270], [270, 270]] }), (j) => band(j.handN, [178, G - 30])),
  fr(front({ arms: [[0, 90], [270, 270]] }), (j) => band(j.handN, [178, G - 30])));
def('spalla-rematore-elastico-spalla',
  fr(seat(92, { arms: [{ reach: [138, G - 70] }, null] }), (j) => chair(92) + wall(188) + band(j.handN, [188, j.handN[1]])),
  fr(seat(92, { arms: [[240, 20], null] }), (j) => chair(92) + wall(188) + band(j.handN, [188, j.handN[1]])));
def('spalla-bottom-up-kettlebell',
  fr(stand(100, { legs: [[290, 268], [250, 262]], arms: [[270, 0], null] }), (j) => kb(j.handN)),
  fr(stand(100, { legs: [[250, 262], [290, 268]], arms: [[270, 0], null] }), (j) => kb(j.handN)));
def('spalla-lanci-medicine-ball',
  fr(stand(90, { arms: [[85, 85], [95, 95]] }), (j) => wall(176) + ball([j.handN[0], j.handN[1] - 10], 10)),
  fr(stand(90, { arms: [[25, 25], [32, 32]] }), (j) => wall(176) + ball([j.handN[0] + 10, j.handN[1] - 4], 10) + arrow([j.handN[0] + 24, j.handN[1] - 4], [160, j.handN[1] - 4])));
def('spalla-isometrico-abduzione-muro',
  fr(front({ arms: [[285, 85], [270, 270]] }), (j) => wall(j.elbowN[0] + 6) + arrow([j.elbowN[0] - 10, j.elbowN[1] - 4], [j.elbowN[0] + 2, j.elbowN[1] - 4])));
def('spalla-isometrico-flessione-muro',
  fr(stand(110, { arms: [[270, 0], null] }), (j) => wall(j.handN[0] + 8) + arrow([j.handN[0] - 8, j.handN[1] - 12], [j.handN[0] + 4, j.handN[1] - 12])));
def('spalla-mobilita-distale',
  fr(seat(92, { arms: [[270, 0], null] }), (j) => chair(92)),
  fr(seat(92, { arms: [[270, 70], null] }), (j) => chair(92) + circ([j.handN[0], j.handN[1] - 14], 6)));
def('spalla-respirazione-posizione-scapolare',
  fr(supine({ arms: [[0, 0], null] }), (j) => arrow([j.sh[0] + 22, j.pelvis[1] - 6 - 4], [j.sh[0] + 22, j.pelvis[1] - 22])),
  fr(supine({ arms: [[0, 0], null] }), (j) => arrow([j.sh[0] + 22, j.pelvis[1] - 22], [j.sh[0] + 22, j.pelvis[1] - 6 - 4])));
def('spalla-extrarotazione-decubito-laterale',
  fr(sideLie({ arms: [[0, 20], null] }), (j) => towel([j.elbowN[0] - 6, j.elbowN[1] + 3])),
  fr(sideLie({ arms: [[0, 85], null] }), (j) => towel([j.elbowN[0] - 6, j.elbowN[1] + 3]) + dumb(j.handN)));
def('spalla-plank-shoulder-tap',
  fr(prone(120, 35, { toeH: 0 }), () => ''),
  fr(prone(120, 35, { toeH: 0, arms: [[270, 270], [125, 205]] }), () => ''));
def('spalla-trazioni-assistite',
  fr({ pelvis: [100, 97], torso: 90, legs: [[270, 180], [270, 180]], arms: [[90, 90], [90, 90]] }, () => bar(22)),
  fr({ pelvis: [100, 82], torso: 90, legs: [[270, 180], [270, 180]], arms: [[255, 80], [255, 80]] }, () => bar(38)));
def('spalla-press-sopra-testa-landmine',
  fr(stand(100, { arms: [[290, 70], null] }), (j) => dumb(j.handN)),
  fr(stand(100, { arms: [[80, 88], null] }), (j) => dumb(j.handN)));

// ---- Ginocchio, tendinopatia rotulea e post-chirurgico ginocchio
const box = (x, w, h) => `<rect class="fx-prop fx-fillrect" x="${x}" y="${G - h}" width="${w}" height="${h}" rx="2"/>`;
const wedge = (x, w, h) => `<path class="fx-prop fx-fillrect" d="M${x},${G} L${x + w},${G} L${x + w},${G - h} Z"/>`;
const dbell = (h) => `<rect class="fx-prop fx-fillrect" x="${n1(h[0] - 4)}" y="${n1(h[1])}" width="8" height="8" rx="2"/>`;
const sqPose = (x, depth, o = {}) => {
  const pelvis = [x, G - 58 + depth * 33];
  const foot = [x + 6 + depth * 12, G];
  return { pelvis, torso: 90 - depth * 38, legs: legsTo(pelvis, foot, [foot[0] - 6, G]), arms: [[270 + depth * 80, 270 + depth * 80], null], ...o };
};
const slPose = (x, depth, far = 'front', o = {}) => {
  const pelvis = [x, G - 58 + depth * 30];
  const foot = [x + 4 + depth * 8, G];
  const f2 = far === 'back' ? ik(pelvis, [x - 30, G - 24], false) : ik(pelvis, [x + 30, G - 24]);
  return { pelvis, torso: 90 - depth * 32, legs: [ik(pelvis, foot), f2], arms: [[270 + depth * 60, 270 + depth * 60], null], ...o };
};
const lungeP = (y, o = {}) => {
  const pelvis = [92, y];
  return { pelvis, torso: 90, legs: [ik(pelvis, [114, G]), ik(pelvis, [64, G])], arms: [[300, 300], null], ...o };
};
const wallSitP = (y, o = {}) => {
  const pelvis = [62, y];
  return { pelvis, torso: 90, legs: [ik(pelvis, [92, G]), ik(pelvis, [88, G])], arms: [[300, 350], null], ...o };
};
const longSit = (o = {}) => ({ pelvis: [70, G - 6], torso: 98, legs: [[0, 0], [0, 0]], arms: [[262, 262], null], ...o });
const supL = (a, b, o = {}) => supine({ legs: [a, b], arms: [[355, 355], null], ...o });
const bridge = (footX, o = {}) => {
  const pelvis = [118, G - 26];
  return { pelvis, torso: 198, legs: [ik(pelvis, [footX, G]), ik(pelvis, [footX - 4, G])], arms: [[345, 345], null], ...o };
};
const liftX = (o = {}) => ({ ...stand(100), ...o });
const crutch = (a, b) => `<line class="fx-stick" x1="${n1(a[0])}" y1="${n1(a[1])}" x2="${n1(b[0])}" y2="${n1(b[1])}"/>`;
const seatKnee = (flex, o = {}) => seat(80, { legs: [flex ? [0, 270] : [0, 0], [0, 270]], ...o });
const bikeP = (a, o = {}) => {
  const C = [128, G - 32]; const pe = (ang) => [C[0] + 13 * Math.cos(rad(ang)), C[1] - 13 * Math.sin(rad(ang))];
  const pelvis = [84, G - 78];
  const pn = pe(a); const pf = pe(a + 180);
  return { pelvis, torso: 62, legs: [ik(pelvis, [pn[0], pn[1] + 3]), ik(pelvis, [pf[0], pf[1] + 3])], arms: [{ reach: [146, G - 96] }, null], ...o };
};
const bikeProp = () => `<circle class="fx-prop" cx="128" cy="${G - 32}" r="18"/><line class="fx-prop" x1="84" y1="${G - 70}" x2="128" y2="${G - 32}"/><line class="fx-prop" x1="128" y1="${G - 32}" x2="146" y2="${G - 96}"/><line class="fx-prop" x1="76" y1="${G - 71}" x2="94" y2="${G - 71}"/>`;
const pressP = (ext, one) => {
  const pelvis = [56, G - 30];
  const ank = ext ? [104, G - 64] : [86, G - 74];
  return { pelvis, torso: 135, legs: [ik(pelvis, ank), one ? [20, 330] : ik(pelvis, [ank[0] - 3, ank[1] + 2])], arms: [[320, 320], null] };
};
const pressProp = (ext) => { const a = ext ? [104, G - 64] : [86, G - 74]; return `<line class="fx-prop" stroke-width="3" x1="${a[0] + 5}" y1="${a[1] - 26}" x2="${a[0] + 11}" y2="${a[1] + 26}"/><line class="fx-prop" stroke-width="3" x1="30" y1="${G - 62}" x2="48" y2="${G - 8}"/><line class="fx-prop" x1="48" y1="${G - 8}" x2="150" y2="${G - 8}"/>`; };
const dn = (p) => arrow([p[0], p[1] - 16], [p[0], p[1] - 4]);
const up = (p) => arrow([p[0], p[1] - 4], [p[0], p[1] - 16]);
const mot = (p) => motion(p);

HL['ginocchio-hamstring-curl-scivolamento'] = ['gluteo']; HL['ginocchio-rdl-monopodalico-flessione'] = ['gluteo']; HL['postchir-ginocchio-rinforzo-catena-cinetica'] = ['gluteo'];
HL['tendinopatia-rotulea-catena-posteriore-tend'] = ['polpaccio', 'gluteo']; HL['postchir-ginocchio-pompe-caviglia'] = ['polpaccio']; HL['ginocchio-hamstring-curl'] = ['polpaccio'];

def('ginocchio-quad-isometrico',
  fr(longSit(), () => ''), fr(longSit(), (j) => dn([j.kneeN[0], j.kneeN[1] - 4])));
def('postchir-ginocchio-quad-set',
  fr(supL([0, 0], [55, 305]), (j) => towel([j.kneeN[0] + 2, G - 4])), fr(supL([0, 0], [55, 305]), (j) => towel([j.kneeN[0] + 2, G - 4]) + dn([j.kneeN[0], j.kneeN[1] - 4])));
def('ginocchio-isometrico-estensione-cuscino',
  fr(supL([0, 0], [55, 305]), (j) => ball([j.kneeN[0], G - 5], 5)), fr(supL([0, 0], [55, 305]), (j) => ball([j.kneeN[0], G - 5], 5) + dn([j.kneeN[0], j.kneeN[1] - 4])));
def('ginocchio-slr', fr(supL([0, 0], [55, 305]), () => ''), fr(supL([35, 35], [55, 305]), (j) => up([j.footN[0] - 14, j.footN[1] + 12])));
def('postchir-ginocchio-slr-tutore',
  fr(supL([0, 0], [55, 305]), (j) => `<rect class="fx-prop fx-fillrect" x="${n1(j.kneeN[0] - 7)}" y="${n1(j.kneeN[1] - 6)}" width="14" height="10" rx="3"/>`),
  fr(supL([35, 35], [55, 305]), (j) => `<rect class="fx-prop fx-fillrect" x="${n1(j.kneeN[0] - 7)}" y="${n1(j.kneeN[1] - 6)}" width="14" height="10" rx="3"/>` + up([j.footN[0] - 14, j.footN[1] + 12])));
def('ginocchio-heel-slide-flessione',
  fr(supL([0, 0], [55, 305]), () => ''),
  fr(supine({ legs: [ik([140, G - 6], [160, G - 3]), [55, 305]], arms: [[355, 355], null] }), (j) => arrow([j.footN[0] + 10, G - 2], [j.footN[0] - 8, G - 2])));
def('postchir-ginocchio-flessione-passiva',
  fr(supL([0, 0], [55, 305]), () => ''),
  fr(supine({ legs: [ik([140, G - 6], [162, G - 3]), [55, 305]], arms: [{ reach: [168, G - 6] }, null] }), (j) => `<line class="fx-stick" x1="${n1(j.footN[0])}" y1="${n1(j.footN[1])}" x2="${n1(j.handN[0])}" y2="${n1(j.handN[1])}"/>`));
def('postchir-ginocchio-pompe-caviglia',
  fr(supL([0, 0], [0, 0]), (j) => up([j.footN[0] + 6, j.footN[1] + 6])),
  fr(supL([0, 0], [0, 0]), (j) => dn([j.footN[0] + 6, j.footN[1] + 20])));
def('ginocchio-mini-squat', fr(sqPose(100, 0), () => wall(176)), fr(sqPose(96, 0.38), () => wall(176)));
def('tendinopatia-rotulea-mini-squat-3s', fr(sqPose(100, 0), () => ''), fr(sqPose(96, 0.38), (j) => dn([j.sh[0] + 20, j.sh[1]])));
def('ginocchio-eccentrico-quad', fr(sqPose(96, 0.15), () => ''), fr(sqPose(94, 0.9), (j) => arrow([j.sh[0] + 22, j.sh[1] - 26], [j.sh[0] + 22, j.sh[1] - 6])));
def('ginocchio-sit-to-stand-controllato',
  fr(seat(92, { arms: [[300, 330], null] }), () => chair(92)),
  fr(stand(98, { arms: [[310, 330], null] }), () => chair(92)));
const stepUpA = () => ({ pelvis: [95, G - 58], torso: 90, legs: [ik([95, G - 58], [126, G - 20]), [270, 270]], arms: [[282, 285], null] });
const stepUpB = () => ({ pelvis: [128, G - 78], torso: 90, legs: [[270, 270], [270, 270]], arms: [[282, 285], null] });
def('ginocchio-step-up', fr(stepUpA(), () => box(108, 40, 20)), fr(stepUpB(), () => box(108, 40, 20)));
const sdA = () => ({ pelvis: [112, G - 83], torso: 90, legs: [[270, 270], [270, 270]], arms: [[282, 285], null] });
const sdB = () => ({ pelvis: [112, G - 58], torso: 75, legs: [ik([112, G - 58], [112, G - 25]), ik([112, G - 58], [130, G])], arms: [[320, 320], null] });
def('ginocchio-step-down', fr(sdA(), () => box(90, 44, 25)), fr(sdB(), () => box(90, 44, 25)));
def('tendinopatia-rotulea-step-down-decline', fr(sdA(), () => box(90, 44, 25)), fr(sdB(), () => box(90, 44, 25) + dn([140, G - 70])));
def('ginocchio-hamstring-curl',
  fr(stand(90, { arms: [{ reach: [150, G - 72] }, null] }), () => wall(156)),
  fr(stand(90, { legs: [[270, 150], [270, 270]], arms: [{ reach: [150, G - 72] }, null] }), () => wall(156)));
def('ginocchio-terminal-extension',
  fr(stand(100, { legs: [[282, 255], [270, 270]] }), (j) => wall(190) + band(j.kneeN, [190, j.kneeN[1] - 2])),
  fr(stand(100, { legs: [[270, 270], [270, 270]] }), (j) => wall(190) + band(j.kneeN, [190, j.kneeN[1] - 2])));
const wsFrames = (y1, y2, extra) => [fr(stand(62), () => wall(46)), fr(wallSitP(y2), extra || (() => wall(46)))];
def('ginocchio-wall-sit', ...wsFrames(G - 58, G - 30));
def('tendinopatia-rotulea-wall-sit-tendineo', fr(stand(62), () => wall(46)), fr(wallSitP(G - 38), () => wall(46)));
def('ginocchio-wall-sit-estensione-alternata',
  fr(wallSitP(G - 36), () => wall(46)),
  fr(wallSitP(G - 36, { legs: [ik([62, G - 36], [94, G]), [0, 0]] }), () => wall(46)));
def('ginocchio-leg-press-corta', fr(pressP(false), () => pressProp(false)), fr(pressP(true), () => pressProp(true)));
def('tendinopatia-rotulea-leg-press-lenta', fr(pressP(false), () => pressProp(false)), fr(pressP(true), () => pressProp(true)));
def('tendinopatia-rotulea-hsr-leg-press', fr(pressP(false), () => pressProp(false)), fr(pressP(true), () => pressProp(true)));
def('ginocchio-leg-press-monopodalica', fr(pressP(false, true), () => pressProp(false)), fr(pressP(true, true), () => pressProp(true)));
const barB = (j) => `<line class="fx-stick" x1="${n1(j.sh[0] - 16)}" y1="${n1(j.sh[1] - 2)}" x2="${n1(j.sh[0] + 6)}" y2="${n1(j.sh[1] - 2)}"/>`;
def('tendinopatia-rotulea-hsr-squat', fr(sqPose(100, 0, { arms: [[40, 130], null] }), barB), fr(sqPose(94, 0.7, { arms: [[40, 130], null] }), barB));
def('ginocchio-leg-extension-range-protetto', fr(seatKnee(true), () => chair(80)), fr(seatKnee(false), (j) => chair(80) + arrow([j.footN[0] + 6, j.footN[1] - 14], [j.footN[0] + 6, j.footN[1] - 34])));
def('tendinopatia-rotulea-estensione-lenta', fr(seatKnee(true), () => chair(80)), fr(seatKnee(false), (j) => chair(80) + arrow([j.footN[0] + 6, j.footN[1] - 14], [j.footN[0] + 6, j.footN[1] - 34])));
def('tendinopatia-rotulea-isometrici-70',
  fr(seat(80, { legs: [ik([80, G - 28], [100, G - 6]), [0, 270]] }), (j) => chair(80) + band(j.footN, [18, j.footN[1]])),
  fr(seat(80, { legs: [ik([80, G - 28], [100, G - 6]), [0, 270]] }), (j) => chair(80) + band(j.footN, [18, j.footN[1]]) + arrow([j.footN[0] - 6, j.footN[1] - 12], [j.footN[0] + 10, j.footN[1] - 12])));
def('ginocchio-cyclette-range', fr(bikeP(10), bikeProp), fr(bikeP(190), bikeProp));
def('postchir-ginocchio-cyclette-scarico', fr(bikeP(10), bikeProp), fr(bikeP(190), bikeProp));
def('ginocchio-affondo-bulgaro',
  fr({ pelvis: [100, G - 52], torso: 90, legs: [ik([100, G - 52], [124, G]), ik([100, G - 52], [58, G - 24], true)], arms: [[300, 300], null] }, () => box(36, 28, 24)),
  fr({ pelvis: [100, G - 38], torso: 80, legs: [ik([100, G - 38], [124, G]), ik([100, G - 38], [58, G - 24], true)], arms: [[300, 300], null] }, () => box(36, 28, 24)));
D['tendinopatia-rotulea-affondo-bulgaro-tend'] = D['ginocchio-affondo-bulgaro'];
def('ginocchio-split-squat-statico', fr(lungeP(G - 56), () => ''), fr(lungeP(G - 38), (j) => dn([j.sh[0] + 20, j.sh[1] - 4])));
def('ginocchio-single-leg-squat-box',
  fr(slPose(100, 0), () => bench(60, 22, 30)),
  fr(slPose(100, 0.7), () => bench(60, 22, 30)));
function bench(x, w, h) { return box(x, w, h); }
def('ginocchio-skater-squat', fr(slPose(100, 0, 'back'), () => ''), fr(slPose(100, 0.75, 'back'), () => ''));
const dec = () => wedge(70, 70, 22);
def('tendinopatia-rotulea-decline-squat', fr(sqPose(100, 0, { }), dec), fr(sqPose(96, 0.5, { }), dec));
D['tendinopatia-rotulea-test-rientro-rotuleo'] = D['tendinopatia-rotulea-decline-squat'];
def('ginocchio-hamstring-curl-scivolamento', fr(bridge(160), (j) => '<line class="fx-prop" x1="150" y1="' + (G + 1) + '" x2="198" y2="' + (G + 1) + '"/>'), fr(bridge(186), () => ''));
def('postchir-ginocchio-rinforzo-catena-cinetica', fr(supL([55, 305], [55, 305]), () => ''), fr(bridge(160), () => ''));
def('ginocchio-hop-test-progressivo',
  fr(slPose(60, 0.2), (j) => arrow([80, G - 90], [140, G - 90])),
  fr(slPose(135, 0.6), () => ''));
def('ginocchio-perturbazioni-monopodaliche',
  fr(stand(100, { legs: lift, arms: [[330, 330], [20, 20]] }), (j) => arrow([30, j.pelvis[1]], [78, j.pelvis[1]]) + arrow([170, j.sh[1] + 14], [124, j.sh[1] + 14])),
  fr(stand(100, { legs: lift, arms: [[330, 330], [20, 20]] }), (j) => ball([50, G - 100], 10) + arrow([62, G - 100], [88, G - 100])));
def('ginocchio-spanish-squat-elastico', fr(sqPose(80, 0), (j) => wall(190) + band(j.kneeN, [190, j.kneeN[1]])), fr(sqPose(80, 0.55, { arms: [[350, 350], null] }), (j) => wall(190) + band(j.kneeN, [190, j.kneeN[1]])));
D['tendinopatia-rotulea-spanish-squat'] = D['ginocchio-spanish-squat-elastico'];
const rdlP = (hinge) => { const pelvis = [100, G - 58]; return hinge ? { pelvis, torso: 22, legs: [ik(pelvis, [104, G]), [200, 195]], arms: [[270, 270], null] } : stand(100, { legs: [[272, 268], [270, 270]] }); };
def('ginocchio-rdl-monopodalico-flessione', fr(rdlP(false), () => ''), fr(rdlP(true), (j) => dumb([j.handN[0], j.handN[1] + 2])));
def('ginocchio-camminata-laterale-semisquat-banda',
  fr(front({ pelvis: [90, G - 52.5], legs: [[305, 265], [235, 275]], arms: [[300, 300], [240, 240]] }), (j) => band(j.kneeN, j.kneeF) + arrow([118, G - 20], [150, G - 20])),
  fr(front({ pelvis: [120, G - 52.5], legs: [[305, 265], [235, 275]], arms: [[300, 300], [240, 240]] }), (j) => band(j.kneeN, j.kneeF)));
def('ginocchio-reverse-nordic',
  fr({ pelvis: [90, G - 30], torso: 90, legs: [[270, 180], [270, 180]], arms: [[330, 350], null] }, () => ''),
  fr({ pelvis: [90, G - 30], torso: 128, legs: [[270, 180], [270, 180]], arms: [[330, 350], null] }, (j) => arrow([j.sh[0] - 10, j.sh[1] - 16], [j.sh[0] - 24, j.sh[1] - 4])));
def('ginocchio-frenata-decelerazione',
  fr({ pelvis: [100, G - 56], torso: 80, legs: [ik([100, G - 56], [128, G - 20]), ik([100, G - 56], [66, G - 24], false)], arms: [[320, 70], [250, 100]] }, () => arrow([30, G - 120], [76, G - 120])),
  fr({ pelvis: [96, G - 46], torso: 100, legs: [ik([96, G - 46], [118, G]), ik([96, G - 46], [88, G])], arms: [[300, 20], [320, 330]] }, () => ''));
def('ginocchio-atterraggio-controllato',
  fr(stand(50, { arms: [[270, 270], null] }), () => box(24, 52, 22) + arrow([90, G - 100], [120, G - 70])),
  fr(sqPose(130, 0.5), () => ''));
def('tendinopatia-rotulea-drop-jump',
  fr(stand(50, { arms: [[270, 270], null] }), () => box(24, 52, 22) + arrow([90, G - 100], [120, G - 70])),
  fr(stand(130, { pelvis: [130, G - 78], arms: [[80, 80], null] }), (j) => mot([j.footN ? j.footN[0] : 130, G - 10])));
def('tendinopatia-rotulea-salto-contromovimento',
  fr(sqPose(100, 0.55, { arms: [[240, 240], null] }), () => ''),
  fr(stand(100, { pelvis: [100, G - 86], arms: [[85, 85], null] }), () => mot([100, G - 12])));
def('tendinopatia-rotulea-pogo-jump',
  fr(stand(100), () => ''), fr(stand(100, { pelvis: [100, G - 70] }), () => mot([100, G - 6])));
def('tendinopatia-rotulea-cambio-direzione-tend',
  fr({ pelvis: [90, G - 56], torso: 78, legs: [ik([90, G - 56], [122, G - 22]), ik([90, G - 56], [60, G - 22], false)], arms: [[320, 70], [250, 100]] }, () => arrow([40, G - 126], [96, G - 126])),
  fr({ pelvis: [96, G - 48], torso: 70, legs: [ik([96, G - 48], [116, G]), ik([96, G - 48], [86, G])], arms: [[300, 40], [250, 90]] }, () => arrow([110, G - 126], [140, G - 150])));
def('tendinopatia-rotulea-catena-posteriore-tend',
  fr(stand(100, { arms: [[270, 270], null] }), () => ''),
  fr(stand(100, { pelvis: [100, G - 66], arms: [[270, 270], null] }), (j) => up([j.footN[0] + 2, G - 4])));
def('ginocchio-salto-laterale-bound',
  fr(front({ pelvis: [58, G - 58], legs: [[270, 270], [275, 215]], arms: [[300, 300], [240, 240]] }), () => arrow([78, G - 20], [146, G - 20])),
  fr(front({ pelvis: [142, G - 50], legs: [[255, 275], [285, 255]], arms: [[300, 300], [240, 240]] }), () => ''));
def('postchir-ginocchio-propriocezione-precoce',
  fr(front({ arms: [[300, 300], [240, 240]] }), (j) => arrow2([j.head[0] - 14, j.head[1] - 14], [j.head[0] + 14, j.head[1] - 14])),
  fr(front({ arms: [[300, 300], [240, 240]] }), (j) => arrow2([j.head[0] - 14, j.head[1] - 14], [j.head[0] + 14, j.head[1] - 14])));
def('postchir-ginocchio-carico-progressivo',
  fr(stand(100, { arms: [[300, 300], null] }), (j) => crutch([j.sh[0] + 4, j.sh[1] + 6], [j.sh[0] + 30, G]) + dn([j.footN[0], G - 14])),
  fr(stand(100, { arms: [[300, 300], null] }), (j) => crutch([j.sh[0] + 4, j.sh[1] + 6], [j.sh[0] + 30, G]) + dn([j.footN[0], G - 14]) + dn([j.footN[0] + 10, G - 14])));

// ---- Anca, caviglia, piede, gomito, polso e mano
const clone = (id, from, hl) => { D[id] = D[from].map((f) => (f.pose ? { ...f, pose: { ...f.pose, hl: hl || hlFor(id) } } : f)); };
const sideLieHip = (a, b, o = {}) => ({ pelvis: [110, G - 12], torso: 180, legs: [a, b], arms: [[330, 20], null], ...o });
const closed = [[330, 168], [332, 172]];
def('anca-clamshell', fr(sideLieHip(...closed), () => ''), fr(sideLieHip([330, 168], [18, 160]), (j) => arrow([j.kneeF ? j.kneeF[0] : 140, (j.kneeF ? j.kneeF[1] : 100) - 4], [j.kneeF ? j.kneeF[0] : 140, (j.kneeF ? j.kneeF[1] : 100) - 20])));
def('anca-abduzione', fr(sideLieHip([358, 358], [358, 358]), () => ''), fr(sideLieHip([358, 358], [28, 28]), (j) => arrow([j.footF ? j.footF[0] : 160, (j.footF ? j.footF[1] : 100) - 4], [j.footF ? j.footF[0] : 160, (j.footF ? j.footF[1] : 100) - 20])));
clone('postchir-anca-abduzione-decubito-protesi', 'anca-abduzione');
const brP = (far, o = {}) => { const pelvis = [118, G - 26]; return { pelvis, torso: 198, legs: [ik(pelvis, [160, G]), far], arms: [[345, 345], null], ...o }; };
def('anca-ponte-monopodalico', fr(supL([55, 305], [0, 0]), () => ''), fr(brP([12, 12]), () => ''));
clone('postchir-anca-pompe-e-ponte-leggero', 'postchir-ginocchio-rinforzo-catena-cinetica', ['gluteo']);
const hipBench = () => box(26, 38, 34);
def('anca-hip-thrust',
  fr({ pelvis: [96, G - 16], torso: 190, legs: legsTo([96, G - 16], [130, G]), arms: [[330, 330], null] }, hipBench),
  fr({ pelvis: [96, G - 44], torso: 188, legs: legsTo([96, G - 44], [130, G]), arms: [[330, 330], null] }, hipBench));
HL['anca-hip-thrust'] = ['gluteo']; HL['anca-ponte-monopodalico'] = ['gluteo'];
const lungeK = (y, o = {}) => { const pelvis = [96, y]; return { pelvis, torso: 90, legs: [ik(pelvis, [126, G]), [255, 180]], arms: [[300, 300], null], ...o }; };
def('anca-flessori-stretch', fr(lungeK(G - 52), () => ''), fr(lungeK(G - 50, { pelvis: [108, G - 50] }), (j) => arrow([j.pelvis[0] - 18, j.pelvis[1]], [j.pelvis[0] - 4, j.pelvis[1]])));
HL['anca-flessori-stretch'] = ['quadricipite'];
def('anca-piriforme-stretch', fr(supL([55, 305], [55, 305]), () => ''), fr(supine({ legs: [ik([140, G - 6], [166, G - 40]), [80, 250]], arms: [[345, 345], null] }), (j) => arrow([j.kneeN[0] + 8, j.kneeN[1] - 4], [j.kneeN[0] - 8, j.kneeN[1] - 20])));
HL['anca-piriforme-stretch'] = ['gluteo'];
def('anca-abduzione-elastico-piedi',
  fr(front({ legs: [[262, 270], [278, 270]], arms: [[300, 300], [240, 240]] }), (j) => band(j.footN, j.footF)),
  fr(front({ legs: [[262, 270], [318, 318]], arms: [[300, 300], [240, 240]] }), (j) => band(j.footN, j.footF)));
HL['anca-abduzione-elastico-piedi'] = ['gluteo'];
D['anca-monster-walk'] = D['ginocchio-camminata-laterale-semisquat-banda'];
def('anca-rotazione-esterna-interna', fr(seat(80, { legs: [[0, 255], [0, 270]] }), () => chair(80)), fr(seat(80, { legs: [[0, 290], [0, 270]] }), (j) => chair(80) + arrow2([j.footN[0] - 10, j.footN[1] - 6], [j.footN[0] + 10, j.footN[1] - 6])));
HL['anca-rotazione-esterna-interna'] = ['gluteo'];
clone('anca-heel-slide', 'ginocchio-heel-slide-flessione', ['gluteo']);
def('anca-isometrico-abduzione-parete', fr(front({ arms: [[300, 300], [240, 240]] }), (j) => wall(128) + arrow([j.footN[0] + 18, j.pelvis[1] + 10], [j.footN[0] + 8, j.pelvis[1] + 10])));
HL['anca-isometrico-abduzione-parete'] = ['gluteo'];
clone('anca-rocking-quadrupedia', 'spalla-mob-preghiera-quadrupedia', ['gluteo']);
def('anca-flessione-assistita-anca', fr(supL([0, 0], [55, 305]), () => ''), fr(supine({ legs: [ik([140, G - 6], [166, G - 28]), [55, 305]], arms: [{ reach: [160, G - 38] }, null] }), () => ''));
HL['anca-flessione-assistita-anca'] = ['gluteo'];
def('anca-rotazione-interna-prono', fr(proneLie({ legs: [[0, 90], [0, 90]], arms: [[300, 300], null] }), () => ''), fr(proneLie({ legs: [[0, 62], [0, 118]], arms: [[300, 300], null] }), (j) => arrow2([j.footN[0] - 10, j.footN[1] - 12], [j.footN[0] + 10, j.footN[1] - 12])));
HL['anca-rotazione-interna-prono'] = ['gluteo'];
def('anca-marcia-in-appoggio-anca', fr(stand(90, { arms: [{ reach: [150, G - 72] }, null] }), () => wall(156)), fr(stand(90, { legs: [[0, 270], [270, 270]], arms: [{ reach: [150, G - 72] }, null] }), () => wall(156)));
HL['anca-marcia-in-appoggio-anca'] = ['quadricipite'];
def('anca-step-up-laterale',
  fr(front({ pelvis: [96, G - 58], legs: [ik([96, G - 58], [110, G - 20], false), [270, 270]], arms: [[300, 300], [240, 240]] }), () => box(100, 36, 20)),
  fr(front({ pelvis: [118, G - 78], legs: [[270, 270], [282, 260]], arms: [[300, 300], [240, 240]] }), () => box(100, 36, 20)));
HL['anca-step-up-laterale'] = ['gluteo'];
clone('anca-stacco-monopodalico', 'ginocchio-rdl-monopodalico-flessione', ['gluteo']);
def('anca-hip-hinge-eccentrico',
  fr(stand(100), () => ''),
  fr({ pelvis: [90, G - 56], torso: 40, legs: [ik([90, G - 56], [102, G]), ik([90, G - 56], [98, G])], arms: [[270, 270], null] }, (j) => arrow([j.sh[0] + 14, j.sh[1] - 18], [j.sh[0] + 22, j.sh[1] - 4])));
HL['anca-hip-hinge-eccentrico'] = ['gluteo'];
def('anca-hip-airplane', fr({ pelvis: [100, G - 58], torso: 40, legs: [ik([100, G - 58], [104, G]), [200, 195]], arms: [[300, 330], null] }, () => ''), fr({ pelvis: [100, G - 58], torso: 40, legs: [ik([100, G - 58], [104, G]), [200, 195]], arms: [[300, 330], null] }, (j) => circ([j.pelvis[0], j.pelvis[1] - 24], 9)));
HL['anca-hip-airplane'] = ['gluteo'];
def('anca-fire-hydrant', fr(quad(120), () => ''), fr(quad(120, { arms: [[270, 270], null] }), () => ''), );
D['anca-fire-hydrant'][1] = fr({ ...quad(120), legs: [[225, 200], [270, 180]] }, (j) => arrow([j.pelvis[0] - 6, j.pelvis[1] + 2], [j.pelvis[0] - 6, j.pelvis[1] - 18]));
HL['anca-fire-hydrant'] = ['gluteo'];
const sideBridge = (pelvisY, torso, leg2) => ({ front: true, roll: true, pelvis: [96, G - pelvisY], torso, legs: [[350, 350], leg2], arms: [[270, 355], { reach: [97, G - pelvisY - 10] }] });
const sidePl = (leg2) => sideBridge(15, 163, leg2);
def('anca-side-plank-abduzione', fr(sidePl([350, 350]), () => ''), fr(sidePl([22, 22]), () => ''));
HL['anca-side-plank-abduzione'] = ['gluteo'];
clone('anca-skater-jump', 'ginocchio-salto-laterale-bound', ['gluteo']);
def('anca-affondo-laterale-dinamico',
  fr(front({ pelvis: [100, G - 58], legs: [[262, 270], [278, 270]], arms: [[300, 300], [240, 240]] }), () => ''),
  fr(front({ pelvis: [96, G - 46], legs: [ik([96, G - 46], [146, G]), ik([96, G - 46], [78, G], false)], arms: [[330, 330], [210, 210]] }), (j) => arrow([100, G - 26], [136, G - 26])));
HL['anca-affondo-laterale-dinamico'] = ['gluteo'];
clone('anca-affondo', 'ginocchio-split-squat-statico', ['quadricipite', 'gluteo']);
def('postchir-anca-cammino-con-ausili',
  fr(stand(100, { legs: [[292, 270], [248, 262]], arms: [[330, 330], null] }), (j) => crutch([j.sh[0] + 4, j.sh[1] + 6], [j.sh[0] + 22, G])),
  fr(stand(100, { legs: [[248, 262], [292, 270]], arms: [[330, 330], null] }), (j) => crutch([j.sh[0] + 4, j.sh[1] + 6], [j.sh[0] + 34, G])));
clone('postchir-anca-sit-to-stand-protesi', 'ginocchio-sit-to-stand-controllato', ['gluteo']);
HL['postchir-anca-pompe-e-ponte-leggero'] = ['gluteo'];

// Caviglia
const sitLeg = (leg, o = {}) => seat(80, { legs: [leg, [0, 270]], arms: [[282, 285], null], ...o });
def('caviglia-alfabeto', fr(sitLeg([0, 0]), (j) => chair(80) + circ([j.footN[0] + 4, j.footN[1] - 10], 7)), fr(sitLeg([0, 0]), (j) => chair(80) + arrow2([j.footN[0] + 4, j.footN[1] - 16], [j.footN[0] + 4, j.footN[1] - 4])));
HL['caviglia-alfabeto'] = ['polpaccio'];
const sl1 = (o = {}) => stand(100, { legs: lift, arms: [[330, 330], [30, 30]], ...o });
def('caviglia-propriocezione', fr(sl1(), () => ''), fr(sl1(), (j) => pad(j.footF[0] - 14, G, 30)));
D['caviglia-propriocezione'][1] = fr(sl1({ legs: [[270, 270], [320, 265]] }), (j) => pad(j.footN[0] - 2, G, 34));
HL['caviglia-propriocezione'] = ['polpaccio'];
clone('caviglia-tavola-instabile', 'caviglia-propriocezione', ['polpaccio']);
clone('piede-equilibrio-superficie-morbida', 'caviglia-propriocezione', ['polpaccio']);
clone('caviglia-perturbazioni-partner', 'ginocchio-perturbazioni-monopodaliche', ['polpaccio']);
clone('caviglia-hop-stabilizzazione', 'ginocchio-hop-test-progressivo', ['polpaccio']);
const tipP = (h, o = {}) => stand(100, { pelvis: [100, G - 58 - h], legs: [[270, 270], [270, 270]], arms: [[282, 285], null], ...o });
def('caviglia-calf-raise', fr(tipP(0), () => ''), fr(tipP(8), (j) => up([j.footN[0] + 2, G - 4])));
HL['caviglia-calf-raise'] = ['polpaccio'];
clone('caviglia-eccentrico-achille', 'caviglia-calf-raise', ['polpaccio']);
clone('caviglia-calf-raise-monopodalico-lento', 'caviglia-calf-raise', ['polpaccio']);
D['tendinopatia-rotulea-catena-posteriore-tend'] = D['caviglia-calf-raise'].map((f) => ({ ...f, pose: { ...f.pose, hl: ['polpaccio', 'gluteo'] } }));
const flexFoot = () => `<polyline class="fx-acc" points="150,${G - 6} 172,${G - 6}"/>`;
def('caviglia-theraband-flex', fr(longSit({ legs: [[0, 0], [0, 0]], arms: [[262, 262], null] }), (j) => band(j.footN, [30, G - 24]) + arrow2([j.footN[0] + 6, j.footN[1] - 14], [j.footN[0] + 6, j.footN[1] + 2])), fr(longSit({ legs: [[0, 0], [0, 0]] }), (j) => band(j.footN, [30, G - 24])));
HL['caviglia-theraband-flex'] = ['polpaccio'];
D['caviglia-tibiale-posteriore-elastico'] = D['caviglia-theraband-flex']; D['caviglia-tibiale-anteriore-elastico'] = D['caviglia-theraband-flex']; D['caviglia-eversione-elastico'] = D['caviglia-theraband-flex'];
const wallLunge = (frontX, y, o = {}) => { const pelvis = [frontX - 28, y]; return { pelvis, torso: 74, legs: [ik(pelvis, [frontX, G]), ik(pelvis, [pelvis[0] - 40, G])], arms: [{ reach: [150, y - 36] }, null], ...o }; };
def('caviglia-stretch-tendine-achille', fr(wallLunge(110, G - 52), () => wall(156)), fr(wallLunge(112, G - 48), (j) => wall(156) + arrow([j.pelvis[0] + 22, j.pelvis[1] + 6], [j.pelvis[0] + 34, j.pelvis[1] + 6])));
HL['caviglia-stretch-tendine-achille'] = ['polpaccio'];
const kneeWall = (x, o = {}) => ({ pelvis: [x - 24, G - 50], torso: 90, legs: [ik([x - 24, G - 50], [x, G]), ik([x - 24, G - 50], [x - 52, G])], arms: [[300, 330], null], ...o });
def('caviglia-mobilita-dorsiflessione', fr(kneeWall(110), () => wall(156)), fr(kneeWall(122, { pelvis: [100, G - 48] }), () => wall(156) + arrow([112, G - 40], [140, G - 40])));
HL['caviglia-mobilita-dorsiflessione'] = ['polpaccio'];
clone('caviglia-dorsiflessione-affondo-banda', 'caviglia-mobilita-dorsiflessione', ['polpaccio']);
def('caviglia-salti-controllati', fr(sqPose(100, 0.45, { arms: [[240, 240], null] }), () => ''), fr(stand(100, { pelvis: [100, G - 78], arms: [[80, 80], null] }), () => mot([100, G - 12])));
HL['caviglia-salti-controllati'] = ['polpaccio'];
clone('caviglia-salto-corda', 'caviglia-salti-controllati', ['polpaccio']);
clone('caviglia-lateral-hop-quadrato', 'ginocchio-salto-laterale-bound', ['polpaccio']);
def('caviglia-cammino-tacchi-punte', fr(stand(100, { legs: [[285, 262], [250, 268]], arms: [[300, 300], [240, 240]] }), (j) => up([j.footN[0] + 8, G - 6])), fr(tipP(7, { arms: [[300, 300], [240, 240]] }), (j) => up([j.footN[0] + 2, G - 4])));
HL['caviglia-cammino-tacchi-punte'] = ['polpaccio'];
def('caviglia-isometrici-eversione', fr(seat(80, { legs: [[0, 270], [0, 270]], arms: [[282, 285], null] }), (j) => chair(80) + wall(j.footN[0] + 12) + arrow([j.footN[0] - 6, j.footN[1] - 10], [j.footN[0] + 4, j.footN[1] - 10])));
HL['caviglia-isometrici-eversione'] = ['polpaccio'];

// Piede
const footSeat = (o = {}) => seat(80, { legs: [ik([80, G - 28], [112, G]), [0, 270]], arms: [[282, 285], null], ...o });
def('piede-asciugamano-dita', fr(footSeat(), (j) => chair(80) + `<rect class="fx-fill" x="${n1(j.footN[0] - 8)}" y="${G - 2}" width="34" height="4" rx="2"/>`), fr(footSeat(), (j) => chair(80) + `<rect class="fx-fill" x="${n1(j.footN[0] - 8)}" y="${G - 4}" width="22" height="6" rx="2"/>` + arrow([j.footN[0] + 24, G - 8], [j.footN[0] + 2, G - 8])));
HL['piede-asciugamano-dita'] = ['polpaccio'];
D['piede-biglie-dita'] = D['piede-asciugamano-dita'];
def('piede-arco-plantare', fr(footSeat(), (j) => chair(80)), fr(footSeat(), (j) => chair(80) + arrow2([j.footN[0] - 8, G - 8], [j.footN[0] + 10, G - 8])));
HL['piede-arco-plantare'] = ['polpaccio'];
D['piede-sollevamento-arco'] = D['piede-arco-plantare'];
def('piede-estensione-dita', fr(footSeat(), () => chair(80)), fr(footSeat(), (j) => chair(80) + up([j.footN[0] + 8, G - 2])));
HL['piede-estensione-dita'] = ['polpaccio'];
def('piede-rullo-plantare', fr(footSeat(), (j) => chair(80) + ball([j.footN[0] + 2, G - 5], 5)), fr(footSeat(), (j) => chair(80) + ball([j.footN[0] + 10, G - 5], 5) + arrow2([j.footN[0] - 6, G - 14], [j.footN[0] + 14, G - 14])));
HL['piede-rullo-plantare'] = ['polpaccio'];
const crossFoot = (o = {}) => seat(80, { legs: [ik([80, G - 28], [112, G - 30]), [0, 270]], arms: [{ reach: [114, G - 34] }, null], ...o });
def('piede-stretching-fascia-plantare', fr(crossFoot(), () => chair(80)), fr(crossFoot(), (j) => chair(80) + arrow([j.footN[0] + 6, j.footN[1] - 2], [j.footN[0] + 6, j.footN[1] - 20])));
HL['piede-stretching-fascia-plantare'] = ['polpaccio'];
D['piede-stretching-dita'] = D['piede-stretching-fascia-plantare'];
def('piede-cammino-terreni-vari', fr(stand(100, { legs: [[285, 262], [250, 268]], arms: [[300, 300], [240, 240]] }), () => `<path class="fx-prop" d="M10,${G + 2} q20,-8 40,0 t40,0 t40,0 t40,0"/>`), fr(stand(100, { legs: [[250, 268], [285, 262]], arms: [[240, 240], [300, 300]] }), () => `<path class="fx-prop" d="M10,${G + 2} q20,-8 40,0 t40,0 t40,0 t40,0"/>`));
HL['piede-cammino-terreni-vari'] = ['polpaccio'];

// Gomito, polso e mano
const armsTable = (hand, o = {}) => seat(70, { torso: 85, arms: [{ reach: hand }, null], ...o });
const tb = () => chair(70) + tbl(92, G - 58, 90);
const fore = (a, o = {}) => seat(70, { torso: 85, arms: [[300, a], null], ...o });
def('gomito-stretch-estensori', fr(stand(100, { arms: [[0, 0], { reach: [128, G - 90] }] }), () => ''), fr(stand(100, { arms: [[0, 0], { reach: [132, G - 90] }] }), (j) => arrow([j.handN[0] + 4, j.handN[1] - 4], [j.handN[0] + 4, j.handN[1] + 12])));
def('gomito-stretch-flessori', fr(stand(100, { arms: [[0, 0], { reach: [128, G - 100] }] }), () => ''), fr(stand(100, { arms: [[0, 0], { reach: [132, G - 106] }] }), (j) => arrow([j.handN[0] + 4, j.handN[1] + 4], [j.handN[0] + 4, j.handN[1] - 12])));
const tabWrist = (up2) => fr(seat(66, { torso: 85, arms: [[310, 340], null] }), (j) => tb() + dumb([j.handN[0], j.handN[1] - 2]) + (up2 ? up([j.handN[0] + 4, j.handN[1] + 6]) : dn([j.handN[0] + 4, j.handN[1] + 16])));
def('gomito-rinforzo-estensori-elastico', tabWrist(true), tabWrist(false));
def('gomito-rinforzo-flessori-elastico', tabWrist(false), tabWrist(true));
D['gomito-eccentrici-estensori-manubrio'] = D['gomito-rinforzo-estensori-elastico'];
def('gomito-pronosupinazione', fr(seat(70, { torso: 90, arms: [[270, 90], null] }), (j) => chair(70) + stickL([j.handN[0] - 8, j.handN[1] - 2], [j.handN[0] + 8, j.handN[1] - 2])), fr(seat(70, { torso: 90, arms: [[270, 90], null] }), (j) => chair(70) + circ([j.handN[0], j.handN[1] - 12], 8)));
D['gomito-martello-pronosupinazione'] = D['gomito-pronosupinazione'];
def('gomito-mobilita-attiva', fr(stand(100, { arms: [[270, 270], null] }), () => ''), fr(stand(100, { arms: [[270, 90], null] }), (j) => arrow([j.elbowN[0] + 12, j.elbowN[1] + 6], [j.elbowN[0] + 12, j.elbowN[1] - 10])));
def('gomito-grip-isometrico', fr(stand(100, { arms: [[270, 0], null] }), (j) => ball([j.handN[0] + 4, j.handN[1] - 3], 5)), fr(stand(100, { arms: [[270, 0], null] }), (j) => ball([j.handN[0] + 4, j.handN[1] - 3], 4) + arrow2([j.handN[0] + 12, j.handN[1] - 3], [j.handN[0] + 20, j.handN[1] - 3])));
D['polso-rinforzo-presa'] = D['gomito-grip-isometrico'];
def('gomito-stretch-tricipite', fr(stand(100, { arms: [[90, 200], { reach: [118, G - 112] }] }), () => ''), fr(stand(100, { arms: [[90, 200], { reach: [112, G - 128] }] }), (j) => arrow([j.elbowN[0] + 10, j.elbowN[1] + 12], [j.elbowN[0] + 10, j.elbowN[1] - 2])));
HL['gomito-stretch-tricipite'] = ['gomito'];
const wristT = (a) => fr(seat(66, { torso: 85, arms: [[310, a], null] }), (j) => tb() + arrow2([j.handN[0] + 8, j.handN[1] - 12], [j.handN[0] + 8, j.handN[1] + 4]));
def('polso-mobilita-flesso-estensione', wristT(335), wristT(15));
D['polso-mobilita-deviazione'] = D['polso-mobilita-flesso-estensione']; D['polso-stretching-generale'] = D['polso-mobilita-flesso-estensione'];
for (const id of ['mano-opposizione-pollice', 'mano-estensione-dita-elastico', 'mano-tendon-glide', 'mano-pinza-fine', 'mano-plastilina']) D[id] = D['polso-mobilita-flesso-estensione'];
clone('polso-propriocezione-appoggio', 'spalla-hl-quadrupedia-instabile', ['gomito']);
def('gomito-estensione-assistita', fr(seat(66, { torso: 85, arms: [[300, 70], { reach: [96, G - 70] }] }), () => tb()), fr(seat(66, { torso: 85, arms: [[300, 10], { reach: [100, G - 68] }] }), () => tb()));
def('gomito-isometrici-flessori-polso', fr(seat(66, { torso: 85, arms: [[310, 340], { reach: [108, G - 66] }] }), (j) => tb() + arrow([j.handN[0] + 4, j.handN[1] - 16], [j.handN[0] + 4, j.handN[1] - 4])));
clone('gomito-plank-spinta-controllata', 'spalla-push-up-parete', ['gomito', 'spalla']);
def('gomito-bicipite-eccentrico', fr(stand(100, { arms: [[270, 90], null] }), (j) => dumb(j.handN)), fr(stand(100, { arms: [[270, 270], null] }), (j) => dumb([j.handN[0], j.handN[1] + 4]) + dn([j.handN[0] + 14, j.handN[1] - 10])));
HL['gomito-bicipite-eccentrico'] = ['gomito'];
def('gomito-tricipite-french-elastico', fr(stand(100, { arms: [[90, 200], null] }), (j) => band(j.handN, [100, G])), fr(stand(100, { arms: [[90, 90], null] }), (j) => band(j.handN, [100, G])));
HL['gomito-tricipite-french-elastico'] = ['gomito'];
def('gomito-lancio-palla-medica-gomito', fr(stand(90, { arms: [[100, 190], null] }), (j) => ball([j.handN[0] - 4, j.handN[1] - 8], 7)), fr(stand(90, { arms: [[20, 10], null] }), (j) => ball([j.handN[0] + 8, j.handN[1]], 7) + arrow([j.handN[0] + 20, j.handN[1]], [j.handN[0] + 50, j.handN[1]])));
HL['gomito-lancio-palla-medica-gomito'] = ['gomito'];
def('gomito-trazione-presa-sbarra', fr({ pelvis: [100, 97], torso: 90, legs: [[270, 180], [270, 180]], arms: [[90, 90], [90, 90]] }, () => bar(22)));
HL['gomito-trazione-presa-sbarra'] = ['gomito'];
for (const id of Object.keys(D)) if (/^(gomito|polso|mano)-/.test(id) && !HL[id]) HL[id] = ['gomito'];
for (const id of ['polso-rinforzo-presa']) HL[id] = ['gomito'];

// ---- Colonna, cervicale, core, bacino, postura, mobilità generale, riscaldamento
const al = (id, from, hl) => clone(id, from, hl);
const hd = (j, dx = 0, dy = 0) => [j.head[0] + dx, j.head[1] + dy];
const cs = (o = {}) => seat(80, { arms: [[282, 285], null], ...o });
const seatDesk = () => chair(80) + tbl(106, G - 58, 70);
const quadBD = (o = {}) => ({ ...quad(110), ...o });
HL['core-bird-dog'] = ['core']; HL['bacino-stabilita-quadrupedia'] = ['core']; HL['lombare-multifido-quadrupedia'] = ['core'];

def('core-bird-dog', fr(quadBD(), () => ''), fr(quadBD({ arms: [[270, 270], [8, 8]], legs: [[270, 180], [188, 188]] }), () => ''));
al('bacino-stabilita-quadrupedia', 'core-bird-dog', ['core']); al('lombare-multifido-quadrupedia', 'core-bird-dog', ['core']);
const fp = (o = {}) => prone(125, 18, { toeH: 0, arms: [[270, 0], null], ...o });
def('core-plank', fr(fp(), () => ''), fr(fp(), (j) => arrow2([j.pelvis[0], j.pelvis[1] - 18], [j.pelvis[0], j.pelvis[1] - 8])));
HL['core-plank'] = ['core']; al('postura-plank-posturale', 'core-plank', ['core']); al('postura-rinforzo-core-antigravitario', 'core-plank', ['core']); al('riscaldamento-attivazione-core-pre-sforzo', 'core-plank', ['core']);
const deadBug = (arm2, legN) => supine({ legs: [legN, [90, 0]], arms: [[90, 90], arm2] });
def('core-dead-bug', fr(deadBug([90, 90], [90, 0]), () => ''), fr(deadBug([165, 165], [8, 8]), () => ''));
HL['core-dead-bug'] = ['core']; al('bacino-marcia-supina', 'core-dead-bug', ['core']);
def('core-bridge', fr(supL([55, 305], [55, 305]), () => ''), fr(bridge(160), () => ''));
HL['core-bridge'] = ['gluteo']; al('riscaldamento-attivazione-glutei', 'core-bridge', ['gluteo']);
def('bacino-ponte-progressivo', fr(bridge(160), () => ''), fr(brP([60, 20]), () => up([158, G - 36])));
HL['bacino-ponte-progressivo'] = ['gluteo'];
const cc = (hdn, o = {}) => ({ ...quad(110), headDir: hdn, ...o });
def('core-cat-camel', fr(cc(35), (j) => arrow([j.sh[0] - 22, j.sh[1] + 10], [j.sh[0] - 22, j.sh[1] - 8])), fr(cc(320, { torso: 2 }), (j) => arrow([j.sh[0] - 22, j.sh[1] - 12], [j.sh[0] - 22, j.sh[1] + 6])));
HL['core-cat-camel'] = ['core']; al('lombare-multifido-quadrupedia', 'core-bird-dog', ['core']);
const mck = (straight) => ({ pelvis: [128, G - 6], torso: straight ? 136 : 152, legs: [[0, 0], [0, 0]], arms: straight ? [[270, 270], null] : [[270, 180], null] });
def('core-mckenzie', fr(mck(false), () => ''), fr(mck(true), () => ''));
HL['core-mckenzie'] = ['core'];
const sp = (leg2) => sideBridge(15, 163, leg2);
def('core-side-plank', fr(sp([350, 350]), () => ''), fr(sp([350, 350]), (j) => arrow([j.pelvis[0] + 4, j.pelvis[1] + 18], [j.pelvis[0] + 4, j.pelvis[1] + 4])));
HL['core-side-plank'] = ['core']; al('bacino-rinforzo-quadrato-lombi', 'core-side-plank', ['core']);
def('bacino-side-plank-ginocchia', fr({ ...sideBridge(14, 163, [345, 190]), legs: [[345, 190], [345, 190]] }, () => ''), fr({ ...sideBridge(19, 160, [345, 190]), legs: [[345, 190], [345, 190]] }, () => ''));
HL['bacino-side-plank-ginocchia'] = ['core'];
const pallof = (ext) => stand(90, { arms: ext ? [[0, 0], [0, 0]] : [[288, 100], [292, 100]] });
def('core-pallof-press', fr(pallof(false), (j) => wall(188) + band(j.handN, [188, j.handN[1]])), fr(pallof(true), (j) => wall(188) + band(j.handN, [188, j.handN[1]])));
HL['core-pallof-press'] = ['core']; al('lombare-pallof-press-a-passo', 'core-pallof-press', ['core']);
def('core-superman', fr(proneLie({ arms: [[180, 180], null] }), () => ''), fr(proneLie({ arms: [[160, 160], null], legs: [[12, 12], [12, 12]], torso: 175 }), () => ''));
HL['core-superman'] = ['core']; al('postura-rinforzo-dorsali', 'core-superman', ['core']); al('toracica-prono-estensione-sollevamento', 'core-superman', ['core']); al('lombare-sorensen-isometrico', 'core-superman', ['core']);
def('lombare-sorensen-isometrico', fr({ pelvis: [150, G - 36], torso: 205, legs: [[0, 0], [0, 0]], arms: [[300, 300], null] }, () => box(128, 70, 30)), fr({ pelvis: [150, G - 36], torso: 180, legs: [[0, 0], [0, 0]], arms: [[330, 330], null] }, () => box(128, 70, 30)));
HL['lombare-sorensen-isometrico'] = ['core'];
const stirP = (hx) => prone(hx, 32, { toeH: 0, arms: [[270, 0], null] });
def('core-stir-the-pot', fr(stirP(125), (j) => ball([138, G - 14], 14)), fr(stirP(125), (j) => ball([138, G - 14], 14) + circ([j.handN[0] + 6, j.handN[1] - 14], 7)));
HL['core-stir-the-pot'] = ['core'];
const hollow = (u) => supine({ pelvis: [115, G - 6], torso: u ? 168 : 180, legs: [[u ? 12 : 0, u ? 12 : 0], [u ? 12 : 0, u ? 12 : 0]], arms: [[u ? 165 : 175, u ? 165 : 175], null] });
def('core-hollow-body-hold', fr(hollow(false), () => ''), fr(hollow(true), () => ''));
HL['core-hollow-body-hold'] = ['core'];
const walkP = (a, b, o = {}) => stand(100, { legs: [a, b], arms: [[270, 270], null], ...o });
def('core-farmers-walk', fr(walkP([292, 270], [248, 262]), (j) => dumb([j.handN[0], j.handN[1] - 2])), fr(walkP([248, 262], [292, 270]), (j) => dumb([j.handN[0], j.handN[1] - 2])));
HL['core-farmers-walk'] = ['core']; al('lombare-carico-asimmetrico', 'core-farmers-walk', ['core']); al('cervicale-farmer-collo-neutro', 'core-farmers-walk', ['collo']);
def('core-rotazione-tronco-parete', fr(stand(90, { arms: [[300, 100], [296, 100]] }), (j) => wall(188) + band(j.handN, [188, j.handN[1]])), fr(stand(90, { arms: [[0, 0], [4, 4]] }), (j) => wall(188) + band(j.handN, [188, j.handN[1]])));
HL['core-rotazione-tronco-parete'] = ['core']; al('lombare-landmine-rotazione', 'core-rotazione-tronco-parete', ['core']); al('toracica-toracica-rotazione-landmine', 'core-rotazione-tronco-parete', ['core']);

// Cervicale
HL['cervicale-mobilita-generale'] = ['collo'];
def('cervicale-mobilita-generale', fr(cs({ headDir: 68 }), (j) => chair(80) + arrow([hd(j)[0] + 8, hd(j)[1] - 14], [hd(j)[0] + 14, hd(j)[1] + 4])), fr(cs({ headDir: 112 }), (j) => chair(80) + arrow([hd(j)[0] - 8, hd(j)[1] - 14], [hd(j)[0] - 14, hd(j)[1] + 4])));
def('cervicale-retrazione-mento', fr(cs({ headDir: 76 }), () => chair(80)), fr(cs({ headDir: 94 }), (j) => chair(80) + arrow([hd(j)[0] + 8, hd(j)[1] - 14], [hd(j)[0] - 8, hd(j)[1] - 14])));
const hand2head = (dx, dy, ar) => (j) => chair(80) + ar(j);
def('cervicale-isometria-flessione', fr(cs({ arms: [{ reach: [88, G - 81] }, null] }), (j) => chair(80) + arrow([hd(j)[0] + 14, hd(j)[1] - 14], [hd(j)[0] + 6, hd(j)[1] - 14])), fr(cs({ arms: [{ reach: [88, G - 81] }, null] }), (j) => chair(80)));
def('cervicale-isometria-estensione', fr(cs({ arms: [{ reach: [72, G - 79] }, null] }), (j) => chair(80) + arrow([hd(j)[0] - 16, hd(j)[1] - 14], [hd(j)[0] - 6, hd(j)[1] - 14])), fr(cs({ arms: [{ reach: [72, G - 79] }, null] }), () => chair(80)));
const fHead = (hdn, o = {}) => front({ legs: [[262, 270], [278, 270]], headDir: hdn, arms: [[300, 300], [240, 240]], ...o });
def('cervicale-isometria-laterale', fr(fHead(90, { arms: [{ reach: [108, G - 110] }, [240, 240]] }), (j) => arrow([j.head[0] + 18, j.head[1]], [j.head[0] + 10, j.head[1]])), fr(fHead(90, { arms: [[300, 300], { reach: [92, G - 110] }] }), (j) => arrow([j.head[0] - 18, j.head[1]], [j.head[0] - 10, j.head[1]])));
def('cervicale-stretching-trapezio', fr(fHead(90), () => ''), fr(fHead(70, { arms: [{ reach: [108, G - 118] }, [240, 240]] }), (j) => arrow([j.head[0] + 6, j.head[1] - 18], [j.head[0] + 14, j.head[1] - 10])));
def('cervicale-stretch-scaleni', fr(fHead(90), () => ''), fr(fHead(70, { arms: [[300, 300], { reach: [86, G - 92] }] }), (j) => arrow([j.head[0] + 6, j.head[1] - 18], [j.head[0] + 14, j.head[1] - 10])));
def('cervicale-stretching-elevatore-scapola', fr(cs(), () => chair(80)), fr(cs({ headDir: 62, arms: [{ reach: [90, G - 87] }, null] }), (j) => chair(80) + arrow([hd(j)[0] + 4, hd(j)[1] - 14], [hd(j)[0] + 12, hd(j)[1] - 4])));
def('cervicale-isometrici-rotazione', fr(fHead(90, { arms: [{ reach: [108, G - 108] }, [240, 240]] }), (j) => arrow([j.head[0] + 18, j.head[1] - 6], [j.head[0] + 10, j.head[1] - 6])), fr(fHead(90, { arms: [[300, 300], { reach: [92, G - 108] }] }), (j) => arrow([j.head[0] - 18, j.head[1] - 6], [j.head[0] - 10, j.head[1] - 6])));
def('cervicale-rinforzo-profondi', fr(supL([55, 305], [55, 305]), (j) => ball([j.head[0], j.head[1] + 4], 4)), fr(supL([55, 305], [55, 305]), (j) => ball([j.head[0], j.head[1] + 4], 4) + dn([j.head[0], j.head[1] - 4])));
def('cervicale-flessione-craniocervicale', fr(supL([55, 305], [55, 305], { headDir: 180 }), () => ''), fr(supL([55, 305], [55, 305], { headDir: 205 }), (j) => arrow([j.head[0] - 10, j.head[1] - 12], [j.head[0] + 2, j.head[1] - 6])));
def('cervicale-resistenza-flessori-collo', fr(supL([55, 305], [55, 305]), () => ''), fr(supL([55, 305], [55, 305], { headDir: 150 }), (j) => up([j.head[0], j.head[1] - 6])));
def('cervicale-estensione-collo-prono', fr(proneLie({ headDir: 190 }), () => ''), fr(proneLie({ headDir: 150 }), (j) => up([j.head[0], j.head[1] - 6])));
def('cervicale-postura-seduta', fr(seat(80, { torso: 78, headDir: 62, arms: [[300, 340], null] }), () => seatDesk()), fr(seat(80, { torso: 90, headDir: 90, arms: [[290, 345], null] }), (j) => seatDesk() + arrow([j.sh[0] - 6, j.sh[1] - 12], [j.sh[0] - 6, j.sh[1] - 28])));
al('cervicale-pause-attive-lavoro', 'cervicale-postura-seduta', ['collo']); al('postura-attivazione-scapole-seduti', 'cervicale-postura-seduta', ['spalla']);
def('cervicale-scapular-clock', fr(stand(100, { arms: [[282, 285], null] }), (j) => circ([j.sh[0] - 8, j.sh[1] - 2], 8)), fr(stand(100, { arms: [[282, 285], null] }), (j) => circ([j.sh[0] - 8, j.sh[1] - 2], 12)));
def('cervicale-rotazione-assistita-asciugamano', fr(cs({ arms: [{ reach: [74, G - 92] }, { reach: [90, G - 92] }] }), (j) => chair(80) + stickL(j.handN, j.handF)), fr(cs({ headDir: 100, arms: [{ reach: [72, G - 92] }, { reach: [92, G - 92] }] }), (j) => chair(80) + stickL(j.handN, j.handF) + circ([j.head[0], j.head[1] - 18], 6)));
def('cervicale-propriocezione-testa-bersaglio', fr(cs(), (j) => chair(80) + wall(176) + target(170, j.head[1]) + laser(j.head, [170, j.head[1]])), fr(cs({ headDir: 80 }), (j) => chair(80) + wall(176) + target(170, G - 100) + laser(j.head, [170, G - 100])));
def('cervicale-slider-mediano-cervicale', fr(fHead(75, { arms: [[0, 0], [240, 240]] }), () => ''), fr(fHead(105, { arms: [[330, 330], [240, 240]] }), () => ''));
def('cervicale-flessione-laterale-elastico', fr(fHead(90), (j) => band([j.head[0] - 6, j.head[1]], [150, G - 20])), fr(fHead(72), (j) => band([j.head[0] - 6, j.head[1]], [150, G - 20])));
al('cervicale-rinforzo-elastico-scapole', 'spalla-face-pull', ['collo', 'spalla']);

// Lombare
HL['lombare-ginocchia-al-petto'] = ['core'];
def('lombare-ginocchia-al-petto', fr(supL([55, 305], [55, 305]), () => ''), fr(supine({ legs: [ik([140, G - 6], [160, G - 30]), [55, 305]], arms: [{ reach: [150, G - 38] }, null] }), () => ''));
const rot = (a) => supine({ legs: [[a, 300 + (a - 55) / 2], [a, 300 + (a - 55) / 2]], arms: [[355, 355], null] });
def('lombare-rotazione-ginocchia-laterali', fr(supL([55, 305], [55, 305]), () => ''), fr(supine({ legs: [[22, 300], [24, 302]], arms: [[355, 355], null] }), (j) => arrow([j.kneeN[0] - 4, j.kneeN[1] - 14], [j.kneeN[0] + 10, j.kneeN[1] - 2])));
al('generale-mobilita-lombare-rotazione', 'lombare-rotazione-ginocchia-laterali', ['core']);
def('lombare-abdominal-bracing', fr(supL([55, 305], [55, 305]), () => ''), fr(supL([55, 305], [55, 305]), (j) => arrow2([j.pelvis[0] - 14, j.pelvis[1] - 18], [j.pelvis[0] - 14, j.pelvis[1] - 6])));
HL['lombare-abdominal-bracing'] = ['core']; al('bacino-transverso-attivazione', 'lombare-abdominal-bracing', ['core']); al('bacino-respirazione-core', 'lombare-abdominal-bracing', ['core']);
def('bacino-basculamento', fr(supL([55, 305], [55, 305], { torso: 176 }), (j) => arrow([j.pelvis[0] - 6, j.pelvis[1] - 14], [j.pelvis[0] - 18, j.pelvis[1] - 6])), fr(supL([55, 305], [55, 305], { torso: 184 }), (j) => arrow([j.pelvis[0] - 18, j.pelvis[1] - 6], [j.pelvis[0] - 6, j.pelvis[1] - 14])));
HL['bacino-basculamento'] = ['core']; al('postura-mobilita-bacino', 'bacino-basculamento', ['core']);
def('bacino-controllo-lombo-pelvico', fr(supL([55, 305], [55, 305]), () => ''), fr(supL([55, 305], [30, 30]), () => ''));
HL['bacino-controllo-lombo-pelvico'] = ['core'];
def('lombare-cyclette-lombare', fr(bikeP(10, { hl: ['core'] }), bikeProp), fr(bikeP(190, { hl: ['core'] }), bikeProp));
al('stenosi-cyclette-flessione', 'lombare-cyclette-lombare', ['core']);
const hingeBar = (hinge, o = {}) => hinge ? { pelvis: [88, G - 56], torso: 40, legs: [ik([88, G - 56], [102, G]), ik([88, G - 56], [98, G])], arms: [[270, 270], null], ...o } : stand(100, { arms: [[282, 285], null], ...o });
const rodBack = (j) => stickL([j.pelvis[0] - 4, j.pelvis[1] + 2], [j.head[0] - 2, j.head[1] - 2]);
def('lombare-hip-hinge-bastone', fr(hingeBar(false), rodBack), fr(hingeBar(true), rodBack));
HL['lombare-hip-hinge-bastone'] = ['gluteo'];
def('lombare-roll-up-controllato', fr(supine({ legs: [[0, 0], [0, 0]], arms: [[90, 90], null] }), () => ''), fr({ pelvis: [120, G - 6], torso: 100, legs: [[0, 0], [0, 0]], arms: [[345, 345], null] }, () => arrow([84, G - 50], [92, G - 28])));
HL['lombare-roll-up-controllato'] = ['core'];
const kbA = (low) => low ? { pelvis: [86, G - 54], torso: 38, legs: [ik([86, G - 54], [104, G]), ik([86, G - 54], [98, G])], arms: [[285, 285], null] } : stand(100, { arms: [[282, 285], null] });
def('lombare-stacco-progressivo', fr(kbA(true), (j) => kb([j.handN[0], j.handN[1] + 10])), fr(kbA(false), (j) => kb([j.handN[0], j.handN[1] + 10])));
HL['lombare-stacco-progressivo'] = ['gluteo'];
def('lombare-kettlebell-swing', fr(kbA(true), (j) => kb([j.handN[0] - 6, j.handN[1] + 10])), fr(stand(100, { arms: [[10, 10], null] }), (j) => kb([j.handN[0] + 8, j.handN[1] - 2])));
HL['lombare-kettlebell-swing'] = ['gluteo'];
def('lombare-cammino-intervallato-lombare', fr(walkP([292, 270], [248, 262], { arms: [[285, 285], [255, 255]] }), () => ''), fr(walkP([248, 262], [292, 270], { arms: [[255, 255], [285, 285]] }), () => ''));
for (const id of ['generale-cammino', 'riscaldamento-cammino-veloce']) al(id, 'lombare-cammino-intervallato-lombare', []);
def('stenosi-flessione-lombare-seduti', fr(seat(80, { arms: [[282, 285], null] }), () => chair(80)), fr(seat(80, { torso: 40, arms: [{ reach: [112, G - 36] }, null] }), () => chair(80)));
HL['stenosi-flessione-lombare-seduti'] = ['core'];
def('sciatico-slider-neurale', fr(seat(80, { headDir: 62, legs: [[0, 270], [0, 270]] }), () => chair(80)), fr(seat(80, { headDir: 112, legs: [[0, 5], [0, 270]] }), () => chair(80)));
HL['sciatico-slider-neurale'] = ['polpaccio'];

// Toracica
def('toracica-open-book', fr(sideLieHip(...closed, { arms: [[355, 355], [355, 355]] }), () => ''), fr(sideLieHip(...closed, { arms: [[355, 355], [130, 150]] }), (j) => circ([j.handF[0], j.handF[1] - 12], 6)));
HL['toracica-open-book'] = ['core']; al('generale-mobilita-toracica', 'toracica-open-book', ['core']);
const nape = (tor) => seat(80, { torso: tor, arms: [[115, 245], null] });
def('toracica-estensione-schienale', fr(nape(80), () => chair(80)), fr(nape(102), (j) => chair(80) + arrow([j.sh[0] - 14, j.sh[1] + 4], [j.sh[0] - 22, j.sh[1] - 4])));
HL['toracica-estensione-schienale'] = ['core'];
def('toracica-estensione-foam-roller', fr(supL([55, 305], [55, 305], { arms: [[130, 250], null] }), (j) => ball([96, G - 8], 8)), fr(supL([55, 305], [55, 305], { arms: [[130, 250], null], torso: 172, headDir: 200 }), (j) => ball([100, G - 8], 8) + arrow([84, G - 24], [72, G - 20])));
HL['toracica-estensione-foam-roller'] = ['core'];
def('toracica-thread-the-needle', fr(quad(110), () => ''), fr(quad(110, { arms: [[270, 270], [330, 10]] }), (j) => circ([j.sh[0] - 4, j.sh[1] - 20], 7)));
HL['toracica-thread-the-needle'] = ['core'];
def('toracica-respirazione-costale-3d', fr(seat(80, { arms: [[290, 130], null] }), () => chair(80)), fr(seat(80, { arms: [[290, 130], null] }), (j) => chair(80) + arrow2([j.sh[0] - 14, j.sh[1] + 12], [j.sh[0] + 14, j.sh[1] + 12])));
HL['toracica-respirazione-costale-3d'] = ['core']; al('scoliosi-respirazione-rotazionale', 'toracica-respirazione-costale-3d', ['core']);
al('toracica-rematore-retrazione', 'spalla-rematore-elastico-spalla', ['core', 'spalla']);
def('toracica-rotazione-seduta-bastone', fr(front({ arms: [[190, 190], [350, 350]], legs: [[262, 270], [278, 270]] }), (j) => stickL(j.handN, j.handF)), fr(front({ arms: [[190, 190], [350, 350]], legs: [[262, 270], [278, 270]] }), (j) => stickL(j.handN, j.handF) + arrow2([j.sh[0] - 22, j.sh[1] - 12], [j.sh[0] + 22, j.sh[1] - 12])));
HL['toracica-rotazione-seduta-bastone'] = ['core'];
const pa = (w) => front({ arms: [[w, w], [180 - (w), 180 - (w)]], legs: [[262, 270], [278, 270]] });
def('toracica-pull-apart', fr(front({ arms: [[350, 350], [190, 190]], legs: [[262, 270], [278, 270]] }), (j) => band(j.handN, j.handF)), fr(front({ arms: [[0, 0], [180, 180]], legs: [[262, 270], [278, 270]] }), (j) => band(j.handN, j.handF)));
HL['toracica-pull-apart'] = ['spalla'];
def('toracica-rematore-sospeso', fr({ pelvis: [84, G - 58], torso: 114, legs: [[270, 270], [270, 270]], arms: [{ reach: [128, G - 108] }, null] }, (j) => `<line class="fx-stick" x1="150" y1="24" x2="${n1(j.handN[0])}" y2="${n1(j.handN[1])}"/>`), fr({ pelvis: [94, G - 58], torso: 100, legs: [[270, 270], [270, 270]], arms: [[280, 100], null] }, (j) => `<line class="fx-stick" x1="150" y1="24" x2="${n1(j.handN[0])}" y2="${n1(j.handN[1])}"/>`));
HL['toracica-rematore-sospeso'] = ['spalla', 'core'];

// Generale e riscaldamento
def('generale-stretching-ischiocrurali', fr(longSit(), () => ''), fr({ pelvis: [70, G - 6], torso: 48, legs: [[0, 0], [0, 0]], arms: [{ reach: [128, G - 8] }, null] }, () => ''));
HL['generale-stretching-ischiocrurali'] = ['polpaccio']; al('generale-stretching-catena-posteriore', 'generale-stretching-ischiocrurali', ['polpaccio']);
def('generale-stretching-catena-posteriore', fr(stand(100, { arms: [[282, 285], null] }), () => ''), fr({ pelvis: [96, G - 58], torso: 25, legs: [[270, 270], [270, 270]], arms: [[268, 268], null], headDir: 295 }, () => ''));
HL['generale-stretching-catena-posteriore'] = ['polpaccio'];
al('generale-stretching-polpaccio', 'caviglia-stretch-tendine-achille', ['polpaccio']);
def('generale-stretching-quadricipite', fr(stand(100, { arms: [{ reach: [150, G - 84] }, null] }), () => wall(156)), fr(stand(100, { legs: [[270, 150], [270, 270]], arms: [{ reach: [150, G - 84] }, { reach: [86, G - 30] }] }), () => wall(156)));
HL['generale-stretching-quadricipite'] = ['quadricipite'];
const butterfly = (d) => front({ pelvis: [100, G - 6], legs: [[345 - d, 195 + d], [195 + d, 345 - d]], arms: [[300, 300], [240, 240]], torso: 90 });
def('generale-stretching-adduttori', fr(butterfly(0), () => ''), fr(butterfly(18), (j) => arrow([j.kneeN[0] + 4, j.kneeN[1] - 14], [j.kneeN[0] + 4, j.kneeN[1] - 2]) + arrow([j.kneeF[0] - 4, j.kneeF[1] - 14], [j.kneeF[0] - 4, j.kneeF[1] - 2])));
HL['generale-stretching-adduttori'] = ['gluteo'];
def('generale-mobilita-spalle-cerchi', fr(stand(100, { arms: [[270, 270], null] }), (j) => circ([j.sh[0] + 14, j.sh[1]], 12)), fr(stand(100, { arms: [[90, 90], null] }), (j) => circ([j.sh[0] + 14, j.sh[1] - 8], 12)));
HL['generale-mobilita-spalle-cerchi'] = ['spalla']; al('riscaldamento-mobilita-dinamica-arti-superiori', 'generale-mobilita-spalle-cerchi', ['spalla']); al('riscaldamento-mobilita-articolare-generale', 'generale-mobilita-spalle-cerchi', ['spalla']);
def('generale-mobilita-anca-cerchi', fr(stand(100, { legs: [[270, 270], [330, 280]], arms: [[300, 300], null] }), (j) => circ([j.kneeF[0] + 6, j.kneeF[1] - 8], 9)), fr(stand(100, { legs: [[270, 270], [340, 270]], arms: [[300, 300], null] }), (j) => circ([j.kneeF[0] + 6, j.kneeF[1] - 8], 11)));
HL['generale-mobilita-anca-cerchi'] = ['gluteo'];
def('generale-mobilita-squat-flow', fr(sqPose(100, 0), () => ''), fr(sqPose(94, 1, { arms: [[40, 130], null] }), () => ''));
HL['generale-mobilita-squat-flow'] = ['quadricipite', 'gluteo'];
def('generale-nuoto-a-secco', fr(stand(100, { arms: [[30, 40], [250, 250]] }), (j) => circ([j.sh[0] + 6, j.sh[1] - 20], 9)), fr(stand(100, { arms: [[250, 250], [30, 40]] }), (j) => circ([j.sh[0] + 6, j.sh[1] - 20], 9)));
HL['generale-nuoto-a-secco'] = ['spalla'];
def('postura-consapevolezza-specchio', fr(stand(100, { torso: 82, headDir: 70 }), () => ''), fr(stand(100), (j) => `<line class="fx-acc fx-dash" x1="100" y1="12" x2="100" y2="${G}"/>`));
HL['postura-consapevolezza-specchio'] = ['collo']; al('scoliosi-autocorrezione-specchio', 'postura-consapevolezza-specchio', ['core']);
al('postura-stretching-pettorali', 'spalla-mob-pettorale-porta', ['spalla']); al('postura-angeli-al-muro', 'spalla-wall-slide', ['spalla']);
def('riscaldamento-jumping-jack-basso-impatto', fr(front({ arms: [[282, 285], [258, 255]] }), () => ''), fr(front({ legs: [[250, 255], [290, 285]], arms: [[60, 60], [120, 120]] }), () => ''));
al('riscaldamento-affondi-dinamici', 'ginocchio-split-squat-statico', ['quadricipite', 'gluteo']);
def('riscaldamento-skip-basso', fr(stand(100, { legs: [[0, 270], [270, 270]], arms: [[300, 80], [240, 80]] }), () => ''), fr(stand(100, { legs: [[270, 270], [0, 270]], arms: [[240, 80], [300, 80]] }), () => ''));
HL['riscaldamento-skip-basso'] = ['quadricipite'];
def('bacino-squat-sumo', fr(front({ pelvis: [100, G - 58], legs: [[250, 255], [290, 285]], arms: [[300, 300], [240, 240]] }), () => ''), fr(front({ pelvis: [100, G - 40], legs: [[320, 270], [220, 270]], arms: [[300, 330], [240, 210]] }), () => ''));
HL['bacino-squat-sumo'] = ['gluteo', 'quadricipite'];
def('bacino-stabilita-monopodalica', fr(front({ legs: [[270, 270], [275, 215]], arms: [[300, 300], [240, 240]] }), () => ''), fr(front({ legs: [[270, 270], [275, 215]], arms: [[300, 300], [240, 240]] }), (j) => arrow2([j.pelvis[0] - 18, j.pelvis[1]], [j.pelvis[0] + 18, j.pelvis[1]])));
HL['bacino-stabilita-monopodalica'] = ['gluteo'];
def('bacino-mobilita-lombo-pelvica', fr(seat(80, { torso: 80, arms: [[282, 285], null] }), () => chair(80)), fr(seat(80, { torso: 100, arms: [[282, 285], null] }), () => chair(80)));
HL['bacino-mobilita-lombo-pelvica'] = ['core'];

// ---- Equilibrio, respirazione, funzionale, anziani, sport, acqua, combattimento, neuro, vestibolare, linfatico, pelvi, pediatria e altro
const water = (y = G - 52) => `<rect class="fx-water" x="6" y="${y}" width="188" height="${G + 2 - y}"/><path class="fx-prop" d="M6,${y} q12,-5 24,0 t24,0 t24,0 t24,0 t24,0 t24,0 t24,0 t24,0"/>`;
const eyes = (j) => eyesClosed(j.head);
const spk = (j, t) => `<text class="fx-num" x="${n1(j.head[0] + 10)}" y="${n1(j.head[1] - 10)}">${t}</text>`;
const one = (o = {}) => stand(100, { legs: lift, arms: [[330, 330], [30, 30]], ...o });
def('equilibrio-monopodalico-base', fr(one(), () => ''), fr(one(), (j) => arrow2([j.pelvis[0] - 16, G - 130], [j.pelvis[0] + 16, G - 130])));
def('equilibrio-occhi-chiusi', fr(one(), eyes), fr(one(), eyes));
def('equilibrio-superficie-instabile', fr(stand(100, { arms: [[330, 330], [30, 30]] }), (j) => pad(100, G, 70)), fr(stand(100, { arms: [[330, 330], [30, 30]] }), (j) => pad(100, G, 70) + arrow2([84, G - 130], [116, G - 130])));
al('equilibrio-perturbazioni', 'ginocchio-perturbazioni-monopodaliche', ['polpaccio']);
def('equilibrio-lancio-palla', fr(one({ arms: [[10, 10], [14, 14]] }), (j) => ball([j.handN[0] + 6, j.handN[1] - 8], 7)), fr(one({ arms: [[10, 10], [14, 14]] }), (j) => ball([j.handN[0] + 24, j.handN[1] - 8], 7) + arrow([j.handN[0] + 6, j.handN[1] - 20], [j.handN[0] + 34, j.handN[1] - 20])));
const tan = () => stand(100, { legs: [[280, 268], [260, 272]], arms: [[300, 300], [240, 240]] });
def('equilibrio-tandem', fr(tan(), () => `<line class="fx-prop" x1="30" y1="${G + 2}" x2="170" y2="${G + 2}"/>`), fr(stand(100, { legs: [[285, 266], [255, 274]], arms: [[300, 300], [240, 240]] }), () => `<line class="fx-prop" x1="30" y1="${G + 2}" x2="170" y2="${G + 2}"/>`));
al('equilibrio-camminata-linea', 'equilibrio-tandem', []); 
al('equilibrio-affondo-dinamico', 'ginocchio-split-squat-statico', ['quadricipite', 'gluteo']);
def('equilibrio-star-excursion', fr(stand(100, { legs: [[270, 270], ik([100, G - 58], [136, G - 6])], arms: [[330, 330], [30, 30]] }), () => ''), fr(stand(100, { legs: [[270, 270], ik([100, G - 58], [62, G - 8], false)], arms: [[330, 330], [30, 30]] }), () => ''));
def('equilibrio-doppio-compito', fr(one(), (j) => spk(j, '20, 17…')), fr(one(), (j) => spk(j, '20, 17…')));
for (const id of ['equilibrio-monopodalico-base', 'equilibrio-occhi-chiusi', 'equilibrio-superficie-instabile', 'equilibrio-lancio-palla', 'equilibrio-tandem', 'equilibrio-star-excursion', 'equilibrio-doppio-compito', 'equilibrio-camminata-linea']) HL[id] = ['polpaccio'];

// Respirazione
const sb = (arrowOn, o = {}) => supL([55, 305], [55, 305], { arms: [{ reach: [112, G - 18] }, { reach: [120, G - 16] }], ...o });
def('respirazione-diaframmatica', fr(sb(false), () => ''), fr(sb(true), (j) => arrow([116, G - 14], [116, G - 30])));
al('pelvi-respiro-rilassamento', 'respirazione-diaframmatica', ['core']); al('respirazione-rilassamento', 'respirazione-diaframmatica', ['core']); al('linfa-respirazione-drenante', 'respirazione-diaframmatica', ['core']);
HL['respirazione-diaframmatica'] = ['core'];
al('respirazione-costale', 'toracica-respirazione-costale-3d', ['core']); al('resp-respiro-controllato-asma', 'toracica-respirazione-costale-3d', ['core']); al('resp-ciclo-attivo-respiro', 'toracica-respirazione-costale-3d', ['core']);
def('respirazione-labbra-socchiuse', fr(seat(80, { arms: [[282, 285], null] }), () => chair(80)), fr(seat(80, { arms: [[282, 285], null] }), (j) => chair(80) + arrow([j.head[0] + 9, j.head[1] + 1], [j.head[0] + 34, j.head[1] + 1])));
HL['respirazione-labbra-socchiuse'] = ['core']; al('resp-tecniche-espettorazione', 'respirazione-labbra-socchiuse', ['core']);
def('resp-spirometria-incentivante', fr(seat(80, { arms: [{ reach: [100, G - 90] }, null] }), (j) => chair(80) + `<rect class="fx-prop fx-fillrect" x="${n1(j.head[0] + 12)}" y="${n1(j.head[1] - 6)}" width="10" height="24" rx="3"/>`), fr(seat(80, { arms: [{ reach: [100, G - 90] }, null] }), (j) => chair(80) + `<rect class="fx-prop fx-fillrect" x="${n1(j.head[0] + 12)}" y="${n1(j.head[1] - 6)}" width="10" height="24" rx="3"/>` + arrow([j.head[0] + 32, j.head[1] + 4], [j.head[0] + 16, j.head[1] + 4])));
HL['resp-spirometria-incentivante'] = ['core'];
def('respirazione-controllo-sforzo', fr(sqPose(100, 0.6, { arms: [[340, 340], null] }), (j) => arrow([j.head[0] + 9, j.head[1]], [j.head[0] + 30, j.head[1]])), fr(sqPose(100, 0, { arms: [[340, 340], null] }), (j) => arrow([j.head[0] + 9, j.head[1]], [j.head[0] + 30, j.head[1]])));
HL['respirazione-controllo-sforzo'] = ['core']; al('respirazione-toracica-mobilita', 'toracica-open-book', ['core']);
al('resp-cammino-intervallato', 'lombare-cammino-intervallato-lombare', []); al('resp-sit-to-stand-fatica', 'ginocchio-sit-to-stand-controllato', ['quadricipite']);
def('resp-rinforzo-arti-sup-respiro', fr(stand(100, { arms: [[270, 270], null] }), (j) => dumb(j.handN)), fr(stand(100, { arms: [[10, 10], null] }), (j) => dumb(j.handN) + arrow([j.head[0] + 9, j.head[1]], [j.head[0] + 30, j.head[1]])));
HL['resp-rinforzo-arti-sup-respiro'] = ['spalla'];

// Funzionale
al('funzionale-squat-completo', 'ginocchio-eccentrico-quad', ['quadricipite', 'gluteo']); al('funzionale-deadlift-kettlebell', 'lombare-stacco-progressivo', ['gluteo']);
def('funzionale-push-up', fr(prone(125, 35, { toeH: 0 }), () => ''), fr(prone(125, 24, { toeH: 0, arms: [[225, 315], null] }), () => ''));
HL['funzionale-push-up'] = ['spalla', 'core']; al('funzionale-trazione-elastico', 'spalla-face-pull', ['spalla']);
al('funzionale-carry', 'core-farmers-walk', ['core']); al('funzionale-rotazione-tronco-carico', 'core-rotazione-tronco-parete', ['core']); al('funzionale-squat-jump', 'tendinopatia-rotulea-salto-contromovimento', ['quadricipite']);
al('funzionale-plank-dinamico', 'spalla-plank-shoulder-tap', ['core']);
def('funzionale-step-up-carico', fr(stepUpA(), (j) => box(108, 40, 20) + dumb(j.handN)), fr(stepUpB(), (j) => box(108, 40, 20) + dumb(j.handN)));
HL['funzionale-step-up-carico'] = ['quadricipite', 'gluteo'];
def('funzionale-circuito-misto', fr(sqPose(100, 0.7), () => ''), fr(prone(125, 35, { toeH: 0 }), () => ''));
HL['funzionale-circuito-misto'] = ['core', 'quadricipite'];

// Anziani
al('anziani-alzata-sedia', 'ginocchio-sit-to-stand-controllato', ['quadricipite']); al('anziani-rinforzo-quadricipite-seduti', 'ginocchio-leg-extension-range-protetto', ['quadricipite']);
al('anziani-cammino-assistito', 'postchir-anca-cammino-con-ausili', []); al('anziani-doppio-compito-cammino', 'lombare-cammino-intervallato-lombare', []); al('anziani-stretching-dolce', 'generale-stretching-ischiocrurali', ['polpaccio']);
al('anziani-esercizi-mano-funzionali', 'polso-mobilita-flesso-estensione', ['gomito']);
def('anziani-equilibrio-appoggio', fr(stand(90, { arms: [{ reach: [150, G - 72] }, null] }), () => wall(156)), fr(stand(90, { legs: lift, arms: [{ reach: [150, G - 72] }, null] }), () => wall(156)));
HL['anziani-equilibrio-appoggio'] = ['polpaccio'];
def('anziani-mobilita-anca-seduti', fr(seat(80, { legs: [[10, 270], [0, 270]], arms: [[282, 285], null] }), () => chair(80)), fr(seat(80, { legs: [[0, 270], [10, 270]], arms: [[282, 285], null] }), () => chair(80)));
HL['anziani-mobilita-anca-seduti'] = ['quadricipite'];
def('anziani-rinforzo-polpacci-seduti', fr(seat(80, { legs: [[0, 270], [0, 270]], arms: [[282, 285], null] }), () => chair(80)), fr(seat(80, { legs: [[0, 270], [0, 270]], arms: [[282, 285], null] }), (j) => chair(80) + up([j.footN[0] - 6, G - 6])));
HL['anziani-rinforzo-polpacci-seduti'] = ['polpaccio'];
def('anziani-cammino-ostacoli-bassi', fr(stand(100, { legs: [[285, 262], [250, 268]], arms: [[300, 300], [240, 240]] }), () => `<rect class="fx-prop fx-fillrect" x="124" y="${G - 8}" width="14" height="8"/>`), fr(stand(100, { legs: [[250, 268], [320, 255]], arms: [[240, 240], [300, 300]] }), () => `<rect class="fx-prop fx-fillrect" x="124" y="${G - 8}" width="14" height="8"/>`));
HL['anziani-cammino-ostacoli-bassi'] = ['quadricipite'];

// Sport
const runP = (o = {}) => ({ pelvis: [100, G - 58], torso: 80, legs: [ik([100, G - 58], [130, G - 24]), ik([100, G - 58], [68, G - 26], false)], arms: [[320, 70], [250, 100]], ...o });
def('sport-corsa-progressiva', fr(runP(), () => ''), fr(runP({ legs: [ik([100, G - 58], [70, G - 24], false), ik([100, G - 58], [128, G - 26])], arms: [[250, 100], [320, 70]] }), () => ''));
HL['sport-corsa-progressiva'] = ['quadricipite']; al('muscolo-corsa-progressiva-lesione', 'sport-corsa-progressiva', ['quadricipite']);
def('sport-sprint-progressivi', fr(runP({ torso: 70 }), () => arrow([20, G - 130], [76, G - 130])), fr(runP({ torso: 70, legs: [ik([100, G - 58], [70, G - 24], false), ik([100, G - 58], [128, G - 26])], arms: [[250, 100], [320, 70]] }), () => arrow([20, G - 130], [76, G - 130])));
HL['sport-sprint-progressivi'] = ['quadricipite'];
def('sport-agility-scaletta', fr(stand(100, { legs: [[285, 262], [250, 268]], arms: [[320, 70], [250, 100]] }), () => [40, 70, 100, 130, 160].map((x) => `<line class="fx-prop" x1="${x}" y1="${G - 1}" x2="${x}" y2="${G + 3}"/>`).join('') + `<line class="fx-prop" x1="30" y1="${G + 2}" x2="170" y2="${G + 2}"/>`), fr(stand(100, { legs: [[250, 268], [285, 262]], arms: [[250, 100], [320, 70]] }), () => `<line class="fx-prop" x1="30" y1="${G + 2}" x2="170" y2="${G + 2}"/>`));
HL['sport-agility-scaletta'] = ['polpaccio'];
al('sport-cambio-direzione', 'tendinopatia-rotulea-cambio-direzione-tend', ['quadricipite']); al('sport-pliometria-base', 'tendinopatia-rotulea-salto-contromovimento', ['quadricipite']); al('sport-test-funzionale-ritorno', 'ginocchio-hop-test-progressivo', ['quadricipite']);
al('sport-rinforzo-eccentrico-ischiocrurali', 'ginocchio-hamstring-curl-scivolamento', ['gluteo']); al('sport-core-stability-avanzato', 'core-stir-the-pot', ['core']); al('sport-riscaldamento-strutturato', 'riscaldamento-jumping-jack-basso-impatto', []);
def('sport-gesto-tecnico-specifico', fr(stand(100, { legs: stag, arms: [[100, 190], [250, 100]] }), (j) => ball([j.handN[0] - 4, j.handN[1] - 8], 7)), fr(stand(100, { legs: [[290, 262], [245, 268]], arms: [[20, 10], [250, 100]], torso: 96 }), (j) => ball([j.handN[0] + 8, j.handN[1]], 7) + arrow([j.handN[0] + 20, j.handN[1]], [j.handN[0] + 50, j.handN[1]])));
HL['sport-gesto-tecnico-specifico'] = ['spalla'];

// Acqua
const wp1 = (o) => stand(100, { arms: [[282, 285], null], ...o });
const aw = (pose) => fr(pose, () => water());
def('acqua-cammino-vasca', aw(wp1({ legs: [[285, 262], [250, 268]] })), aw(wp1({ legs: [[250, 268], [285, 262]] })));
def('acqua-mobilita-articolare', aw(wp1({ arms: [[270, 270], null] })), aw(wp1({ arms: [[0, 0], null] })));
def('acqua-rinforzo-arti-inferiori', aw(wp1()), aw(wp1({ legs: [[270, 270], [330, 300]] })));
def('acqua-aquajogging', aw(runP({ pelvis: [100, G - 70] })), aw(runP({ pelvis: [100, G - 70], legs: [ik([100, G - 70], [70, G - 40], false), ik([100, G - 70], [126, G - 42])] })));
def('acqua-equilibrio', aw(wp1({ legs: lift, arms: [[330, 330], [30, 30]] })), aw(wp1({ legs: lift, arms: [[320, 320], [40, 40]] })));
def('acqua-stretching-assistito', aw(wp1({ legs: [[270, 150], [270, 270]], arms: [{ reach: [86, G - 30] }, null] })), aw(wp1({ legs: [[270, 150], [270, 270]], arms: [{ reach: [86, G - 30] }, null] })));
def('acqua-rinforzo-arti-superiori', aw(wp1({ arms: [[0, 0], [0, 0]], pelvis: [100, G - 58] })), aw(wp1({ arms: [[40, 40], [320, 320]] })));
def('acqua-camminata-laterale', fr(front({ pelvis: [90, G - 58], arms: [[300, 300], [240, 240]] }), () => water() + arrow([110, G - 30], [150, G - 30])), fr(front({ pelvis: [120, G - 58], arms: [[300, 300], [240, 240]] }), () => water()));
def('acqua-salti-scarico', aw(wp1({ arms: [[282, 285], null] })), aw(wp1({ pelvis: [100, G - 72], arms: [[80, 80], null] })));
def('acqua-rilassamento-galleggiamento', fr(supine({ pelvis: [140, G - 46], arms: [[355, 355], null], legs: [[0, 0], [0, 0]] }), () => water(G - 44)), fr(supine({ pelvis: [140, G - 46], arms: [[355, 355], null], legs: [[0, 0], [0, 0]] }), () => water(G - 44)));
for (const id of Object.keys(D)) if (/^acqua-/.test(id)) HL[id] = ['quadricipite'];
HL['acqua-rinforzo-arti-superiori'] = ['spalla']; HL['acqua-rilassamento-galleggiamento'] = ['core'];

// Combattimento
al('combattimento-rinforzo-cuffia-proiezioni', 'spalla-rotazione-esterna', ['spalla']); al('combattimento-mobilita-dita-presa', 'gomito-grip-isometrico', ['gomito']);
al('combattimento-rinforzo-collo-multidirezionale', 'cervicale-isometria-flessione', ['collo']);
def('combattimento-controllo-caduta-ukemi', fr(supine({ legs: [[55, 305], [55, 305]], arms: [[25, 25], null] }), () => ''), fr(supine({ legs: [[55, 305], [55, 305]], arms: [[330, 330], null], torso: 170 }), (j) => arrow([j.handN[0] + 6, j.handN[1] - 24], [j.handN[0] + 6, j.handN[1] - 6])));
HL['combattimento-controllo-caduta-ukemi'] = ['core'];
al('combattimento-core-antirotazione', 'core-pallof-press', ['core']); al('combattimento-mobilita-anca-guardia', 'generale-stretching-adduttori', ['gluteo']);
al('combattimento-controllo-eccentrico-ginocchio', 'ginocchio-split-squat-statico', ['quadricipite']); al('combattimento-propriocezione-caviglia-dinamica', 'caviglia-propriocezione', ['polpaccio']);
al('combattimento-rinforzo-avambraccio-presa', 'gomito-trazione-presa-sbarra', ['gomito']); al('combattimento-rinforzo-eccentrico-achille-calci', 'caviglia-calf-raise', ['polpaccio']);
al('combattimento-mobilita-toracica-rotazione', 'toracica-open-book', ['core']); al('combattimento-riscaldamento-neuromuscolare', 'riscaldamento-jumping-jack-basso-impatto', []);

// Neurologico
const pillow = (p) => `<rect class="fx-fill" x="${n1(p[0] - 8)}" y="${n1(p[1] - 5)}" width="16" height="10" rx="4"/>`;
def('neuro-posizionamento-letto', fr(supL([0, 0], [0, 0], { arms: [[330, 330], null] }), (j) => pillow([j.head[0] - 6, j.head[1] + 4]) + `<line class="fx-prop" x1="10" y1="${G + 1}" x2="190" y2="${G + 1}"/>`), fr(sideLieHip(...closed, { arms: [[355, 355], [345, 345]] }), (j) => pillow([j.head[0] - 6, j.head[1] + 4]) + pillow([j.kneeN[0] + 6, j.kneeN[1] + 8])));
def('neuro-mobilizzazione-passiva-arto', fr(supL([0, 0], [0, 0], { arms: [[355, 355], [20, 20]] }), () => ''), fr(supL([0, 0], [0, 0], { arms: [[100, 100], [100, 100]] }), (j) => arrow([j.handN[0] + 8, j.handN[1] + 14], [j.handN[0] + 8, j.handN[1] - 4])));
al('neuro-stretching-spasticita', 'gomito-stretch-flessori', ['gomito']);
def('neuro-controllo-tronco-seduto', fr(seat(80, { arms: [[300, 300], null], legs: [[0, 270], [0, 270]] }), () => chair(80)), fr(seat(80, { arms: [[300, 300], null], legs: [[0, 270], [0, 270]], torso: 78 }), (j) => chair(80) + arrow2([j.sh[0] - 14, j.sh[1] - 8], [j.sh[0] + 14, j.sh[1] - 8])));
HL['neuro-controllo-tronco-seduto'] = ['core'];
def('neuro-trasferimenti-letto-sedia', fr(seat(60, { arms: [[300, 300], null] }), () => `<rect class="fx-prop fx-fillrect" x="20" y="${G - 28}" width="70" height="28"/>` + chair(150)), fr(seat(150, { arms: [[300, 300], null] }), () => `<rect class="fx-prop fx-fillrect" x="20" y="${G - 28}" width="70" height="28"/>` + chair(150) + arrow([96, G - 70], [124, G - 70])));
al('neuro-trasferimenti-autonomi', 'neuro-trasferimenti-letto-sedia', ['spalla']); al('neuro-alzata-assistita', 'ginocchio-sit-to-stand-controllato', ['quadricipite']);
const par = () => `<line class="fx-prop" stroke-width="3" x1="40" y1="${G - 62}" x2="170" y2="${G - 62}"/><line class="fx-prop" x1="48" y1="${G - 62}" x2="48" y2="${G}"/><line class="fx-prop" x1="162" y1="${G - 62}" x2="162" y2="${G}"/>`;
def('neuro-carico-arto-plegico', fr(stand(100, { arms: [{ reach: [112, G - 62] }, null] }), par), fr(stand(100, { legs: [[270, 270], [270, 270]], arms: [{ reach: [112, G - 62] }, null], pelvis: [104, G - 58] }), (j) => par() + dn([j.pelvis[0], j.pelvis[1] + 8])));
HL['neuro-carico-arto-plegico'] = ['quadricipite'];
def('neuro-cammino-parallele', fr(stand(100, { legs: [[285, 262], [250, 268]], arms: [{ reach: [114, G - 62] }, null] }), par), fr(stand(100, { legs: [[250, 268], [285, 262]], arms: [{ reach: [114, G - 62] }, null] }), par));
HL['neuro-cammino-parallele'] = ['quadricipite'];
al('neuro-cammino-ritmo-sonoro', 'lombare-cammino-intervallato-lombare', []);
def('neuro-rotazioni-tronco-parkinson', fr(seat(80, { arms: [[40, 40], [20, 20]] }), () => chair(80)), fr(seat(80, { torso: 82, arms: [[130, 130], [100, 100]] }), (j) => chair(80) + circ([j.sh[0], j.sh[1] - 18], 9)));
HL['neuro-rotazioni-tronco-parkinson'] = ['core'];
def('neuro-movimenti-ampi', fr(front({ arms: [[282, 285], [255, 255]] }), () => ''), fr(front({ legs: [[250, 255], [290, 285]], arms: [[60, 60], [120, 120]] }), () => ''));
al('neuro-compito-funzionale-arto-superiore', 'gomito-estensione-assistita', ['gomito']); al('neuro-rinforzo-sottomassimale', 'spalla-rematore-elastico-spalla', ['spalla']);
al('neuro-cammino-aerobico-supervisionato', 'lombare-cammino-intervallato-lombare', []); al('neuro-equilibrio-dinamico-neuro', 'anziani-cammino-ostacoli-bassi', ['polpaccio']);
def('neuro-sollevamenti-scarico-carrozzina', fr(seat(80, { arms: [[250, 270], null] }), () => chair(80)), fr(seat(80, { pelvis: [80, G - 40], arms: [[250, 270], null] }), (j) => chair(80) + up([j.pelvis[0], j.pelvis[1] + 22])));
HL['neuro-sollevamenti-scarico-carrozzina'] = ['spalla'];
def('neuro-recupero-graduale-attivita', fr(seat(80, { arms: [[282, 285], null] }), () => chair(80)), fr(stand(100), () => ''));
al('neuro-neuropatia-rinforzo-gambe', 'ginocchio-sit-to-stand-controllato', ['quadricipite']);
def('neuro-neuropatia-equilibrio-sicuro', fr(stand(90, { arms: [{ reach: [150, G - 72] }, null] }), () => wall(156)), fr(stand(90, { legs: [[280, 268], [262, 272]], arms: [{ reach: [150, G - 72] }, null] }), () => wall(156)));
HL['neuro-neuropatia-equilibrio-sicuro'] = ['polpaccio'];
def('neuro-facciale-massaggio-dolce', fr(front({ arms: [{ reach: [112, G - 104] }, { reach: [88, G - 104] }] }), (j) => circ([j.head[0] + 12, j.head[1] + 8], 5)), fr(front({ arms: [{ reach: [114, G - 100] }, { reach: [86, G - 100] }] }), (j) => circ([j.head[0] - 12, j.head[1] + 8], 5)));
HL['neuro-facciale-massaggio-dolce'] = ['collo'];
def('neuro-facciale-mimica-specchio', fr(front({ arms: [[282, 285], [258, 255]] }), (j) => `<rect class="fx-prop" x="${n1(j.head[0] + 16)}" y="${n1(j.head[1] - 18)}" width="22" height="34" rx="3"/>`), fr(front({ arms: [[282, 285], [258, 255]], headDir: 90 }), (j) => `<rect class="fx-prop" x="${n1(j.head[0] + 16)}" y="${n1(j.head[1] - 18)}" width="22" height="34" rx="3"/>` + arrow2([j.head[0] - 8, j.head[1] - 14], [j.head[0] + 8, j.head[1] - 14])));
HL['neuro-facciale-mimica-specchio'] = ['collo'];

// Vestibolare
def('vestib-brandt-daroff', fr(seat(60, { arms: [[300, 300], null] }), () => `<rect class="fx-prop fx-fillrect" x="20" y="${G - 28}" width="110" height="28"/>`), fr(sideLie({ pelvis: [110, G - 38], legs: [[10, 350], [10, 350]], arms: [[330, 330], null], headDir: 145 }), () => `<rect class="fx-prop fx-fillrect" x="20" y="${G - 28}" width="140" height="28"/>`));
HL['vestib-brandt-daroff'] = ['collo']; al('vestib-abituazione-movimenti-testa', 'vestib-brandt-daroff', ['collo']);
al('vestib-stabilizzazione-sguardo', 'cervicale-propriocezione-testa-bersaglio', ['collo']);
def('vestib-equilibrio-schiuma-occhi-chiusi', fr(stand(100, { arms: [[330, 330], [30, 30]] }), (j) => pad(100, G, 60) + eyes(j)), fr(stand(100, { arms: [[330, 330], [30, 30]] }), (j) => pad(100, G, 60) + eyes(j)));
def('vestib-cammino-con-rotazioni-testa', fr(stand(100, { legs: [[285, 262], [250, 268]], arms: [[300, 300], [240, 240]], headDir: 70 }), (j) => arrow([j.head[0] - 8, j.head[1] - 14], [j.head[0] + 10, j.head[1] - 14])), fr(stand(100, { legs: [[250, 268], [285, 262]], arms: [[240, 240], [300, 300]], headDir: 110 }), (j) => arrow([j.head[0] + 8, j.head[1] - 14], [j.head[0] - 10, j.head[1] - 14])));
for (const id of ['vestib-equilibrio-schiuma-occhi-chiusi', 'vestib-cammino-con-rotazioni-testa']) HL[id] = ['collo'];

// Linfatico e vascolare
def('linfa-autodrenaggio', fr(front({ arms: [{ reach: [112, G - 96] }, [240, 240]] }), (j) => arrow([j.sh[0] + 14, j.sh[1] + 20], [j.sh[0] + 4, j.sh[1] + 4])), fr(front({ arms: [{ reach: [106, G - 82] }, [240, 240]] }), (j) => arrow([j.sh[0] + 14, j.sh[1] + 30], [j.sh[0] + 4, j.sh[1] + 12])));
HL['linfa-autodrenaggio'] = ['collo'];
def('linfa-pompa-muscolare-arto-superiore', fr(stand(100, { arms: [[85, 85], null] }), (j) => circ([j.handN[0] + 6, j.handN[1] - 12], 5)), fr(stand(100, { arms: [[85, 85], null] }), (j) => arrow2([j.handN[0] + 4, j.handN[1] - 20], [j.handN[0] + 4, j.handN[1] - 6])));
HL['linfa-pompa-muscolare-arto-superiore'] = ['gomito'];
def('linfa-pompa-muscolare-arto-inferiore', fr(supL([20, 20], [20, 20], { arms: [[355, 355], null] }), (j) => pillow([j.kneeN[0] - 4, j.kneeN[1] + 12])), fr(supL([20, 20], [20, 20], { arms: [[355, 355], null] }), (j) => pillow([j.kneeN[0] - 4, j.kneeN[1] + 12]) + arrow2([j.footN[0] + 6, j.footN[1] - 14], [j.footN[0] + 6, j.footN[1] + 2])));
HL['linfa-pompa-muscolare-arto-inferiore'] = ['polpaccio']; al('vasc-pompa-caviglia', 'postchir-ginocchio-pompe-caviglia', ['polpaccio']);
al('linfa-esercizio-con-compressione', 'lombare-cammino-intervallato-lombare', []); al('linfa-mantenimento-attivo', 'lombare-cammino-intervallato-lombare', []);
al('vasc-camminata-fino-al-dolore', 'lombare-cammino-intervallato-lombare', ['polpaccio']); al('vasc-intervalli-cammino', 'lombare-cammino-intervallato-lombare', ['polpaccio']); al('vasc-cammino-dopo-bypass', 'lombare-cammino-intervallato-lombare', ['polpaccio']);
al('vasc-sollevamenti-polpacci-claudicatio', 'caviglia-calf-raise', ['polpaccio']);
def('linfa-rinforzo-progressivo-linfedema', fr(stand(100, { arms: [[270, 270], null] }), (j) => dumb(j.handN)), fr(stand(100, { arms: [[10, 10], null] }), (j) => dumb(j.handN)));
HL['linfa-rinforzo-progressivo-linfedema'] = ['spalla'];

// Pavimento pelvico
const up2 = (j) => arrow([j.pelvis[0] - 6, j.pelvis[1] - 4], [j.pelvis[0] - 6, j.pelvis[1] - 20]);
def('pelvi-contrazione-base', fr(supL([55, 305], [55, 305]), () => ''), fr(supL([55, 305], [55, 305]), up2));
HL['pelvi-contrazione-base'] = ['gluteo']; al('pelvi-contrazioni-resistenti', 'pelvi-contrazione-base', ['gluteo']);
def('pelvi-knack', fr(stand(100, { arms: [[282, 285], null] }), () => ''), fr(stand(100, { arms: [[282, 285], null] }), (j) => up2({ pelvis: [j.pelvis[0] + 6, j.pelvis[1] + 8] }) + arrow([j.head[0] + 9, j.head[1] + 1], [j.head[0] + 24, j.head[1] + 1])));
HL['pelvi-knack'] = ['gluteo']; al('pelvi-ponte-con-contrazione', 'core-bridge', ['gluteo']); al('pelvi-squat-con-contrazione', 'ginocchio-eccentrico-quad', ['gluteo']);
al('pelvi-ginocchia-al-petto-rilassamento', 'lombare-ginocchia-al-petto', ['gluteo']); al('pelvi-diastasi-attivazione-trasverso', 'lombare-abdominal-bracing', ['core']);
def('pelvi-diastasi-testa-sollevata-protetta', fr(supL([55, 305], [55, 305], { arms: [{ reach: [112, G - 18] }, { reach: [118, G - 16] }] }), () => ''), fr(supL([55, 305], [55, 305], { torso: 168, headDir: 160, arms: [{ reach: [112, G - 18] }, { reach: [118, G - 16] }] }), () => ''));
HL['pelvi-diastasi-testa-sollevata-protetta'] = ['core']; al('pelvi-plank-progressivo-postparto', 'core-plank', ['core']);

// Pediatria
def('pedia-tummy-time', fr(mck(false), () => ball([40, G - 8], 7)), fr(mck(false), () => ball([40, G - 8], 7)));
HL['pedia-tummy-time'] = ['core']; al('pedia-rotolamento-gioco', 'neuro-posizionamento-letto', ['core']);
def('pedia-rotazione-capo-gioco', fr(supL([0, 0], [0, 0], { arms: [[355, 355], null] }), (j) => ball([j.head[0] - 24, j.head[1] + 2], 7)), fr(supL([0, 0], [0, 0], { arms: [[355, 355], null], headDir: 160 }), (j) => ball([j.head[0] - 24, j.head[1] + 2], 7) + arrow([j.head[0] - 6, j.head[1] - 14], [j.head[0] - 22, j.head[1] - 14])));
al('pedia-posizione-trasporto-anca', 'generale-stretching-adduttori', []);
def('pedia-gattonamento', fr(quad(110), (j) => ball([168, G - 6], 7)), fr(quad(122, { arms: [[270, 270], [330, 300]] }), (j) => ball([168, G - 6], 7) + arrow([140, G - 50], [160, G - 50])));
al('pedia-piedi-nudi-giochi', 'piede-cammino-terreni-vari', []);
def('pedia-gioco-attivo-guidato', fr(stand(100, { arms: [[300, 300], [240, 240]] }), () => `<ellipse class="fx-prop" cx="136" cy="${G}" rx="14" ry="4"/><ellipse class="fx-prop" cx="170" cy="${G}" rx="14" ry="4"/>`), fr(stand(100, { pelvis: [134, G - 76], arms: [[60, 60], [120, 120]] }), () => `<ellipse class="fx-prop" cx="136" cy="${G}" rx="14" ry="4"/><ellipse class="fx-prop" cx="170" cy="${G}" rx="14" ry="4"/>`));

// Muscolo e tendine, altri
al('muscolo-isometrici-graduali', 'spalla-isometrico-flessione-muro', []);
def('muscolo-adduttori-squeeze', fr(supL([55, 305], [55, 305]), (j) => ball([j.kneeN[0], j.kneeN[1] - 4], 6)), fr(supL([55, 305], [55, 305]), (j) => ball([j.kneeN[0], j.kneeN[1] - 4], 5) + arrow2([j.kneeN[0] - 12, j.kneeN[1] - 4], [j.kneeN[0] - 6, j.kneeN[1] - 4])));
HL['muscolo-adduttori-squeeze'] = ['gluteo'];
def('muscolo-ponte-ischiocrurali-carico', fr(supine({ legs: [[0, 0], [0, 0]], arms: [[345, 345], null] }), () => box(150, 24, 8)), fr({ pelvis: [118, G - 26], torso: 198, legs: [ik([118, G - 26], [168, G - 8], true), ik([118, G - 26], [166, G - 8], true)], arms: [[345, 345], null] }, () => box(150, 30, 8)));
HL['muscolo-ponte-ischiocrurali-carico'] = ['gluteo']; al('muscolo-stacco-rumeno', 'anca-hip-hinge-eccentrico', ['gluteo']);
def('muscolo-copenhagen-adduttori', fr(sp([350, 350]), () => box(150, 30, 28)), fr(sideBridge(25, 160, [350, 350]), () => box(150, 30, 28)));
HL['muscolo-copenhagen-adduttori'] = ['gluteo']; al('muscolo-affondo-camminato-lunghezza', 'ginocchio-split-squat-statico', ['quadricipite', 'gluteo']);
for (const id of ['achille-isometrici-achille', 'achille-calf-raise-carico-lento', 'osteo-heel-drops']) al(id, 'caviglia-calf-raise', ['polpaccio']);
al('achille-rimbalzi-ritmici', 'tendinopatia-rotulea-pogo-jump', ['polpaccio']); al('piede-calf-raise-asciugamano', 'caviglia-calf-raise', ['polpaccio']);
al('gomito-isometrici-estensori', 'gomito-isometrici-flessori-polso', ['gomito']); al('mano-isometrici-pollice', 'gomito-isometrici-flessori-polso', ['gomito']); al('mano-nerve-glide-mediano', 'cervicale-slider-mediano-cervicale', ['gomito']);
def('gomito-tyler-twist', fr(stand(100, { arms: [[0, 0], [0, 0]] }), (j) => stickL([j.handN[0] - 8, j.handN[1]], [j.handN[0] + 8, j.handN[1]])), fr(stand(100, { arms: [[0, 0], [0, 0]] }), (j) => stickL([j.handN[0] - 8, j.handN[1] - 4], [j.handN[0] + 8, j.handN[1] + 4]) + circ([j.handN[0] + 14, j.handN[1] - 8], 5)));
HL['gomito-tyler-twist'] = ['gomito'];
def('osteo-squat-carico-ossa', fr(sqPose(100, 0, { arms: [[270, 270], null] }), (j) => dumb(j.handN)), fr(sqPose(96, 0.55, { arms: [[270, 270], null] }), (j) => dumb(j.handN)));
HL['osteo-squat-carico-ossa'] = ['quadricipite', 'gluteo']; al('fibro-cammino-leggero-progressivo', 'lombare-cammino-intervallato-lombare', []);
al('crps-terapia-specchio', 'polso-mobilita-flesso-estensione', ['gomito']); al('crps-desensibilizzazione', 'polso-mobilita-flesso-estensione', ['gomito']);
al('sarcopenia-resistenza-elastico', 'spalla-rematore-elastico-spalla', ['spalla']);
al('contusione-mobilita-precoce-indolore', 'ginocchio-heel-slide-flessione', []); al('contusione-carico-graduale-trauma', 'postchir-ginocchio-carico-progressivo', ['quadricipite']);


// Prevenzione: figure condivise con esercizi simili
al("prev-pausa-attiva-ora", "cervicale-pause-attive-lavoro", []);
al("prev-mobilita-mattutina", "core-cat-camel", []);
al("prev-world-greatest-stretch", "anca-flessori-stretch", []);
al("prev-hip-9090", "generale-stretching-adduttori", []);
// Applica a posteriori le evidenziazioni indicate in HL (gli HL sono dichiarati dopo def).
for (const id of Object.keys(D)) { if (HL[id]) D[id].forEach((f) => { if (f.pose) f.pose.hl = HL[id]; }); }

// ------------------------------------------------------------- rendering
// Aggiunte di dicembre 2026
def('muscolo-nordic-hamstring',
  fr({ pelvis: [90, G - 30], torso: 90, legs: [[270, 180], [270, 180]], arms: [[300, 20], null], hl: ['quadricipite'] }, () => box(52, 16, 9)),
  fr({ pelvis: [109.3, G - 23], torso: 50, legs: [[230, 180], [230, 180]], arms: [[300, 20], null], hl: ['quadricipite'] }, (j) => box(52, 16, 9) + arrow([j.sh[0] - 2, j.sh[1] - 18], [j.sh[0] + 14, j.sh[1] - 6])));
def('caviglia-calf-soleo-seduto',
  fr(seat(92, { legs: [[0, 270], [0, 270]], arms: [[300, 340], null], hl: ['polpaccio'] }), (j) => chair(92) + dumb([j.kneeN[0] - 4, j.kneeN[1] - 9])),
  fr(seat(92, { legs: [[6, 276], [6, 276]], arms: [[302, 345], null], hl: ['polpaccio'] }), (j) => chair(92) + dumb([j.kneeN[0] - 4, j.kneeN[1] - 9]) + up([j.footN[0] + 4, G - 2])));
def('caviglia-eccentrico-gradino',
  fr({ pelvis: [100, G - 75], torso: 90, legs: [[270, 270], [270, 270]], arms: [[282, 285], null], hl: ['polpaccio'] }, () => box(66, 36, 14)),
  fr({ pelvis: [100, G - 68], torso: 90, legs: [[270, 270], [250, 230]], arms: [[282, 285], null], hl: ['polpaccio'] }, (j) => box(66, 36, 14) + arrow([j.footN[0] - 12, G - 26], [j.footN[0] - 12, G - 12])));
def('equilibrio-y-balance',
  fr({ pelvis: [100, G - 54], torso: 84, legs: [[292, 252], [322, 318]], arms: [[330, 340], [210, 200]] }, () => target(158, G - 8)),
  fr({ pelvis: [100, G - 54], torso: 72, legs: [[292, 252], [228, 222]], arms: [[350, 0], [210, 200]] }, () => target(42, G - 8)));

// ---------------- esercizi a casa per chi è anziano o ha appena iniziato (con il carrellino)
const cushion = (x) => `<rect x="${x}" y="${G - 22}" width="26" height="22" rx="8" fill="#e8c98a" stroke="#a07a45" stroke-width="1.5"/>`;
const bed = (x, w) => `<rect class="fx-prop fx-fillrect" x="${x}" y="${G - 26}" width="${w}" height="12" rx="3"/><line class="fx-prop" x1="${x + 6}" y1="${G - 14}" x2="${x + 6}" y2="${G}"/><line class="fx-prop" x1="${x + w - 6}" y1="${G - 14}" x2="${x + w - 6}" y2="${G}"/>`;
const rollator = (x) => `<path class="fx-prop" stroke-width="3" d="M${x - 5},${G - 72} L${x + 4},${G - 70} L${x + 27},${G - 7} M${x + 4},${G - 70} L${x + 1},${G - 7} M${x + 2},${G - 34} L${x + 17},${G - 34}"/><rect class="fx-prop fx-fillrect" x="${x + 9}" y="${G - 57}" width="17" height="13" rx="2"/><circle class="fx-prop" cx="${x + 1}" cy="${G - 6}" r="6"/><circle class="fx-prop" cx="${x + 27}" cy="${G - 6}" r="6"/>`;
const wk = (legs) => stand(80, { torso: 85, legs, arms: [{ reach: [108, G - 70] }, { reach: [110, G - 70] }] });
const wallL = (x) => `<line class="fx-wall" x1="${x}" y1="14" x2="${x}" y2="${G}"/>` + [30, 50, 70, 90, 110, 130].map((y) => `<line class="fx-wall" x1="${x}" y1="${y}" x2="${x - 7}" y2="${y + 7}"/>`).join('');
const counter = (x) => `<rect class="fx-prop fx-fillrect" x="${x}" y="${G - 66}" width="46" height="66"/><line class="fx-prop" stroke-width="4" x1="${x - 4}" y1="${G - 66}" x2="${x + 50}" y2="${G - 66}"/>`;
const chairBack = (x) => `<path class="fx-prop" stroke-width="3" d="M${x},${G} L${x},${G - 72} L${x - 20},${G - 72} L${x - 20},${G} M${x},${G - 30} L${x - 20},${G - 30}"/>`;
const hiChair = (x) => `<path class="fx-prop" stroke-width="3" d="M${x - 16},${G - 76} L${x - 16},${G} M${x - 16},${G - 34} L${x + 16},${G - 34} L${x + 16},${G}"/><line class="fx-prop" stroke-width="3" x1="${x - 16}" y1="${G - 52}" x2="${x + 14}" y2="${G - 52}"/>`;

def('casa-respiro',
  fr(sb(false), () => cushion(146)),
  fr(sb(true), () => cushion(146) + arrow([118, G - 18], [118, G - 40])));
def('casa-profondi',
  fr(sb(false), () => ''),
  fr({ ...sb(true), hl: ['core'] }, () => arrow([118, G - 40], [118, G - 18])));
def('casa-glutei',
  fr({ ...supL([55, 305], [55, 305]), hl: [] }, () => ''),
  fr({ ...supL([55, 305], [55, 305]), hl: ['gluteo'] }, () => ''));
def('casa-coscia',
  fr({ ...supL([0, 0], [55, 305], { pelvis: [122, G - 6] }), hl: [] }, (j) => towel([j.kneeN[0] + 2, G - 4])),
  fr({ ...supL([0, 0], [55, 305], { pelvis: [122, G - 6] }), hl: ['quadricipite'] }, (j) => towel([j.kneeN[0] + 2, G - 4]) + dn([j.kneeN[0], j.kneeN[1] - 4])));
def('casa-tallone',
  fr(supL([0, 0], [55, 305], { pelvis: [122, G - 6] }), () => arrow([182, G - 24], [156, G - 24])),
  fr(supL([55, 305], [55, 305], { pelvis: [122, G - 6] }), () => arrow([156, G - 36], [182, G - 36])));
def('casa-caviglie',
  fr(supL([0, 0], [0, 0], { pelvis: [122, G - 6] }), (j) => arrow2([j.footN[0] + 9, j.footN[1] - 20], [j.footN[0] + 9, j.footN[1] + 2])));
def('casa-letto',
  fr(sideLieHip(...closed, { pelvis: [112, G - 36], arms: [[330, 350], [320, 340]] }), (j) => bed(30, 140) + pillow([j.head[0] - 3, j.head[1] + 7])),
  fr(seat(112, { pelvis: [112, G - 33], legs: [ik([112, G - 33], [146, G - 4]), ik([112, G - 33], [140, G - 4])], arms: [[255, 265], null] }), () => bed(30, 100)));
def('casa-cammino',
  fr(wk([[285, 265], [252, 268]]), () => rollator(106)),
  fr(wk([[255, 252], [292, 272]]), () => rollator(106)));
def('casa-sedia',
  fr(seat(78, { pelvis: [78, G - 37], torso: 80, legs: [ik([78, G - 37], [106, G - 3]), ik([78, G - 37], [100, G - 3])], arms: [{ reach: [88, G - 53] }, null] }), () => hiChair(78)),
  fr(stand(104, { arms: [[282, 285], null] }), () => hiChair(62) + arrow([134, G - 66], [134, G - 100])));
def('casa-muro',
  fr(stand(72, { arms: [[268, 272], null] }), () => wallL(60)),
  fr({ ...stand(72, { arms: [[262, 268], null] }), hl: ['spalla'] }, (j) => wallL(60) + arrow([j.sh[0] + 30, j.sh[1] + 8], [j.sh[0] + 11, j.sh[1] + 8]) + arrow([j.head[0] + 30, j.head[1]], [j.head[0] + 11, j.head[1]])));
def('casa-talloni',
  fr(tipP(0, { arms: [{ reach: [128, G - 68] }, { reach: [130, G - 68] }] }), () => counter(128)),
  fr({ ...tipP(6, { arms: [{ reach: [128, G - 68] }, { reach: [130, G - 68] }] }), hl: ['polpaccio'] }, () => counter(128) + arrow([72, G - 6], [72, G - 34])));
def('casa-fuori',
  fr(front({ legs: [[262, 270], [278, 270]], arms: [[285, 278], { reach: [70, G - 72] }] }), () => chairBack(70)),
  fr({ ...front({ legs: [[308, 308], [272, 270]], arms: [[285, 278], { reach: [70, G - 72] }] }), hl: ['gluteo'] }, () => chairBack(70) + arrow([138, G - 6], [160, G - 24])));
def('casa-marcia',
  fr(wk([[270, 270], [270, 270]]), () => rollator(106)),
  fr({ ...wk([[325, 262], [270, 270]]), hl: ['quadricipite'] }, () => rollator(106) + arrow([62, G - 14], [62, G - 46])));
D['casa-passeggiata'] = D['casa-cammino'];

// equilibrio con un piede avanti: la figura con appoggio e le impronte viste dall'alto
const footprint = (x, y) => `<rect class="fx-badge" x="${x - 10}" y="${y - 22}" width="20" height="34" rx="10"/><ellipse class="fx-badge" cx="${x}" cy="${y + 19}" rx="8" ry="7"/>`;
def('casa-semitandem',
  fr(stand(84, { legs: [[280, 267], [262, 272]], arms: [{ reach: [126, G - 68] }, { reach: [128, G - 68] }] }), () => counter(126)),
  { feet: true });
['casa-respiro', 'casa-profondi', 'casa-glutei', 'casa-coscia', 'casa-tallone', 'casa-caviglie'].forEach((id) => { D[id].tight = true; });

// nomi delle schede scritte a mano, che non stanno nella libreria
const EXTRA_NAMES = {
  'Attivazione dei muscoli profondi': 'casa-profondi',
  'Contrazione dei glutei': 'casa-glutei',
  'Contrazione della coscia': 'casa-coscia',
  'Scivolamento del tallone': 'casa-tallone',
  'Caviglie su e giù': 'casa-caviglie',
  'Alzarsi dal letto a tronco unito': 'casa-letto',
  'Camminata breve in casa': 'casa-cammino',
  'Alzata da una sedia alta': 'casa-sedia',
  'Spinta delle scapole contro il muro': 'casa-muro',
  'Sollevamento dei talloni con appoggio': 'casa-talloni',
  'Gamba in fuori con appoggio': 'casa-fuori',
  'Marcia sul posto con il carrellino': 'casa-marcia',
  'Equilibrio semi-tandem con appoggio': 'casa-semitandem',
  'Camminata di 10 minuti': 'casa-passeggiata',
};

function frameParts(f, id) {
  if (f.feet) return { drawing: `${footprint(84, 96)}${footprint(112, 68)}<path class="fx-sep" d="M98,20 L98,140"/>`, extra: '', body: '', points: null };
  if (f.plan) return { drawing: drawPlan(f), extra: '', body: '', points: null };
  const posterior = /hamstring|ischiocrural/.test(id);
  const { s, j } = body(posterior ? { ...f.pose, hl: ['ischiocrurali', ...(f.pose.hl || []).filter((h) => h !== 'quadricipite')] } : f.pose);
  const points = [j.head, j.sh, j.pelvis, j.handN, j.handF, j.elbowN, j.elbowF, j.kneeN, j.kneeF, j.footN, j.footF].filter(Boolean);
  return { drawing: '', extra: f.extra ? f.extra(j) : '', body: s, points };
}

// Senza attrezzi intorno (e quindi senza rischio di tagliarli) la figura si ingrandisce
// quanto lo spazio permette: stessa scala e stesso centro per le due posizioni.
function zoomFor(parts) {
  if (parts.some((p) => !p.points || p.extra)) return null;
  const all = parts.flatMap((p) => p.points);
  const xs = all.map((p) => p[0]);
  const min = Math.min(...xs);
  const max = Math.max(...xs);
  const top = Math.min(...all.map((p) => p[1])) - 10;
  const k = Math.min(1.45, 168 / (max - min + 18), (G - 18) / Math.max(1, G - top));
  return k > 1.08 ? { k, cx: (min + max) / 2 } : null;
}

function frameSvg(p, offset, zoom) {
  let shadow = '';
  if (p.points) {
    const xs = p.points.map((q) => q[0]);
    const min = Math.min(...xs);
    const max = Math.max(...xs);
    shadow = `<ellipse class="fx-shadow" cx="${n1((min + max) / 2)}" cy="${G + 2}" rx="${n1((max - min) / 2 + 9)}" ry="4"/>`;
  }
  let inner = shadow + p.drawing + p.extra + p.body;
  if (zoom) inner = `<g transform="translate(100,${G + 2}) scale(${n1(zoom.k * 10) / 10}) translate(${n1(-zoom.cx)},${-(G + 2)})">${inner}</g>`;
  return `<g transform="translate(${offset},0)"><rect class="fx-ground" x="4" y="${G + 2}" width="192" height="9" rx="3"/><line class="fx-floor" x1="4" y1="${G + 2}" x2="196" y2="${G + 2}"/>${inner}</g>`;
}

export function figureSvg(id, label) {
  const frames = D[id];
  if (!frames) return '';
  const two = frames.length > 1;
  const drawn = frames.map((f) => frameParts(f, id));
  // nei disegni da sdraiati frecce e cuscini stanno addosso al corpo: si può ingrandire lo stesso
  const zoom = zoomFor(frames.tight ? drawn.map((p) => ({ ...p, extra: '' })) : drawn);
  const parts = drawn.map((p, i) => frameSvg(p, two ? i * 200 : 100, zoom)).join('');
  const sep = two ? '<line class="fx-sep" x1="200" y1="14" x2="200" y2="150"/><circle class="fx-badge" cx="14" cy="14" r="8"/><text class="fx-num" x="14" y="17.8" text-anchor="middle">1</text><circle class="fx-badge" cx="214" cy="14" r="8"/><text class="fx-num" x="214" y="17.8" text-anchor="middle">2</text>' : '';
  return `<svg class="ex-fig" viewBox="0 0 400 160" role="img" aria-label="${(label || 'Esercizio').replace(/"/g, '&quot;')}: ${two ? 'posizione di partenza e posizione finale' : 'posizione'}" xmlns="http://www.w3.org/2000/svg">${parts}${sep}</svg>`;
}

let byName = null;
export function figureHtmlForName(name) {
  if (!byName) byName = new Map(exerciseLibrary.map((e) => [e.name, e.id]));
  const id = byName.get(name) || EXTRA_NAMES[name];
  if (!id || !D[id]) return '';
  return `<figure class="ex-figure">${figureSvg(id, name)}</figure>`;
}

export function hasFigure(id) { return !!D[id]; }
export const figureIds = () => Object.keys(D);
