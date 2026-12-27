/**
 * MangaWorldAdult - sorgente manga per AnymeX (runtime Mangayomi JS).
 * Nome, dominio, icona e versione stanno in index.json: qui c'e' solo il parser.
 */
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const MESI = { gen:0, feb:1, mar:2, apr:3, mag:4, giu:5, lug:6, ago:7, set:8, ott:9, nov:10, dic:11 };

/* ---------- helper difensivi (il bridge può restituire elementi "vuoti") ---------- */
function sel(root, css) { try { return root.select(css) || []; } catch (e) { return []; } }
// Nel runtime selectFirst() restituisce un Element anche se non trova nulla: si passa da select().
function selFirst(root, css) { if (!root) return null; const l = sel(root, css); return l.length ? l[0] : null; }
function textOf(el) { if (!el) return ""; try { const t = el.text; return t == null ? "" : String(t).trim(); } catch (e) { return ""; } }
function attrOf(el, n) { if (!el) return ""; try { const v = el.attr(n); return v == null ? "" : String(v); } catch (e) { return ""; } }
function imgOf(el) {
  if (!el) return "";
  let u = attrOf(el, "src") || attrOf(el, "data-src");
  if (!u) { try { u = el.getSrc || ""; } catch (e) {} }
  return u;
}
function linkOf(el) {
  if (!el) return "";
  let u = attrOf(el, "href");
  if (!u) { try { u = el.getHref || ""; } catch (e) {} }
  return u;
}
function abs(u, base) {
  if (!u) return "";
  if (u.indexOf("http") === 0) return u;
  if (u.indexOf("//") === 0) return "https:" + u;
  return base.replace(/\/+$/, "") + (u.charAt(0) === "/" ? u : "/" + u);
}
function parseDate(s) {
  if (!s) return "";
  s = String(s).trim().toLowerCase();
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (iso) return String(Date.UTC(+iso[1], +iso[2] - 1, +iso[3]));
  const m = /(\d{1,2})\s+([^\s\d]+)\.?\s+(\d{4})/.exec(s);   // "26 dicembre 2026"
  if (m) {
    const mo = MESI[m[2].substring(0, 3)];
    if (mo !== undefined) return String(Date.UTC(+m[3], mo, +m[1]));
  }
  return "";
}
function readerUrl(u) {
  if (!u) return "";
  if (u.indexOf("style=list") >= 0) return u;
  if (u.indexOf("style=pages") >= 0) return u.replace("style=pages", "style=list");
  return u + (u.indexOf("?") >= 0 ? "&" : "?") + "style=list";
}

class DefaultExtension extends MProvider {
  constructor() { super(); this.client = new Client(); this.cookie = ""; }

  get baseUrl() {
    const s = this.source;
    return ((s && s.baseUrl) || "https://www.mangaworldadult.org/").replace(/\/+$/, "");
  }

  headers() {
    const h = { "User-Agent": UA, "Referer": this.baseUrl + "/", "Accept-Language": "it-IT,it;q=0.9" };
    if (this.cookie) h["Cookie"] = this.cookie;
    return h;
  }

  // GET + gestione del mini-challenge "MWCookie" del sito
  async fetchDoc(url) {
    // i link salvati in libreria seguono il dominio attuale anche se il sito lo cambia
    const u = abs(url, this.baseUrl).replace(/^https?:\/\/[^\/]+/, this.baseUrl);
    let res;
    try { res = await this.client.get(u, this.headers()); }
    catch (e) { res = await this.client.get(u); }
    let body = res && res.body ? String(res.body) : "";
    const ch = /document\.cookie\s*=\s*["'](MWCookie[^"']+)["']/.exec(body);
    if (ch) {
      this.cookie = ch[1].split(";")[0].trim();
      try { res = await this.client.get(u, this.headers()); body = res && res.body ? String(res.body) : ""; } catch (e) {}
    }
    if (!body) throw new Error("Risposta vuota da " + u);
    return new Document(body);
  }

