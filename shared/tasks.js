// Exercises: used before entering YouTube and as a lock on the settings.
(() => {
  const int = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
  const any = (list) => list[Math.floor(Math.random() * list.length)];
  const SUP = "⁰¹²³⁴⁵⁶⁷⁸⁹", SUB = "₀₁₂₃₄₅₆₇₈₉";
  const sup = (n) => String(n).replace(/\d/g, (d) => SUP[d]);
  const sub = (n) => String(n).replace(/\d/g, (d) => SUB[d]);
  const term = (c, x) => (c === 1 ? x : c + x);

  // Every answer is a whole number. "ask" is always written left to right.
  const EASY = [
    () => { const a = int(12, 60), b = int(11, 39); return { ask: `${a} + ${b}`, answer: a + b }; },
    () => { const b = int(11, 40), a = b + int(7, 50); return { ask: `${a} − ${b}`, answer: a - b }; },
    () => { const a = int(3, 9), b = int(4, 9); return { ask: `${a} × ${b}`, answer: a * b }; },
  ];
  const MEDIUM = [
    () => { const a = int(13, 29), b = int(6, 9); return { ask: `${a} × ${b}`, answer: a * b }; },
    () => { const a = int(4, 12), b = int(5, 14), c = int(3, 8); return { ask: `(${a} + ${b}) × ${c}`, answer: (a + b) * c }; },
    () => { const a = int(11, 19); return { ask: `${a}²`, answer: a * a }; },
    () => { const p = any([5, 15, 25, 35, 40, 60]), n = int(2, 12) * 20; return { ask: `${p}% × ${n}`, answer: (p * n) / 100 }; },
    () => { const b = int(6, 13), a = int(40, 180); return { ask: `${a} mod ${b}`, answer: a % b }; },
  ];
  const HARD = [
    () => { const a = int(2, 6), n = int(2, 4), b = int(2, 9), x = int(1, 3); return { ask: `f(x) = ${a}x${sup(n)} + ${b}x,  f′(${x})`, answer: a * n * x ** (n - 1) + b }; },
    () => { const a = int(1, 4), b = int(1, 6), t = int(2, 4); return { ask: `∫${sub(0)}${sup(t)} (${term(3 * a, "x²")} + ${term(2 * b, "x")}) dx`, answer: a * t ** 3 + b * t ** 2 }; },
    () => { const [a, b, c, d] = [int(2, 9), int(1, 9), int(1, 9), int(2, 9)]; return { ask: `det ( ${a}  ${b} ; ${c}  ${d} )`, answer: a * d - b * c }; },
    () => { const a = int(3, 9), n = int(3, 5), m = any([7, 10, 11, 13]); let r = 1; for (let i = 0; i < n; i++) r = (r * a) % m; return { ask: `${a}${sup(n)} mod ${m}`, answer: r }; },
    () => { const g = int(3, 12), a = g * int(2, 9), b = g * int(2, 9); const f = (x, y) => (y ? f(y, x % y) : x); return { ask: `gcd(${a}, ${b})`, answer: f(a, b) }; },
    () => { const n = int(5, 9), k = int(2, 3); const c = k === 2 ? (n * (n - 1)) / 2 : (n * (n - 1) * (n - 2)) / 6; return { ask: `C(${n}, ${k})`, answer: c }; },
  ];
  const LEVELS = { easy: EASY, medium: MEDIUM, hard: HARD };

  function math(level, count) {
    const pool = LEVELS[level] || EASY;
    const out = [];
    let last = null;
    while (out.length < count) {
      const make = any(pool);
      if (make === last && pool.length > 1) continue;
      last = make;
      out.push(make());
    }
    return out;
  }

  // Typing is compared without caring about spacing, quotes or dash style.
  const plain = (s) => String(s).normalize("NFKC").replace(/[\u0591-\u05C7\u200e\u200f]/g, "").replace(/[“”״]/g, '"').replace(/[‘’׳]/g, "'").replace(/[–—־]/g, "-").replace(/\s+/g, " ").trim().toLowerCase();

  globalThis.WaitTasks = { math, plain, any, int };
})();
