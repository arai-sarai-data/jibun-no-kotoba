"""国会「自分の言葉」ランキング
国会会議録検索システムAPIの発言を、
  官僚（政府参考人・政府特別補佐人・説明員など）／政府側の政治家（大臣・副大臣・政務官）／質問する議員
に分け、官僚に特徴的な言い回しを統計的に抽出（対数オッズ比・情報量のある事前分布つき）し、
政治家ごとに「官僚語率」と「読み上げ率（官僚の答弁とほぼ同じ文の割合）」を測る。
"""
import datetime as dt
import gzip
import json
import math
import os
import re
from collections import Counter, defaultdict

import numpy as np

from lib import oc

API = "https://kokkai.ndl.go.jp/api/speech"
YEARS = float(os.environ.get("KOKKAI_YEARS", "1"))
MIN_CHARS_GOV = 6000      # ランキングに載せる最低の答弁文字数
MIN_CHARS_MEM = 8000      # 質問者の最低文字数
NMIN, NMAX = 2, 5         # 言い回しの長さ（形態素の数）
SHINGLE = 20              # 読み上げ判定の文字列断片の長さ
SAMPLE = 8                # 断片を 1/SAMPLE に間引いて記憶する

BUREAU = re.compile(r"政府参考人|政府特別補佐人|説明員|政府委員|会計検査院当局者")
GOV = re.compile(r"内閣総理大臣|国務大臣|副大臣|大臣政務官|内閣官房副長官|大臣$|大臣[（(]")
CHAIR = re.compile(r"(委員長|議長|会長|理事|小委員長|分科会主査|主査)$")
OTHER = re.compile(r"参考人|公述人|証人|事務総長|法制局|会計検査院長|裁判所|国立国会図書館長")


def month_ranges():
    end = dt.date.today()
    start = end - dt.timedelta(days=int(365 * YEARS))
    d = dt.date(start.year, start.month, 1)
    while d <= end:
        nxt = dt.date(d.year + (d.month == 12), d.month % 12 + 1, 1)
        yield d, min(nxt - dt.timedelta(days=1), end), (nxt <= end)
        d = nxt


def fetch_month(a, b, complete):
    """1か月分の発言を取る。完了した月はキャッシュを再利用。"""
    p = oc.RAW / "cache" / "kokkai" / ("%s.jsonl.gz" % a.strftime("%Y-%m"))
    if complete and p.exists() and p.stat().st_size > 100:
        with gzip.open(p, "rt", encoding="utf-8") as f:
            return [json.loads(x) for x in f]
    rows, start = [], 1
    while True:
        j = oc.get(API, params={"from": a.isoformat(), "until": b.isoformat(), "maximumRecords": 100,
                                "startRecord": start, "recordPacking": "json"}, as_json=True)
        if "message" in j and not j.get("speechRecord"):
            if j.get("numberOfRecords", 0) in (0, "0"):
                break
            raise oc.DataError("APIエラー: %s" % j.get("message"))
        for r in j.get("speechRecord", []):
            rows.append({k: r.get(k, "") for k in ("speechID", "date", "nameOfHouse", "nameOfMeeting", "speechOrder",
                                                    "speaker", "speakerYomi", "speakerGroup", "speakerPosition",
                                                    "speakerRole", "speech", "speechURL")})
        nxt = j.get("nextRecordPosition")
        oc.log(a.strftime("%Y-%m"), len(rows), "/", j.get("numberOfRecords"))
        if not nxt:
            break
        start = int(nxt)
    p.parent.mkdir(parents=True, exist_ok=True)
    with gzip.open(p, "wt", encoding="utf-8") as f:
        for r in rows:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")
    return rows


def label_of(r):
    s = r["speech"].lstrip()
    m = re.match(r"^○(\S+?)[　 ]", s)
    return m.group(1) if m else ""


