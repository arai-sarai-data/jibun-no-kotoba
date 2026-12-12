/* 共通フロントエンド。site.json と data/*.json を読んで描画するだけ。
   データの数字はすべて data/ 配下（自動取得スクリプトの出力）から来る。 */
(function () {
  "use strict";
  var S = {}, META = {}, RANKS = [], LANG = "ja";
  var $ = function (id) { return document.getElementById(id); };
  var LANGS = [["ja", "日本語"], ["en", "English"], ["zh", "中文"], ["ko", "한국어"], ["es", "Español"]];
  var UI = {"zh": {"Rankings": "排行榜", "Map": "地图", "Search": "搜索", "Sources": "来源", "Sources, methods, disclaimer, corrections": "来源、计算方法、免责声明与更正", "Sources: ": "来源：", "Data updated: ": "数据更新：", "/ Period: ": "/ 期间：", "Pattern: ": "趋势：", "Showing ": "显示 ", "Show more": "显示更多", "Share on X": "分享到X", "How this is calculated": "计算方法与注意事项", "No results": "没有结果", "Original record": "查看原始记录", "No.1 in “": "“", "”: ": "”第1名：", " (": "（", ")": "）", " · rotate or widen to see all columns": "（横屏可查看全部列）", "Data is being prepared. It is fetched automatically from the official sources.": "数据准备中，将自动从官方来源获取。", "Hover a country for its value. Grey = no data.": "将鼠标移到国家上可查看数值。灰色表示无数据。", "Choose a country: ": "选择国家：", " / Period: ": " / 期间："}, "ko": {"Rankings": "순위", "Map": "지도", "Search": "검색", "Sources": "출처", "Sources, methods, disclaimer, corrections": "출처・계산 방법・면책・정정 요청", "Sources: ": "출처: ", "Data updated: ": "데이터 갱신: ", "/ Period: ": "/ 기간: ", "Pattern: ": "경향: ", "Showing ": "표시 ", "Show more": "더 보기", "Share on X": "X에 공유", "How this is calculated": "계산 방법과 주의", "No results": "결과 없음", "Original record": "원본 보기", "No.1 in “": "“", "”: ": "” 1위: ", " · rotate or widen to see all columns": "(가로로 보면 모든 열을 볼 수 있습니다)", "Data is being prepared. It is fetched automatically from the official sources.": "데이터 준비 중입니다. 공식 출처에서 자동으로 가져옵니다.", "Hover a country for its value. Grey = no data.": "국가에 마우스를 올리면 값이 표시됩니다. 회색은 데이터 없음.", "Choose a country: ": "국가 선택: ", " / Period: ": " / 기간: "}, "es": {"Rankings": "Rankings", "Map": "Mapa", "Search": "Buscar", "Sources": "Fuentes", "Sources, methods, disclaimer, corrections": "Fuentes, métodos, aviso y correcciones", "Sources: ": "Fuentes: ", "Data updated: ": "Datos actualizados: ", "/ Period: ": "/ Período: ", "Pattern: ": "Tendencia: ", "Showing ": "Mostrando ", "Show more": "Ver más", "Share on X": "Compartir en X", "How this is calculated": "Cómo se calcula", "No results": "Sin resultados", "Original record": "Registro original", "No.1 in “": "N.º 1 en “", " · rotate or widen to see all columns": " · gira la pantalla para ver todas las columnas", "Data is being prepared. It is fetched automatically from the official sources.": "Datos en preparación. Se obtienen automáticamente de fuentes oficiales.", "Hover a country for its value. Grey = no data.": "Pasa el cursor por un país para ver su valor. Gris = sin datos.", "Choose a country: ": "Elige un país: ", " / Period: ": " / Período: "}};
  window.ASWK_U = function (s) { return U(s); };
  // 日本語以外で、訳がない日本語の文は出さない（英語版があれば英語）
  function TL(obj, key) {
    if (LANG === "ja") return obj[key];
    return obj[key + "_" + LANG] || obj[key + "_en"] || null;
  }
  var UNITS = { "件": "", "人": "", "社": "", "品目": "", "成分": "", "地点": "", "団体": "", "本": "", "回": "", "個": "", "種類": "",
    "会議": "", "か所": "", "兆円": " tn JPY", "億円": " ×100M JPY", "年": " yrs", "倍": "x" };
  function UNIT(s) {
    if (LANG === "ja") return s.unit;
    if (s["unit_" + LANG] != null) return s["unit_" + LANG];
    if (s.unit_en != null) return s.unit_en;
    return UNITS[s.unit] != null ? UNITS[s.unit] : s.unit;
  }
  function U(s) { var d = UI[LANG] || {}; return d[s] != null ? d[s] : s; }


  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function T(obj, key) { // 多言語フィールド: key_en があれば英語時に使う
    if (LANG !== "ja") {
      if (obj[key + "_" + LANG] != null) return obj[key + "_" + LANG];
      if (obj[key + "_en"] != null) return obj[key + "_en"];
    }
    return obj[key];
  }
  function fmt(v, f) {
    if (v == null || v === "" || (typeof v === "number" && isNaN(v))) return "—";
    if (typeof v !== "number") return esc(v);
    var loc = LANG !== "ja" ? U("en-US") : "ja-JP";
    if (f === "pct") return (v * 100).toLocaleString(loc, { maximumFractionDigits: 1 }) + "%";
    if (f === "pct100") return v.toLocaleString(loc, { maximumFractionDigits: 1 }) + "%";
    if (f === "1") return v.toLocaleString(loc, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    if (f === "2") return v.toLocaleString(loc, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return Math.round(v).toLocaleString(loc);
  }
  function getJSON(p) {
    return fetch(p, { cache: "no-cache" }).then(function (r) {
      if (!r.ok) throw new Error(p + " " + r.status);
      return r.json();
    });
  }
  function ui(key, ja) { // 画面の固定文言
    var d = (S.ui && S.ui[LANG]) || {};
    return d[key] || ja;
  }

  function applyStatic() {
    document.documentElement.lang = LANG;
    document.documentElement.style.setProperty("--c", S.color || "#d6336c");
    document.title = T(S, "title");
    var md = document.querySelector('meta[name="description"]');
    if (md) md.setAttribute("content", T(S, "tagline"));
    $("brand").textContent = T(S, "short") || T(S, "title");
    $("title").textContent = T(S, "title");
    $("tagline").textContent = T(S, "tagline");
    var staticT = {
      nav_rank: ["ランキング", "Rankings"], nav_map: ["地図", "Map"], nav_search: ["検索", "Search"],
      nav_about: ["出典・注意", "Sources"], h_search: ["さがす", "Search"], h_map: ["地図", "Map"],
      h_rank: ["ランキング", "Rankings"], f_about: ["出典・計算方法・免責・訂正のお願い", "Sources, methods, disclaimer, corrections"]
    };
    document.querySelectorAll("[data-t]").forEach(function (el) {
      var k = el.getAttribute("data-t");
      if (staticT[k]) el.textContent = (LANG !== "ja" ? U(staticT[k][1]) : staticT[k][0]);
    });
    $("footsrc").textContent = (LANG !== "ja" ? U("Sources: ") : "出典：") +
      (META.sources || S.sources || []).map(function (s) { return s.name; }).filter(function (v, i, a) { return a.indexOf(v) === i; }).join(" / ");
    var sel = $("langsel");
    if (sel && !sel.options.length) {
      LANGS.forEach(function (l) { var o = document.createElement("option"); o.value = l[0]; o.textContent = l[1]; sel.appendChild(o); });
      sel.value = LANG; sel.hidden = false;
      sel.onchange = function () { var q = new URLSearchParams(location.search); q.set("lang", sel.value); location.search = q.toString(); };
    }
  }

  function renderStats() {
    var hl = $("headline");
    if (hl) {
      var t = T(META, "headline");
      if (!t && RANKS[0] && RANKS[0].rows && RANKS[0].rows[0]) {
        var r0 = RANKS[0], lab = r0.share_label, val = r0.share_value;
        var col = (r0.columns || []).filter(function (c) { return c.key === val; })[0];
        if (lab && r0.rows[0][lab] != null) t = (LANG !== "ja" ? U("No.1 in \u201c") : "「") + T(r0, "title") + (LANG !== "ja" ? U("\u201d: ") : "」の1位は ") +
          r0.rows[0][lab] + (col ? (LANG !== "ja" ? U(" (") : "（") + fmt(r0.rows[0][val], col.fmt).replace(/<[^>]+>/g, "") + (LANG !== "ja" ? U(")") : "）") : "");
      }
      hl.hidden = !t; hl.textContent = t || "";
    }
    var box = $("stats"); box.innerHTML = "";
    (META.stats || []).forEach(function (s) {
      var d = document.createElement("div"); d.className = "stat";
      d.innerHTML = "<b>" + fmt(s.value, s.fmt) + (s.unit ? "<small>" + esc(UNIT(s)) + "</small>" : "") +
        "</b><span>" + esc(T(s, "label")) + "</span>";
      box.appendChild(d);
    });
    if (META.updated) {
      $("updated").textContent = (LANG !== "ja" ? U("Data updated: ") : "データ更新：") + META.updated +
        (META.data_period ? (LANG !== "ja" ? U(" / Period: ") : "　対象期間：") + META.data_period : "");
    }
  }

  // ---------- ランキング ----------
  var current = 0;
  function renderTabs() {
    var tabs = $("tabs"); tabs.innerHTML = "";
    RANKS.forEach(function (r, i) {
      var b = document.createElement("button");
      b.textContent = T(r, "tab") || T(r, "title");
      if (i === current) b.className = "on";
      b.onclick = function () { current = i; renderTabs(); renderRank(); history.replaceState(null, "", "#r=" + r.id); };
      tabs.appendChild(b);
    });
  }
  function renderRank() {
    var r = RANKS[current]; if (!r) return;
    var limit = 30, sortKey = null, sortDir = -1;
    var box = $("ranking");
    function draw() {
      var rows = r.rows.slice();
      if (sortKey) rows.sort(function (a, b) {
        var x = a[sortKey], y = b[sortKey];
        if (typeof x === "number" && typeof y === "number") return (x - y) * sortDir;
        return String(x).localeCompare(String(y), "ja") * sortDir;
      });
      var barCol = (r.columns.filter(function (c) { return c.bar; })[0] || {}).key;
      var maxv = 0;
      if (barCol) rows.forEach(function (x) { if (typeof x[barCol] === "number") maxv = Math.max(maxv, x[barCol]); });
      var h = '<div class="rk">';
      if (r.per_country) {
        var pc = r.per_country, cur = r._pc || pc["default"];
        h += '<div class="pc"><label>' + (LANG === "ja" ? "国を選ぶ：" : U("Choose a country: ")) + '<select id="pcsel">' +
          pc.list.map(function (o) { return '<option value="' + esc(o.v) + '"' + (o.v === cur ? " selected" : "") + ">" + esc(LANG === "ja" ? o.n : (o.n_en || o.n)) + "</option>"; }).join("") +
          "</select></label></div>";
      }
      h += "<h3>" + esc(T(r, "title")) + "</h3>";
      if (TL(r, "desc")) h += '<p class="desc">' + esc(TL(r, "desc")) + "</p>";
      if (TL(r, "trend")) h += '<div class="trend"><b>' + (LANG !== "ja" ? U("Pattern: ") : "傾向：") + "</b>" + esc(TL(r, "trend")) + "</div>";
      if (!sortKey) h += '<div class="viz" id="viz"></div>';
      var showCol = function (c, ci) { return !(window.innerWidth < 640 && ci > 0 && !c.bar && c.m !== true && c.type !== "link"); };
      h += '<div class="tw"><table><thead><tr><th class="no">#</th>';
      r.columns.forEach(function (c, ci) {
        if (!showCol(c, ci)) return;
        h += '<th data-k="' + esc(c.key) + '" class="' + (c.type === "num" ? "n" : "") + '">' + esc(T(c, "label")) + "</th>";
      });
      h += "</tr></thead><tbody>";
      rows.slice(0, limit).forEach(function (row, i) {
        h += '<tr class="' + (i < 3 && !sortKey ? "top3" : "") + '"><td class="no">' + (i + 1) + "</td>";
        r.columns.forEach(function (c, ci) {
          if (!showCol(c, ci)) return;
          var v = (LANG !== "ja" && c.key_en && row[c.key_en] != null) ? row[c.key_en] : row[c.key];
          if (c.type === "num") {
            var bar = (c.key === barCol && maxv > 0 && typeof v === "number") ?
              '<span class="bar" style="width:' + Math.max(2, Math.round(60 * v / maxv)) + 'px"></span>' : "";
            h += '<td class="n">' + fmt(v, c.fmt) + bar + "</td>";
          } else if (c.type === "link") {
            var u = row[c.key + "_url"];
            h += "<td>" + (u ? '<a href="' + esc(u) + '" target="_blank" rel="noopener">' + esc(v) + "</a>" : esc(v)) + "</td>";
          } else h += "<td>" + esc(v) + "</td>";
        });
        h += "</tr>";
      });
      h += "</tbody></table></div>";
      h += '<div class="rkfoot"><span>' + (LANG !== "ja" ? U("Showing ") : "表示 ") + Math.min(limit, rows.length) + " / " + rows.length + "</span>";
      if (rows.length > limit) h += '<button class="more">' + (LANG !== "ja" ? U("Show more") : "もっと見る") + "</button>";
      h += '<button class="share">' + (LANG !== "ja" ? U("Share on X") : "Xでシェア") + "</button></div>";
      if (T(r, "method")) h += '<details class="method"><summary>' + (LANG !== "ja" ? U("How this is calculated") : "計算方法と注意") + "</summary><p>" + esc(T(r, "method")) + "</p></details>";
      h += "</div>";
      box.innerHTML = h;
      if (window.ASWK_VIZ && $("viz")) try { window.ASWK_VIZ(r, $("viz"), LANG, fmt, T, S); } catch (e) { console.error(e); }
      if (window.innerWidth < 640 && r.columns.some(function (c, ci) { return !showCol(c, ci); }))
        box.querySelector(".rkfoot span").insertAdjacentHTML("beforeend", LANG !== "ja" ? U(" · rotate or widen to see all columns") : "（横にすると全部の列が見られます）");
      box.querySelectorAll("th[data-k]").forEach(function (th) {
        th.onclick = function () {
          var k = th.getAttribute("data-k");
          if (sortKey === k) sortDir = -sortDir; else { sortKey = k; sortDir = -1; }
          draw();
        };
      });
      var ps = box.querySelector("#pcsel");
      if (ps) ps.onchange = function () { loadPc(ps.value); };
      var m = box.querySelector(".more"); if (m) m.onclick = function () { limit += 50; draw(); };
      box.querySelector(".share").onclick = function () { share(r); };
    }
    function loadPc(v) {
      getJSON(r.per_country.path.replace("%s", v)).then(function (d) {
        r.rows = d.rows; r._pc = v;
        if (d.title) { r.title = d.title; r.title_en = d.title_en; ["zh", "ko", "es"].forEach(function (l) { delete r["title_" + l]; }); }
        limit = 30; sortKey = null; draw();
      });
    }
    if (r.per_country && (!r.rows || !r.rows.length)) loadPc(r._pc || r.per_country["default"]); else draw();
  }
  function share(r) {
    var label = r.share_label || (r.columns[0] && r.columns[0].key);
    var val = r.share_value;
    var col = r.columns.filter(function (c) { return c.key === val; })[0];
    var top = r.rows.slice(0, 3).map(function (x, i) {
      return (i + 1) + "位 " + x[label] + (col ? "（" + fmt(x[val], col.fmt).replace(/<[^>]+>/g, "") + (col.unit || "") + "）" : "");
    }).join("\n");
    if (LANG !== "ja") top = top.replace(/(\d)位/g, "#$1");
    var text = "【" + T(r, "title") + "】\n" + top + "\n";
    var url = location.origin + location.pathname + "#r=" + r.id;
    var tags = (S.hashtags || []).join(",");
    window.open("https://x.com/intent/post?text=" + encodeURIComponent(text) +
      "&url=" + encodeURIComponent(url) + (tags ? "&hashtags=" + encodeURIComponent(tags) : ""), "_blank", "noopener");
  }

  // ---------- 検索 ----------
  var SEARCH = null;
  function initSearch() {
    if (!S.search) return;
    $("search").hidden = false; $("navsearch").hidden = false;
    $("q").placeholder = (LANG !== "ja" && !S.search["placeholder_" + LANG]) ? U("Search") : (T(S.search, "placeholder") || "");
    var timer = null;
    $("q").oninput = function () {
      clearTimeout(timer);
      timer = setTimeout(function () {
        var q = $("q").value.trim();
        if (!q) { $("results").innerHTML = ""; return; }
        var go = function () { doSearch(q); };
        if (SEARCH) go();
        else getJSON("data/search.json").then(function (d) { SEARCH = d; go(); })
          .catch(function () { $("results").textContent = ui("nodata", "データ準備中です"); });
      }, 200);
    };
  }
  function norm(s) { return String(s).toLowerCase().replace(/[\s　]/g, "").replace(/[Ａ-Ｚａ-ｚ０-９]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); }); }
  function doSearch(q) {
    var nq = norm(q), out = [];
    for (var i = 0; i < SEARCH.length && out.length < 50; i++) {
      var x = SEARCH[i];
      if (norm(x.n + " " + (x.s || "") + " " + (x.a || "")).indexOf(nq) >= 0) out.push(x);
    }
    var h = out.length ? "" : "<p>" + (LANG !== "ja" ? U("No results") : "見つかりませんでした") + "</p>";
    out.forEach(function (x) {
      h += '<div class="hit"><b>' + esc(x.n) + "</b>" + (x.s ? " <span class=\"kv\">" + esc(x.s) + "</span>" : "") +
        '<div class="kv">' + (x.k || []).map(function (kv) { return esc(kv[0]) + "：" + esc(kv[1]); }).join("　") + "</div>" +
        (x.u ? '<a href="' + esc(x.u) + '" target="_blank" rel="noopener">' + (LANG !== "ja" ? U("Original record") : "原本を見る") + "</a>" : "") + "</div>";
    });
    $("results").innerHTML = h;
  }

  // ---------- 地図 ----------
  var MAP = null, LAYER = null;
  function initMap() {
    if (!S.map || typeof L === "undefined") return;
    getJSON("data/geo/index.json").then(function (gi) {
      $("map").hidden = false; $("navmap").hidden = false;
      $("mapnote").textContent = T(S.map, "note") || "";
      MAP = L.map("leaflet", { preferCanvas: true }).setView(S.map.center || [36.2, 138.2], S.map.zoom || 5);
      L.tileLayer("https://cyberjapandata.gsi.go.jp/xyz/pale/{z}/{x}/{y}.png", {
        maxZoom: 18, attribution: '<a href="https://maps.gsi.go.jp/development/ichiran.html" target="_blank">地理院タイル</a>'
      }).addTo(MAP);
      var sel = document.createElement("select");
      gi.files.forEach(function (f) {
        var o = document.createElement("option"); o.value = f.path; o.textContent = f.label; sel.appendChild(o);
      });
      sel.onchange = function () { loadGeo(sel.value); };
      $("mapctl").appendChild(sel);
      if (gi.files.length) loadGeo(gi.files[0].path);
    }).catch(function () { /* 地図データなし */ });
  }
  function loadGeo(path) {
    getJSON(path).then(function (g) {
      if (LAYER) MAP.removeLayer(LAYER);
      LAYER = L.layerGroup();
      var maxv = 0; g.points.forEach(function (p) { maxv = Math.max(maxv, p[2]); });
      var bounds = [];
      // 円の大きさは地図の拡大率に合わせる（広域表示で円が重なって塊にならないように）
      var size = function () { var z = MAP.getZoom(); return Math.max(0.35, Math.min(1.4, (z - 4) / 7)); };
      var marks = [];
      g.points.forEach(function (p) {
        var base = 3 + 12 * Math.sqrt(p[2] / (maxv || 1));
        var m = L.circleMarker([p[0], p[1]], { radius: base * size(), color: "#fff", weight: 0.8, fillColor: S.color, fillOpacity: 0.6 });
        m._base = base; marks.push(m);
        m.bindPopup("<b>" + esc(p[3]) + "</b><br>" + esc(p[4] || "").replace(/\n/g, "<br>"));
        LAYER.addLayer(m); bounds.push([p[0], p[1]]);
      });
      if (MAP._aswkZoom) MAP.off("zoomend", MAP._aswkZoom);
      MAP._aswkZoom = function () { var k = size(); marks.forEach(function (m) { m.setRadius(m._base * k); }); };
      MAP.on("zoomend", MAP._aswkZoom);
      LAYER.addTo(MAP);
      if (bounds.length) MAP.fitBounds(bounds, { padding: [20, 20], maxZoom: 14 });
    });
  }

  // ---------- 起動 ----------
  function boot() {
    var qs = new URLSearchParams(location.search);
    getJSON("site.json").then(function (site) {
      S = site;
      LANG = qs.get("lang") || (function () { try { return localStorage.getItem("aswk-lang"); } catch (e) { return null; } })() ||
        (/^(zh|ko|es|en)/.test(navigator.language || "") && !/^ja/.test(navigator.language) ? (navigator.language || "").slice(0, 2) : "ja");
      if (!LANGS.some(function (l) { return l[0] === LANG; })) LANG = "ja";
      try { localStorage.setItem("aswk-lang", LANG); } catch (e) {}
      if ((S.langs || []).indexOf("en") >= 0) {
      }
      return Promise.all([
        getJSON("data/meta.json").catch(function () { return null; }),
        getJSON("data/rankings.json").catch(function () { return []; })
      ]);
    }).then(function (res) {
      META = res[0] || {}; RANKS = res[1] || [];
      applyStatic();
      if (!res[0] || META.status !== "ok") {
        $("status").hidden = false;
        $("status").textContent = LANG !== "ja" ?
          U("Data is being prepared. It is fetched automatically from the official sources.") :
          "データ準備中です。公式の公開データを自動で取得してから表示します。";
      }
      renderStats();
      var m = location.hash.match(/r=([\w-]+)/);
      if (m) RANKS.forEach(function (r, i) { if (r.id === m[1]) current = i; });
      if (RANKS.length) { renderTabs(); renderRank(); } else $("rank").hidden = true;
      initSearch(); initMap();
    }).catch(function (e) {
      $("status").hidden = false; $("status").textContent = "読み込みに失敗しました：" + e.message;
    });
  }
  boot();
})();
