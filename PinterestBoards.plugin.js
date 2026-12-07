/**
 * @name PinterestBoards
 * @author tu-nombre
 * @version 1.0.0
 * @description Conecta tu cuenta de Pinterest con la API oficial y muestra tus tableros y pines organizados, con un creador de collages que se adjunta al chat.
 */

const API = "https://api.pinterest.com/v5";
const BTN_ID = "pinterest-boards-btn";
const CSS_ID = "pinterest-boards-css";
const COLLAGE_CELL = 400;   // tamaño de cada celda del collage en píxeles
const COLLAGE_GAP = 12;
const COLLAGE_MAX = 16;     // máximo de pines por collage

const CSS = `
.pb-fab{position:fixed;right:20px;bottom:20px;width:52px;height:52px;border-radius:50%;background:#e60023;color:#fff;display:flex;align-items:center;justify-content:center;font-size:24px;cursor:pointer;z-index:9000;box-shadow:0 6px 18px rgba(0,0,0,.35);transition:transform .2s;}
.pb-fab:hover{transform:scale(1.08) rotate(-6deg);}
.pb-overlay{position:fixed;inset:0;background:rgba(0,0,0,.7);z-index:9999;display:flex;align-items:center;justify-content:center;backdrop-filter:blur(4px);}
.pb-panel{width:880px;max-width:94vw;height:80vh;background:linear-gradient(160deg,#1e1f22,#2b2d31);color:#f2f3f5;border-radius:18px;display:flex;flex-direction:column;overflow:hidden;font-family:system-ui,sans-serif;box-shadow:0 20px 50px rgba(0,0,0,.5);}
.pb-head{padding:14px 20px;background:linear-gradient(90deg,#e60023,#ff6b81);display:flex;align-items:center;gap:10px;}
.pb-head b{flex:1;font-size:18px;}
.pb-body{padding:16px 20px;overflow:auto;flex:1;}
.pb-btn{cursor:pointer;padding:6px 12px;border-radius:999px;border:none;background:#4e5058;color:#fff;font-size:13px;transition:background .15s;}
.pb-btn:hover{background:#6d707a;}
.pb-primary{background:#e60023;}
.pb-primary:hover{background:#ff1f3d;}
.pb-input{background:#1e1f22;color:#f2f3f5;border:1px solid #3f4147;border-radius:8px;padding:8px 10px;font-size:14px;}
.pb-boards{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:16px;}
.pb-board{position:relative;border-radius:14px;overflow:hidden;cursor:pointer;aspect-ratio:1/1;background:#111;transition:transform .2s,box-shadow .2s;}
.pb-board:hover{transform:translateY(-4px);box-shadow:0 10px 24px rgba(0,0,0,.45);}
.pb-board img{width:100%;height:100%;object-fit:cover;display:block;}
.pb-label{position:absolute;left:0;right:0;bottom:0;padding:30px 12px 10px;background:linear-gradient(transparent,rgba(0,0,0,.85));}
.pb-label b{display:block;font-size:15px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.pb-label span{font-size:12px;opacity:.75;}
.pb-star{position:absolute;top:8px;right:8px;width:30px;height:30px;border-radius:50%;border:none;background:rgba(0,0,0,.5);color:#ffd166;font-size:16px;cursor:pointer;}
.pb-masonry{columns:200px;column-gap:12px;}
.pb-pin{break-inside:avoid;margin-bottom:12px;border-radius:12px;overflow:hidden;cursor:pointer;transition:transform .15s,outline-color .15s;outline:3px solid transparent;}
.pb-pin:hover{transform:scale(1.02);}
.pb-pin img{width:100%;display:block;}
.pb-pin.sel{outline-color:#e60023;}
.pb-empty{opacity:.7;text-align:center;padding:40px 10px;}
`;

function el(tag, css = "", text = "") {
  const node = document.createElement(tag);
  if (css) node.style.cssText = css;
  if (text) node.textContent = text;
  return node;
}