  parseStatus(s) {
    return { "in corso": 0, "finito": 1, "in pausa": 2, "droppato": 3, "cancellato": 3 }[(s || "").toLowerCase()] ?? 5;
  }

  parseList(doc) {
    let cards = sel(doc, "article.card");
    if (!cards.length) cards = sel(doc, ".archive-card");
    const list = [], seen = {};
    for (const card of cards) {
      const a = selFirst(card, ".card-title a") || selFirst(card, "a.card-cover") || selFirst(card, "a");
      let link = abs(linkOf(a), this.baseUrl).split("?")[0].replace(/\/+$/, "");
      if (!link || link.indexOf("/manga/") < 0 || seen[link]) continue;
      seen[link] = 1;
      const img = selFirst(card, ".card-cover img") || selFirst(card, "img");
      list.push({ name: attrOf(a, "title") || textOf(a), imageUrl: abs(imgOf(img), this.baseUrl), link: link });
    }
    let hasNextPage = false;
    for (const a of sel(doc, ".pager a")) {
      if (attrOf(a, "rel").toLowerCase() === "next") { hasNextPage = true; break; }
    }
    return { list: list, hasNextPage: hasNextPage };
  }

  async getPopular(page) {
    return this.parseList(await this.fetchDoc(this.baseUrl + "/archive?sort=most_read&page=" + page));
  }

  async getLatestUpdates(page) {
    return this.parseList(await this.fetchDoc(this.baseUrl + "/?page=" + page));
  }

  async search(query, page, filters) {
    let url = this.baseUrl + "/archive?keyword=" + encodeURIComponent(query || "");
    if (filters && filters.length) {
      for (const f of filters) {
        if (!f) continue;
        const n = (f.name || "").toLowerCase();
        if ((f.type_name || "") === "SelectFilter") {
          const v = (f.values && f.values[f.state]) ? f.values[f.state].value : "";
          if (!v) continue;
          if (n.indexOf("ordina") >= 0) url += "&sort=" + v;
          else if (n.indexOf("anno") >= 0) url += "&year=" + encodeURIComponent(v);
        } else {
          let key = null;
          if (n.indexOf("tip") >= 0) key = "type";
          else if (n.indexOf("gener") >= 0) key = "genre";
          else if (n.indexOf("stat") >= 0) key = "status";
          if (!key) continue;
          for (const it of (f.state || [])) {
            if (it && (it.state === true || it.state === 1)) url += "&" + key + "=" + encodeURIComponent(it.value);
          }
        }
      }
    }
    return this.parseList(await this.fetchDoc(url + "&page=" + page));
  }

  async getDetail(url) {
    const doc = await this.fetchDoc(url);
    const info = selFirst(doc, ".manga-info");
    if (!info) throw new Error("Pagina non trovata: il layout del sito potrebbe essere cambiato");

    const facts = {};
    for (const row of sel(info, ".manga-facts div")) {
      const k = textOf(selFirst(row, "dt")).replace(/:\s*$/, "").toLowerCase();
      if (k) facts[k] = textOf(selFirst(row, "dd"));
    }

    const genre = [];
    for (const g of sel(info, ".hero-chips a")) {
      const t = textOf(g);
      if (t && genre.indexOf(t) < 0) genre.push(t);
    }
    if (facts["tipo"] && genre.indexOf(facts["tipo"]) < 0) genre.push(facts["tipo"]);

    let desc = textOf(selFirst(doc, ".manga-plot"));
    const alt = textOf(selFirst(info, ".manga-alt")).replace(/^Titoli alternativi:\s*/i, "");
    if (alt) desc += "\n\nTitoli alternativi: " + alt;
    if (facts["anno di uscita"]) desc += "\nAnno di uscita: " + facts["anno di uscita"];

    const chapters = [];
    let rows = sel(doc, ".volume-list .ch-row");
    if (!rows.length) rows = sel(doc, ".ch-row");
    for (const row of rows) {
      const a = selFirst(row, "a.ch") || selFirst(row, "a");
      const link = abs(linkOf(a), this.baseUrl);
      if (!link) continue;
      const dEl = selFirst(row, ".ch-date");
      const d = parseDate(attrOf(dEl, "datetime")) || parseDate(textOf(dEl));
      const c = {
        name: textOf(selFirst(row, ".ch-name")) || attrOf(a, "title") || textOf(a),
        url: readerUrl(link),
        scanlator: ""
      };
      if (d) c.dateUpload = d;
      chapters.push(c);
    }
    // ordine del sito (dal piu' recente): AnymeX lo inverte da solo

    return {
      name: textOf(selFirst(info, "h1.manga-title")) || textOf(selFirst(doc, "h1")),
      imageUrl: abs(imgOf(selFirst(doc, ".manga-cover img")), this.baseUrl),
      author: facts["autore"] || "",
      artist: facts["artista"] || "",
      status: this.parseStatus(facts["stato"]),
      description: desc.trim(),
      genre: genre,
      chapters: chapters
    };
  }

