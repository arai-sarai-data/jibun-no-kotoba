/* viz.js：ランキングの上に、主役のグラフ（横棒・折れ線）または世界地図を描く。外部ライブラリなし（SVG）。
   ランキング定義の chart / map で指定できる。指定がなければ、表の内容から自動で選ぶ。 */
(function () {
  "use strict";
  var NS = "http://www.w3.org/2000/svg";
  var WORLD = null;
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function color() { return getComputedStyle(document.documentElement).getPropertyValue("--c").trim() || "#d6336c"; }
  function plain(s) { return String(s).replace(/<[^>]+>/g, ""); }
  function short(s, n) { s = String(s == null ? "" : s); return s.length > n ? s.slice(0, n - 1) + "…" : s; }

  function pick(r) {
    if (r.chart === false) return null;
    if (r.map) return { type: "map" };
    if (r.chart) return r.chart;
    var lab = r.share_label, val = r.share_value;
    var bar = (r.columns || []).filter(function (c) { return c.bar; })[0];
    var y = (bar && bar.key) || val;
    if (!lab || !y) return null;
    var rows = r.rows || [];
    var nums = rows.filter(function (x) { return typeof x[y] === "number"; });
    if (nums.length < 3) return null;
    var yearly = rows.length >= 3 && rows.every(function (x) { return /^(19|20)\d\d/.test(String(x[lab])); });
    return yearly ? { type: "line", x: lab, y: y } : { type: "bar", x: lab, y: y, n: 10 };
  }

  function bars(r, el, c, fmt, T) {
    var col = (r.columns || []).filter(function (k) { return k.key === c.y; })[0] || {};
    var rows = r.rows.filter(function (x) { return typeof x[c.y] === "number"; }).slice(0, c.n || 10);
    var vs = rows.map(function (x) { return Math.abs(x[c.y]); });
    var mx = Math.max.apply(null, vs) || 1;
    if (Math.min.apply(null, vs) === mx && !c.force) { el.remove(); return; }   // 全部同じ値なら棒グラフは無意味
    var W = Math.max(320, Math.min(820, el.clientWidth - 12 || 640)), LW = Math.round(W * (W < 500 ? 0.38 : 0.3)), row = 26, H = rows.length * row + 8;
    var nchar = Math.max(8, Math.floor(LW / 13));
    var h = '<svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + esc(T(r, "title")) + '">';
    rows.forEach(function (x, i) {
      var w = Math.max(2, (W - LW - 90) * Math.abs(x[c.y]) / mx), yy = i * row + 4;
      h += '<text x="' + (LW - 8) + '" y="' + (yy + 16) + '" text-anchor="end" class="vl">' + esc(short(x[c.x], nchar)) + "</text>" +
        '<rect x="' + LW + '" y="' + (yy + 3) + '" width="' + w.toFixed(1) + '" height="' + (row - 9) + '" rx="3" fill="' + color() + '" opacity="' + (i < 3 ? 0.95 : 0.55) + '"><title>' +
        esc(x[c.x]) + " " + esc(plain(fmt(x[c.y], col.fmt))) + "</title></rect>" +
        '<text x="' + (LW + w + 6).toFixed(1) + '" y="' + (yy + 16) + '" class="vv">' + esc(plain(fmt(x[c.y], col.fmt))) + "</text>";
    });
    el.innerHTML = h + "</svg>";
  }

  function line(r, el, c, fmt, T) {
    var col = (r.columns || []).filter(function (k) { return k.key === c.y; })[0] || {};
    var rows = r.rows.filter(function (x) { return typeof x[c.y] === "number"; });
    var ys = rows.map(function (x) { return x[c.y]; });
    var lo = Math.min(0, Math.min.apply(null, ys)), hi = Math.max.apply(null, ys) || 1;
    var W = Math.max(320, Math.min(820, el.clientWidth - 12 || 640)), H = W < 500 ? 200 : 240, L = 56, R = 16, Tp = 14, B = 30;
    var X = function (i) { return L + (W - L - R) * (rows.length < 2 ? 0.5 : i / (rows.length - 1)); };
    var Y = function (v) { return Tp + (H - Tp - B) * (1 - (v - lo) / (hi - lo || 1)); };
    var h = '<svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + esc(T(r, "title")) + '">';
    [0, 0.5, 1].forEach(function (f) {
      var v = lo + (hi - lo) * f;
      h += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + Y(v) + '" y2="' + Y(v) + '" class="grid"/>' +
        '<text x="' + (L - 6) + '" y="' + (Y(v) + 4) + '" text-anchor="end" class="vv">' + esc(plain(fmt(v, col.fmt))) + "</text>";
    });
    var pts = rows.map(function (x, i) { return X(i).toFixed(1) + "," + Y(x[c.y]).toFixed(1); }).join(" ");
    h += '<polyline points="' + pts + '" fill="none" stroke="' + color() + '" stroke-width="3" stroke-linejoin="round"/>';
    var step = Math.ceil(rows.length / 8);
    rows.forEach(function (x, i) {
      h += '<circle cx="' + X(i) + '" cy="' + Y(x[c.y]) + '" r="3.5" fill="' + color() + '"><title>' + esc(x[c.x]) + " " + esc(plain(fmt(x[c.y], col.fmt))) + "</title></circle>";
      if (i % step === 0 || i === rows.length - 1) h += '<text x="' + X(i) + '" y="' + (H - 8) + '" text-anchor="middle" class="vl">' + esc(String(x[c.x]).replace(/年度?$/, "")) + "</text>";
    });
    el.innerHTML = h + "</svg>";
  }

  function mapdraw(r, el, fmt, T, LANG) {
    var m = r.map, key = m.iso, val = m.value;
    var col = (r.columns || []).filter(function (k) { return k.key === val; })[0] || {};
    var byIso = {};
    r.rows.forEach(function (x) { if (x[key] && typeof x[val] === "number") byIso[String(x[key]).toUpperCase()] = x; });
    var vals = Object.keys(byIso).map(function (k) { return byIso[k][val]; });
    var amax = Math.max.apply(null, vals.map(Math.abs)) || 1;
    var c = color();
    function fill(v) {
      if (v == null) return "#e9eaee";
      var t = Math.min(1, Math.abs(v) / amax);
      t = Math.sqrt(t);
      if (m.diverging) return v >= 0 ? "rgba(25,113,194," + (0.12 + 0.85 * t).toFixed(2) + ")" : "rgba(224,49,49," + (0.12 + 0.85 * t).toFixed(2) + ")";
      return "color-mix(in srgb, " + c + " " + Math.round(12 + 85 * t) + "%, white)";
    }
    var W = 640, H = 300, k = W / 360;
    var P = function (lon, lat) { return ((lon + 180) * k).toFixed(1) + "," + ((84 - lat) * (H / 142)).toFixed(1); };
    var h = '<svg viewBox="0 0 ' + W + " " + H + '" class="worldmap" role="img" aria-label="' + esc(T(r, "title")) + '">';
    WORLD.forEach(function (f) {
      var x = byIso[f.a2] || byIso[f.a3];
      var v = x ? x[val] : null;
      var d = f.p.map(function (poly) { return poly.map(function (ring) { return "M" + ring.map(function (p) { return P(p[0], p[1]); }).join("L") + "Z"; }).join(""); }).join("");
      h += '<path d="' + d + '" fill="' + fill(v) + '" stroke="#fff" stroke-width="0.4"><title>' + esc(x ? (x[r.share_label] || f.n) : f.n) +
        (v != null ? "：" + esc(plain(fmt(v, col.fmt))) : "") + "</title></path>";
    });
    h += "</svg>";
    var legend = m.diverging ? (LANG !== "ja" ? '<span class="lg"><i style="background:#e03131"></i>' + esc(m.neg_en || "negative") + '</span><span class="lg"><i style="background:#1971c2"></i>' + esc(m.pos_en || "positive") + "</span>"
      : '<span class="lg"><i style="background:#e03131"></i>' + esc(m.neg || "マイナス") + '</span><span class="lg"><i style="background:#1971c2"></i>' + esc(m.pos || "プラス") + "</span>") : "";
    el.innerHTML = h + '<div class="legend">' + legend + '<span class="note">' + (LANG !== "ja" ? (window.ASWK_U ? window.ASWK_U("Hover a country for its value. Grey = no data.") : "Hover a country for its value. Grey = no data.") : "国にカーソルを合わせると値が出ます。灰色はデータなし。") + "</span></div>";
  }

  window.ASWK_VIZ = function (r, el, LANG, fmt, T) {
    var c = pick(r);
    if (!c) { el.remove(); return; }
    if (c.type === "map") {
      if (WORLD) return mapdraw(r, el, fmt, T, LANG);
      fetch("world.json").then(function (x) { return x.json(); }).then(function (w) { WORLD = w; if (document.body.contains(el)) mapdraw(r, el, fmt, T, LANG); });
      return;
    }
    (c.type === "line" ? line : bars)(r, el, c, fmt, T);
  };
})();