def classify(r):
    lab = label_of(r)
    pos = r.get("speakerPosition") or ""
    role = r.get("speakerRole") or ""
    both = lab + " " + pos + " " + role
    if r.get("speechOrder") in (0, "0") or not r.get("speaker") or r["speaker"] == "会議録情報":
        return None
    if BUREAU.search(both):
        return "bureau"
    if OTHER.search(role) or re.search(r"参考人|公述人|証人", lab):
        return None
    if CHAIR.search(re.sub(r"[（(].*$", "", lab)) and not GOV.search(lab):
        return None
    if GOV.search(lab) or GOV.search(pos):
        return "gov"
    return "member"


def strip_name(lab, name):
    """「岸田内閣総理大臣」から氏名部分を除いて役職だけにする。"""
    i = 0
    while i < len(lab) and i < len(name) and lab[i] == name[i]:
        i += 1
    return re.sub(r"[（(].*$", "", lab[i:]) or lab


def body(r):
    s = r["speech"].lstrip()
    s = re.sub(r"^○\S+?[　 ]", "", s)
    s = re.sub(r"〔[^〕]*〕|（[^）]*拍手[^）]*）", "", s)
    return s.replace("\r", "").strip()


_tagger = None


def tokens(text):
    """形態素に分ける。固有名詞・数詞は * に置き換える（話題ではなく言い回しを見るため）。"""
    global _tagger
    if _tagger is None:
        import fugashi
        _tagger = fugashi.Tagger()
    out = []
    for w in _tagger(text):
        f = w.feature
        pos1, pos2 = getattr(f, "pos1", ""), getattr(f, "pos2", "")
        if pos1 == "補助記号" or pos1 == "空白":
            out.append("|")
        elif pos2 == "固有名詞" or pos2 == "数詞":
            out.append("*")
        else:
            out.append(w.surface)
    return out


def ngrams(toks):
    n = len(toks)
    for i in range(n):
        for k in range(NMIN, NMAX + 1):
            if i + k > n:
                break
            g = toks[i:i + k]
            if "|" in g:
                break
            if g[0] == "*" or g[-1] == "*":
                continue
            yield "".join(g)


def shingles(s):
    s = re.sub(r"\s", "", s)
    for i in range(0, len(s) - SHINGLE + 1):
        h = hash(s[i:i + SHINGLE]) & 0x7FFFFFFFFFFFFFFF
        if h % SAMPLE == 0:
            yield h


def sentences(text):
    return [x for x in re.split(r"(?<=[。？！?])", re.sub(r"\s+", "", text)) if len(x) >= 25]