module.exports = class PinterestBoards {
  constructor(meta) {
    this.meta = meta;
    this.token = null;
    this.boards = [];
    this.favorites = [];
    this.pinCache = {};     // boardId -> [{ id, title, src }]
    this.view = { type: "boards" };
    this.query = "";
    this.sort = "name";
    this.loading = false;
    this.overlay = null;
    this.panel = null;
    this.body = null;
    this.interval = null;
    this.hintEl = null;
    this.selected = new Set();
  }

  start() {
    this.token = BdApi.Data.load(this.meta.name, "token") ?? null;
    this.boards = BdApi.Data.load(this.meta.name, "boards") ?? [];
    this.favorites = BdApi.Data.load(this.meta.name, "favorites") ?? [];
    this.injectCss();
    this.ensureButton();
    this.interval = setInterval(() => this.ensureButton(), 2000);
  }

  stop() {
    clearInterval(this.interval);
    document.getElementById(BTN_ID)?.remove();
    document.getElementById(CSS_ID)?.remove();
    this.closePanel();
  }

  injectCss() {
    const style = document.createElement("style");
    style.id = CSS_ID;
    style.textContent = CSS;
    document.head.appendChild(style);
  }

  ensureButton() {
    if (document.getElementById(BTN_ID)) return;
    const fab = el("div", "", "📌");
    fab.id = BTN_ID;
    fab.className = "pb-fab";
    fab.title = "Mi Pinterest";
    fab.onclick = () => this.openPanel();
    document.body.appendChild(fab);
  }

  // ---------- Pinterest API ----------

  async api(path, params = {}) {
    const url = new URL(API + path);
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null && v !== "") url.searchParams.set(k, v);
    }
    const res = await fetch(url, { headers: { Authorization: `Bearer ${this.token}` } });
    if (res.status === 401) throw new Error("Token inválido o caducado. Genera uno nuevo en developers.pinterest.com.");
    if (res.status === 429) throw new Error("Pinterest limitó las peticiones. Espera un momento.");
    if (!res.ok) throw new Error(`Error de Pinterest (${res.status}).`);
    return res.json();
  }

  // La API devuelve páginas; esto sigue el "bookmark" hasta traer todo
  async fetchAll(path) {
    const items = [];
    let bookmark;
    do {
      const data = await this.api(path, { page_size: 100, bookmark });
      items.push(...(data.items ?? []));
      bookmark = data.bookmark;
    } while (bookmark);
    return items;
  }

  imageUrl(pin) {
    const images = pin?.media?.images;
    return images?.["600x"]?.url ?? images?.originals?.url ?? null;
  }

  async refresh() {
    if (!this.token) return;
    this.loading = true;
    this.render();
    try {
      const items = await this.fetchAll("/boards");
      this.boards = await Promise.all(items.map(async (b) => {
        let cover = null;
        try {
          const page = await this.api(`/boards/${b.id}/pins`, { page_size: 1 });
          cover = this.imageUrl(page.items?.[0]);
        } catch (e) { /* sin portada: se usa el degradado */ }
        return { id: b.id, name: b.name, description: b.description ?? "", count: b.pin_count ?? 0, cover };
      }));
      BdApi.Data.save(this.meta.name, "boards", this.boards);
    } catch (e) {
      BdApi.UI.showToast(e.message, { type: "error" });
    }
    this.loading = false;
    this.render();
  }

  async loadPins(board) {
    if (this.pinCache[board.id]) return;
    try {
      const items = await this.fetchAll(`/boards/${board.id}/pins`);
      this.pinCache[board.id] = items
        .map((p) => ({ id: p.id, title: p.title || p.description || "", src: this.imageUrl(p) }))
        .filter((p) => p.src);
    } catch (e) {
      BdApi.UI.showToast(e.message, { type: "error" });
      this.pinCache[board.id] = [];
    }
    if (this.view.type === "pins" && this.view.board.id === board.id) this.render();
  }

  // ---------- Panel ----------

  openPanel() {
    this.closePanel();
    this.overlay = el("div");
    this.overlay.className = "pb-overlay";
    this.overlay.onclick = (e) => { if (e.target === this.overlay) this.closePanel(); };

    this.panel = el("div");
    this.panel.className = "pb-panel";
    this.overlay.appendChild(this.panel);
    document.body.appendChild(this.overlay);

    this.render();
    if (this.token && !this.boards.length) this.refresh();
  }

  closePanel() {
    this.overlay?.remove();
    this.overlay = null;
    this.panel = null;
    this.body = null;
    this.hintEl = null;
  }

  button(label, onClick, extraClass = "") {
    const b = el("button", "", label);
    b.className = `pb-btn ${extraClass}`.trim();
    b.onclick = onClick;
    return b;
  }

  render() {
    if (!this.panel) return;
    this.panel.innerHTML = "";

    const head = el("div");
    head.className = "pb-head";
    const title = el("b", "", this.view.type === "pins" ? this.view.board.name : "Mis tableros");
    head.appendChild(title);
    if (this.token) head.appendChild(this.button("↻ Actualizar", () => this.refresh()));
    head.appendChild(this.button("✕", () => this.closePanel()));
    this.panel.appendChild(head);

    this.body = el("div");
    this.body.className = "pb-body";
    this.panel.appendChild(this.body);

    if (!this.token) return this.renderLogin();
    if (this.loading) {
      this.body.appendChild(el("div", "", "Cargando tus tableros…")).classList.add("pb-empty");
      return;
    }
    if (this.view.type === "pins") return this.renderPins();
    this.renderBoards();
  }

  renderLogin() {
    const box = el("div", "text-align:center;padding:40px 10px;");
    box.appendChild(el("p", "", "Pega tu access token de Pinterest (créalo en developers.pinterest.com)."));
    const input = el("input", "width:360px;");
    input.className = "pb-input";
    input.type = "password";
    input.placeholder = "pina_...";
    const connect = this.button("Conectar", async () => {
      const value = input.value.trim();
      if (!value) return;
      this.token = value;
      BdApi.Data.save(this.meta.name, "token", value);
      await this.refresh();
    });
    box.append(input, el("br"), el("br"), connect);
    this.body.appendChild(box);
  }

  renderBoards() {
    const bar = el("div", "display:flex;gap:10px;margin-bottom:14px;flex-wrap:wrap;align-items:center;");

    const search = el("input", "flex:1;min-width:160px;");
    search.className = "pb-input";
    search.placeholder = "Buscar tableros…";
    search.value = this.query;

    const sort = el("select");
    sort.className = "pb-input";
    for (const [value, label] of [["name", "Nombre"], ["count", "Más pines"], ["fav", "Favoritos primero"]]) {
      const opt = el("option", "", label);
      opt.value = value;
      if (value === this.sort) opt.selected = true;
      sort.appendChild(opt);
    }

    const disconnect = this.button("Desconectar", () => {
      this.token = null;
      this.boards = [];
      this.pinCache = {};
      BdApi.Data.save(this.meta.name, "token", null);
      this.render();
    });

    bar.append(search, sort, disconnect);
    this.body.appendChild(bar);

    const grid = el("div");
    grid.className = "pb-boards";
    this.body.appendChild(grid);

    const fill = () => this.fillBoardGrid(grid);
    search.oninput = () => { this.query = search.value; fill(); };
    sort.onchange = () => { this.sort = sort.value; fill(); };
    fill();
  }

  fillBoardGrid(grid) {
    grid.innerHTML = "";
    const q = this.query.toLowerCase();
    const list = this.boards.filter((b) => b.name.toLowerCase().includes(q));
    const isFav = (id) => this.favorites.includes(id);

    if (this.sort === "count") list.sort((a, b) => b.count - a.count);
    else if (this.sort === "fav") list.sort((a, b) => Number(isFav(b.id)) - Number(isFav(a.id)) || a.name.localeCompare(b.name));
    else list.sort((a, b) => a.name.localeCompare(b.name));

    if (!list.length) {
      grid.appendChild(el("div", "grid-column:1/-1;opacity:.7;text-align:center;padding:40px 10px;", "Sin tableros que coincidan."));
      return;
    }

    for (const b of list) {
      const card = el("div");
      card.className = "pb-board";

      const media = b.cover
        ? Object.assign(el("img"), { src: b.cover, alt: b.name, loading: "lazy" })
        : el("div", "width:100%;height:100%;background:linear-gradient(135deg,#e60023,#6d28d9,#0ea5e9);");

      const label = el("div");
      label.className = "pb-label";
      label.append(el("b", "", b.name), el("span", "", `${b.count} pines`));

      const star = el("button", "", isFav(b.id) ? "★" : "☆");
      star.className = "pb-star";
      star.onclick = (e) => {
        e.stopPropagation();
        this.favorites = isFav(b.id) ? this.favorites.filter((x) => x !== b.id) : [...this.favorites, b.id];
        BdApi.Data.save(this.meta.name, "favorites", this.favorites);
        this.fillBoardGrid(grid);
      };

      card.append(media, label, star);
      card.onclick = () => this.openBoard(b);
      grid.appendChild(card);
    }
  }

  openBoard(board) {
    this.view = { type: "pins", board };
    this.selected = new Set();
    this.render();
    this.loadPins(board);
  }

  renderPins() {
    const board = this.view.board;

    const bar = el("div", "display:flex;gap:10px;align-items:center;margin-bottom:14px;flex-wrap:wrap;");
    bar.appendChild(this.button("← Tableros", () => {
      this.view = { type: "boards" };
      this.render();
    }));

    this.hintEl = el("span", "flex:1;font-size:13px;opacity:.75;");
    this.updateHint();

    bar.append(
      this.hintEl,
      this.button("Crear collage", () => this.makeCollage(), "pb-primary")
    );
    this.body.appendChild(bar);

    const pins = this.pinCache[board.id];
    if (!pins) {
      this.body.appendChild(el("div", "", "Cargando pines…")).classList.add("pb-empty");
      return;
    }
    if (!pins.length) {
      this.body.appendChild(el("div", "", "Este tablero no tiene pines con imagen.")).classList.add("pb-empty");
      return;
    }

    const masonry = el("div");
    masonry.className = "pb-masonry";
    for (const pin of pins) {
      const card = el("div");
      card.className = `pb-pin${this.selected.has(pin.id) ? " sel" : ""}`;
      const img = Object.assign(el("img"), { src: pin.src, alt: pin.title, loading: "lazy" });
      card.appendChild(img);
      card.title = pin.title;
      card.onclick = () => {
        if (this.selected.has(pin.id)) this.selected.delete(pin.id);
        else this.selected.add(pin.id);
        card.classList.toggle("sel", this.selected.has(pin.id));
        this.updateHint();
      };
      masonry.appendChild(card);
    }
    this.body.appendChild(masonry);
  }

  updateHint() {
    if (!this.hintEl) return;
    this.hintEl.textContent = this.selected.size
      ? `${this.selected.size} seleccionados para el collage`
      : "Clic en los pines para elegirlos (si no eliges, se usan los primeros)";
  }

  // ---------- Collages ----------

  loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("No se pudo cargar una imagen del tablero."));
      img.src = src;
    });
  }

  async makeCollage() {
    const pins = this.pinCache[this.view.board.id] ?? [];
    let chosen = pins.filter((p) => this.selected.has(p.id));
    if (!chosen.length) chosen = pins.slice(0, 9);
    chosen = chosen.slice(0, COLLAGE_MAX);
    if (!chosen.length) {
      BdApi.UI.showToast("No hay pines para el collage.", { type: "error" });
      return;
    }

    try {
      BdApi.UI.showToast("Creando collage…", { type: "info" });
      const images = await Promise.all(chosen.map((p) => this.loadImage(p.src)));

      const cols = Math.ceil(Math.sqrt(images.length));
      const rows = Math.ceil(images.length / cols);
      const canvas = document.createElement("canvas");
      canvas.width = cols * COLLAGE_CELL + (cols + 1) * COLLAGE_GAP;
      canvas.height = rows * COLLAGE_CELL + (rows + 1) * COLLAGE_GAP;
      const ctx = canvas.getContext("2d");

      // Fondo oscuro con los márgenes del collage
      ctx.fillStyle = "#111214";
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      images.forEach((img, i) => {
        const x = COLLAGE_GAP + (i % cols) * (COLLAGE_CELL + COLLAGE_GAP);
        const y = COLLAGE_GAP + Math.floor(i / cols) * (COLLAGE_CELL + COLLAGE_GAP);
        // Recorte tipo "cover": la imagen llena la celda sin deformarse
        const scale = Math.max(COLLAGE_CELL / img.width, COLLAGE_CELL / img.height);
        const sw = COLLAGE_CELL / scale;
        const sh = COLLAGE_CELL / scale;
        const sx = (img.width - sw) / 2;
        const sy = (img.height - sh) / 2;
        ctx.drawImage(img, sx, sy, sw, sh, x, y, COLLAGE_CELL, COLLAGE_CELL);
      });

      const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
      if (!blob) throw new Error("No se pudo generar el collage.");

      const file = new File([blob], `${this.view.board.name} collage.png`, { type: "image/png" });
      this.sendToChat(file);
      this.closePanel();
      BdApi.UI.showToast("Collage adjuntado. Pulsa Enter para enviarlo.", { type: "success" });
    } catch (e) {
      console.error("[PinterestBoards] Error al crear el collage:", e);
      BdApi.UI.showToast(e.message || "No se pudo crear el collage.", { type: "error" });
    }
  }

  // Usa el mismo selector de archivos que Discord usa al subir un archivo normal
  sendToChat(file) {
    const input =
      document.querySelector('form input[type="file"]') ??
      document.querySelector('input[type="file"]');
    if (!input) throw new Error("Abre un chat para adjuntar el collage.");

    const transfer = new DataTransfer();
    transfer.items.add(file);
    input.files = transfer.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }
};