  async getPageList(url) {
    const doc = await this.fetchDoc(readerUrl(url));
    let imgs = sel(doc, "img.reader-page");
    if (!imgs.length) imgs = sel(doc, ".reader-stage img");
    const pages = [];
    for (const im of imgs) {
      const src = abs(imgOf(im), this.baseUrl);
      if (src) pages.push({ url: src, headers: { "Referer": this.baseUrl + "/", "User-Agent": UA } });
    }
    if (!pages.length) throw new Error("Nessuna pagina trovata (prova a riaprire il capitolo)");
    return pages;
  }

  getFilterList() {
    const cb = (arr) => arr.map(x => ({ type_name: "CheckBox", name: x[0], value: x[1] }));
    const years = [{ type_name: "SelectOption", name: "Tutti", value: "" }];
    for (let y = new Date().getFullYear(); y >= 1960; y--)
      years.push({ type_name: "SelectOption", name: String(y), value: String(y) });

    return [
      { type_name: "GroupFilter", name: "Tipologia", state: cb([
        ["Manga","manga"],["Manhua","manhua"],["Manhwa","manhwa"],["Oneshot","oneshot"],["Doujinshi","doujinshi"]]) },
      { type_name: "GroupFilter", name: "Generi", state: cb([
        ["Arti Marziali","arti-marziali"],["Avventura","avventura"],["Azione","azione"],["Commedia","commedia"],
        ["Drammatico","drammatico"],["Ecchi","ecchi"],["Fantasy","fantasy"],["Gender Bender","gender-bender"],
        ["Harem","harem"],["Horror","horror"],["Josei","josei"],["Maturo","maturo"],["Mecha","mecha"],
        ["Mistero","mistero"],["Psicologico","psicologico"],["Romantico","romantico"],["Sci-fi","sci-fi"],
        ["Scolastico","scolastico"],["Seinen","seinen"],["Shoujo","shoujo"],["Shounen","shounen"],
        ["Slice of Life","slice-of-life"],["Soprannaturale","soprannaturale"],["Sport","sport"],
        ["Storico","storico"],["Tragico","tragico"],["Yaoi","yaoi"],["Yuri","yuri"]]) },
      { type_name: "GroupFilter", name: "Stato", state: cb([
        ["In corso","ongoing"],["Finito","completed"],["Droppato","dropped"],["In pausa","paused"],["Cancellato","canceled"]]) },
      { type_name: "SelectFilter", type: "sort", name: "Ordina per", state: 0, values: [
        ["Rilevanza",""],["Più letti","most_read"],["Meno letti","less_read"],["Più votati","top_rated"],
        ["Più recenti","newest"],["Meno recenti","oldest"],["A-Z","a-z"],["Z-A","z-a"]
      ].map(x => ({ type_name: "SelectOption", name: x[0], value: x[1] })) },
      { type_name: "SelectFilter", type: "year", name: "Anno di uscita", state: 0, values: years }
    ];
  }

  getSourcePreferences() { return []; }
}