def run():
    os.environ.setdefault("PYTHONHASHSEED", "0")
    recs = []
    for a, b, complete in month_ranges():
        recs += fetch_month(a, b, complete)
    oc.check(len(recs) > 5000, "発言が少なすぎます(%d)" % len(recs))
    cls = Counter()
    data = []
    for r in recs:
        c = classify(r)
        if not c:
            continue
        t = body(r)
        if len(t) < 20:
            continue
        cls[c] += 1
        data.append((c, r, t))
    oc.log("classes", dict(cls))
    tot = sum(cls.values())
    oc.check(cls["bureau"] > tot * 0.05, "官僚の発言が少なすぎます（分類の誤り？）%s" % dict(cls))
    oc.check(cls["gov"] > tot * 0.05 and cls["member"] > tot * 0.2, "分類の割合が想定外です %s" % dict(cls))

    # 1) 候補の言い回し：官僚の発言の標本（最大 600万語）から数える（メモリ節約）
    bureau_idx = [i for i, (c, r, t) in enumerate(data) if c == "bureau"]
    est = sum(len(data[i][2]) for i in bureau_idx) * 0.6
    step = max(1, int(est // 6_000_000) + 1)
    cand = Counter()
    for k, i in enumerate(bureau_idx[::step]):
        cand.update(ngrams(tokens(data[i][2])))
        if k % 10000 == 0:
            oc.log("sample", k)
    cand = {g for g, v in cand.items() if v * step >= 30}
    oc.log("candidates", len(cand), "step", step)
    # 2) 候補だけ、全データで正確に数える
    cb, cm = Counter(), Counter()
    users = defaultdict(set)
    nb = nm = 0
    for i, (c, r, t) in enumerate(data):
        if c == "gov":
            continue
        tk = tokens(t)
        gs = [g for g in ngrams(tk) if g in cand]
        if c == "bureau":
            cb.update(gs); nb += len(tk)
            for g in set(gs):
                if len(users[g]) < 60:
                    users[g].add(r["speaker"])
        else:
            cm.update(gs); nm += len(tk)
        if i % 20000 == 0:
            oc.log("count", i, "/", len(data))
    # 対数オッズ比（Monroe et al. 2008, 情報量のある事前分布）
    a0 = 0.01
    phrases = []
    for g, yb in cb.items():
        if yb < 30 or len(users[g]) < 25:
            continue          # 少数の官僚しか使わない＝話題の言葉なので除く
        ym = cm.get(g, 0)
        prior = a0 * (yb + ym)
        A = a0 * (nb + nm)
        d = math.log((yb + prior) / (nb + A - yb - prior)) - math.log((ym + prior) / (nm + A - ym - prior))
        var = 1 / (yb + prior) + 1 / (ym + prior)
        z = d / math.sqrt(var)
        if z > 4 and d > math.log(3):
            phrases.append((g, z, d, yb, ym))
    oc.check(len(phrases) > 100, "官僚に特徴的な言い回しが少なすぎます(%d)" % len(phrases))
    phrases.sort(key=lambda x: -x[1])
    pset = {p[0] for p in phrases}
    oc.log("bureau phrases", len(pset))

    def cover(tk):
        n = len(tk); cv = [False] * n
        for j in range(n):
            for k in range(NMIN, NMAX + 1):
                if j + k > n:
                    break
                g = tk[j:j + k]
                if "|" in g:
                    break
                if "".join(g) in pset:
                    for q in range(j, j + k):
                        cv[q] = True
        real = sum(1 for x in tk if x != "|")
        return real, sum(1 for x, f in zip(tk, cv) if f and x != "|")

    # 3) 読み上げ判定用：官僚の答弁の文字列断片
    hb = []
    for i in bureau_idx:
        for s in sentences(data[i][2]):
            hb.extend(shingles(s))
    hb = np.unique(np.array(hb, dtype=np.uint64))
    oc.log("shingles", len(hb))

    # 4) 政治家ごとの集計
    S = defaultdict(lambda: {"tok": 0, "cov": 0, "chars": 0, "sent": 0, "read": 0, "groups": Counter(), "pos": "", "date": "", "n": 0, "url": ""})
    tb = cvb = 0
    for i, (c, r, t) in enumerate(data):
        if c == "bureau":
            if i % 5 == 0:
                a_, b_ = cover(tokens(t)); tb += a_; cvb += b_
            continue
        real, cv = cover(tokens(t))
        key = (c, r["speaker"], r.get("speakerYomi", ""))
        s = S[key]
        s["tok"] += real
        s["cov"] += cv
        s["chars"] += len(t)
        s["n"] += 1
        if r.get("speakerGroup"):
            s["groups"][r["speakerGroup"]] += 1
        if r["date"] >= s["date"]:
            s["date"], s["pos"], s["url"] = r["date"], (label_of(r) if c == "gov" else ""), r.get("speechURL", "")
        if c == "gov":
            for sen in sentences(t):
                hs = np.fromiter(shingles(sen), dtype=np.uint64)
                s["sent"] += 1
                if len(hs) >= 2:
                    # hb は並べ替え済み：二分探索で照合（np.isin は毎回巨大配列を並べ替えて非常に遅い）
                    ix = np.minimum(np.searchsorted(hb, hs), len(hb) - 1)
                    if (hb[ix] == hs).mean() >= 0.8:
                        s["read"] += 1
        if i % 20000 == 0:
            oc.log("score", i, "/", len(data))
    avg_b = cvb / tb if tb else None

    def rows_for(c, minc):
        out = []
        for (cc, name, yomi), s in S.items():
            if cc != c or s["chars"] < minc or s["tok"] == 0:
                continue
            grp = s["groups"].most_common(1)[0][0] if s["groups"] else ""
            out.append({"name": name, "yomi": yomi, "group": grp, "pos": strip_name(s["pos"], name),
                        "rate": s["cov"] / s["tok"], "read": (s["read"] / s["sent"]) if (c == "gov" and s["sent"]) else None,
                        "chars": s["chars"], "n": s["n"], "name_url": s["url"]})
        return out

    gov = rows_for("gov", MIN_CHARS_GOV)
    mem = rows_for("member", MIN_CHARS_MEM)
    oc.check(len(gov) >= 15 and len(mem) >= 100, "対象の人数が少なすぎます(大臣等%d, 議員%d)" % (len(gov), len(mem)))
    cols_gov = [{"key": "name", "label": "氏名", "label_en": "Name", "type": "link"}, {"key": "pos", "label": "最近の役職", "label_en": "Latest post"},
                {"key": "rate", "label": "官僚語率", "label_en": "Bureaucratese", "type": "num", "fmt": "pct", "bar": True},
                {"key": "read", "label": "読み上げ率", "label_en": "Read-out rate", "type": "num", "fmt": "pct"},
                {"key": "group", "label": "会派", "label_en": "Group"}, {"key": "chars", "label": "答弁の文字数", "label_en": "Characters", "type": "num"}]
    cols_mem = [{"key": "name", "label": "氏名", "label_en": "Name", "type": "link"}, {"key": "group", "label": "会派", "label_en": "Group"},
                {"key": "rate", "label": "官僚語率", "label_en": "Bureaucratese", "type": "num", "fmt": "pct", "bar": True},
                {"key": "chars", "label": "発言の文字数", "label_en": "Characters", "type": "num"}]
    period = "%s〜%s" % (min(r["date"] for r in recs), max(r["date"] for r in recs))
    meth = ("国会会議録（%s）の発言を、官僚（政府参考人など）・政府側の政治家（大臣・副大臣・政務官）・質問する議員に分けました。"
            "官僚の発言と議員の質問で出やすさを比べ（対数オッズ比、z>4かつ3倍以上）、25人以上の官僚が使う言い回し%d種類を『官僚語』としました。"
            "固有名詞と数字は伏せて数えるので、話題ではなく言い回しを見ています。官僚語率＝発言の語のうち官僚語に含まれる語の割合。"
            "読み上げ率＝25文字以上の文のうち、官僚の答弁にほぼ同じ文（20文字の断片の8割以上が一致）がある文の割合。"
            "参考：官僚自身の官僚語率は %.1f%%。" % (period, len(pset), (avg_b or 0) * 100))
    meth_en = ("Diet speeches (%s) were split into bureaucrats, government politicians and questioning members. "
               "Phrases far more frequent in bureaucrats' speech (log-odds z>4, 3x+) and used by 25+ bureaucrats form the 'bureaucratese' list (%d phrases). "
               "Proper nouns and numbers are masked. Rate = share of words inside such phrases. Read-out rate = share of sentences (25+ chars) "
               "that nearly match a bureaucrat's sentence." % (period, len(pset)))
    R = []
    own = sorted(gov, key=lambda x: x["rate"])
    R.append({"id": "gov-own", "tab": "自分の言葉（政府側）", "tab_en": "Own words (gov)", "title": "自分の言葉で答弁している大臣・副大臣・政務官",
              "title_en": "Ministers who answer in their own words", "desc": "官僚語率が低い順。答弁%d字以上の人が対象。" % MIN_CHARS_GOV,
              "rows": own, "columns": cols_gov, "method": meth, "method_en": meth_en, "share_label": "name", "share_value": "rate",
              "trend": oc.trend(own, "group", 20, "人", "人")})
    bur = sorted(gov, key=lambda x: -x["rate"])
    R.append({"id": "gov-bureau", "tab": "官僚語が多い（政府側）", "tab_en": "Most bureaucratese (gov)", "title": "官僚語が多い大臣・副大臣・政務官",
              "title_en": "Ministers with the most bureaucratese", "desc": "官僚語率が高い順。役所の答弁資料をそのまま使う場面が多いほど高くなります。",
              "rows": bur, "columns": cols_gov, "method": meth, "method_en": meth_en, "share_label": "name", "share_value": "rate"})
    rd = sorted([g for g in gov if g["read"] is not None], key=lambda x: -x["read"])
    R.append({"id": "gov-read", "tab": "読み上げ率", "tab_en": "Read-out", "title": "官僚の答弁とほぼ同じ文が多い大臣・副大臣・政務官",
              "title_en": "Answers that match bureaucrats' sentences", "rows": rd, "columns": cols_gov, "method": meth, "method_en": meth_en,
              "share_label": "name", "share_value": "read"})
    mo = sorted(mem, key=lambda x: x["rate"])
    R.append({"id": "mem-own", "tab": "質問する議員", "tab_en": "Members", "title": "官僚語が少ない議員（質問・討論）",
              "title_en": "Members using the least bureaucratese", "desc": "官僚語率が低い順。発言%d字以上の議員が対象。" % MIN_CHARS_MEM,
              "rows": mo, "columns": cols_mem, "method": meth, "method_en": meth_en, "share_label": "name", "share_value": "rate",
              "trend": oc.trend(mo, "group", 30, "人", "人")})
    pg = defaultdict(list)
    for m in mem:
        pg[m["group"] or "（不明）"].append(m["rate"])
    party = sorted([{"group": k, "rate": float(np.median(v)), "n": len(v)} for k, v in pg.items() if len(v) >= 3], key=lambda x: x["rate"])
    R.append({"id": "party", "tab": "会派別", "tab_en": "By group", "title": "会派別 質問する議員の官僚語率（中央値）",
              "title_en": "Median bureaucratese by parliamentary group (members)", "desc": "与党の議員は大臣などとして答弁する人が別に集計されるため、質問者だけで比べています。",
              "rows": party, "method": meth, "method_en": meth_en, "share_label": "group", "share_value": "rate",
              "columns": [{"key": "group", "label": "会派", "label_en": "Group"}, {"key": "rate", "label": "官僚語率（中央値）", "label_en": "Median rate", "type": "num", "fmt": "pct", "bar": True},
                          {"key": "n", "label": "人数", "label_en": "Members", "type": "num"}]})
    ph = [{"phrase": g.replace("*", "〇"), "ratio": math.exp(d), "bureau": yb / nb * 1e5, "member": ym / nm * 1e5}
          for g, z, d, yb, ym in phrases[:300]]
    R.append({"id": "phrases", "tab": "官僚語の一覧", "tab_en": "Phrase list", "title": "官僚がよく使う言い回し（統計的に抽出）",
              "title_en": "Phrases typical of bureaucrats", "desc": "官僚の発言で、議員の質問より何倍出やすいか。〇は固有名詞・数字。",
              "rows": ph, "method": meth, "method_en": meth_en, "share_label": "phrase", "share_value": "ratio",
              "columns": [{"key": "phrase", "label": "言い回し", "label_en": "Phrase"}, {"key": "ratio", "label": "官僚での出やすさ（倍）", "label_en": "x more in bureaucrats", "type": "num", "fmt": "1", "bar": True},
                          {"key": "bureau", "label": "官僚 10万語あたり", "label_en": "per 100k (bureaucrats)", "type": "num", "fmt": "1"},
                          {"key": "member", "label": "議員 10万語あたり", "label_en": "per 100k (members)", "type": "num", "fmt": "1"}]})
    meta = {"data_period": period,
            "stats": [{"label": "調べた発言", "label_en": "Speeches analysed", "value": len(data), "unit": "件"},
                      {"label": "抽出した官僚語", "label_en": "Bureaucratese phrases", "value": len(pset), "unit": "種類"},
                      {"label": "官僚自身の官僚語率", "label_en": "Bureaucrats' own rate", "value": avg_b, "fmt": "pct"}],
            "sources": [{"name": "国会会議録検索システム", "org": "国立国会図書館", "url": "https://kokkai.ndl.go.jp/", "license": "国会会議録の発言は自由に利用可（出典明記）"}]}
    search = [{"n": x["name"], "s": x["group"], "k": [["官僚語率", "%.1f%%" % (x["rate"] * 100)]] + ([["読み上げ率", "%.1f%%" % (x["read"] * 100)]] if x.get("read") is not None else [])}
              for x in gov + mem]
    oc.write(meta, R, search=search)


if __name__ == "__main__":
    oc.main(run)
