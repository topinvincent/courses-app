import { RAYONS } from "./facture.js";
import { stats, proposer, importerFacture, aujourdhui, norm, comparer, prixDe } from "./logique.js";
import { slug } from "./facture.js";

const PDFJS = "https://cdn.jsdelivr.net/npm/pdfjs-dist@5.7.284/build/";
const SDK = "https://cdn.jsdelivr.net/npm/@anthropic-ai/sdk@1.10.0/+esm";
// Coût d'une analyse photo : tarif claude-opus-5-5 (4 $ / 20 $ par million de jetons), converti en euros.
const DOLLAR_PAR_EURO = 1.15;
const coutEuros = u => ((u.input_tokens || 0) * 4 + (u.cache_creation_input_tokens || 0) * 5 + (u.cache_read_input_tokens || 0) * 0.4 + (u.output_tokens || 0) * 20) / 1e6 / DOLLAR_PAR_EURO;
const euros = x => x.toLocaleString("fr-FR", { style: "currency", currency: "EUR" });
function credit() {
  const a = data?.api; if (!a?.budget) return null;
  const reste = Math.max(0, a.budget - (a.depense || 0)), moyen = a.analyses ? a.depense / a.analyses : 0.05;
  return { reste, photos: Math.floor(reste / moyen), estime: !a.analyses };
}
function afficherCredit() {
  const c = credit();
  $("#lblPhotos").textContent = c ? `Photos frigo / placard (≈ ${c.photos} restante${c.photos > 1 ? "s" : ""})` : "Photos frigo / placard";
}

const COL = Object.fromEntries(RAYONS);
const MAGS = () => data.magasins || { leclerc: "Leclerc Drive" };
const nomMag = m => MAGS()[m] || m;
const prixEstime = p => { const v = Object.keys(MAGS()).map(m => prixDe(p, m)).filter(x => x != null); return v.length ? Math.min(...v) : 0; };
const ordre = r => { const i = RAYONS.findIndex(x => x[0] === r); return i < 0 ? 99 : i; };
const $ = s => document.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const eur = n => n.toLocaleString("fr-FR", { style: "currency", currency: "EUR" });
const dateFr = d => new Date(d + "T12:00").toLocaleDateString("fr-FR", { day: "numeric", month: "long" });
function toast(t) { const e = $("#toast"); e.textContent = t; e.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => e.hidden = true, 2600); }

// ---------- Réglages (stockés sur l'appareil) ----------
const lire = k => { try { return localStorage.getItem(k) || ""; } catch { return ""; } };
const ecrire = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
const cfg = () => ({ token: lire("gh_token"), repo: lire("gh_repo") || "topinvincent/courses-data", cle: lire("anthropic_key"), rech: { leclerc: lire("rech_leclerc"), intermarche: lire("rech_intermarche") || "https://www.intermarche.com/recherche/lait" } });

// ---------- Stockage : data.json dans le dépôt GitHub privé ----------
let data = null, sha = null, attente = [], envoi = null, raisons = {};
const api = (path, opt = {}) => fetch(`https://api.github.com/repos/${cfg().repo}/contents/${path}`, {
  ...opt, headers: { Authorization: `Bearer ${cfg().token}`, Accept: "application/vnd.github+json", ...(opt.headers || {}) },
});
const b64dec = s => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\n/g, "")), c => c.charCodeAt(0)));
const b64enc = s => { const b = new TextEncoder().encode(s); let r = ""; for (let i = 0; i < b.length; i += 32768) r += String.fromCharCode(...b.subarray(i, i + 32768)); return btoa(r); };

async function charger() {
  const r = await api("data.json?t=" + Date.now());
  if (r.status === 401 || r.status === 403) throw new Error("Jeton GitHub refusé. Vérifie-le dans les réglages.");
  if (r.status === 404) throw new Error("Fichier data.json introuvable dans " + cfg().repo + ".");
  if (!r.ok) throw new Error("GitHub a répondu " + r.status);
  const j = await r.json(); sha = j.sha;
  let d = JSON.parse(b64dec(j.content));
  for (const op of attente) op(d);
  data = d;
}

// Chaque modification est une fonction appliquée tout de suite à l'écran, puis envoyée.
// En cas de conflit (un autre téléphone a écrit entre-temps), on recharge et on la ré-applique.
function modifier(op, msg) {
  op(data); attente.push(op); afficher();
  clearTimeout(modifier.t); modifier.t = setTimeout(() => envoyer(msg), 1200);
}
async function envoyer(msg = "Mise à jour de la liste") {
  if (envoi) return envoi.then(() => envoyer(msg));
  if (!attente.length) return;
  envoi = (async () => {
    for (let essai = 0; essai < 4; essai++) {
      const lot = attente.length;
      const r = await api("data.json", { method: "PUT", body: JSON.stringify({ message: msg, sha, content: b64enc(JSON.stringify(data, null, 1)) }) });
      if (r.ok) { sha = (await r.json()).content.sha; attente = attente.slice(lot); $("#sub").textContent = soustitre(); return; }
      if (r.status === 409 || r.status === 422) { await charger(); afficher(); continue; }
      toast("Enregistrement impossible (" + r.status + "). Nouvel essai plus tard."); return;
    }
  })().catch(e => toast("Hors ligne : modifications gardées en attente")).finally(() => envoi = null);
  return envoi;
}
addEventListener("visibilitychange", async () => {
  if (document.visibilityState === "visible" && data && !attente.length) { try { await charger(); afficher(); } catch {} }
  if (document.visibilityState === "hidden") envoyer();
});

// ---------- Liste ----------
function assurerListe() {
  if (data.liste) return;
  const p = proposer(data); data.liste = p.liste; data.listeAuto = aujourdhui(); raisons = p.raisons;
  attente.push(d => { if (!d.liste) { d.liste = p.liste; d.listeAuto = aujourdhui(); } });
  envoyer("Liste proposée automatiquement");
}
const soustitre = () => {
  const { derniere, N } = stats(data);
  return `${Object.values(MAGS()).map(n => n.split(" ")[0]).join(" + ")} · ${N} commande${N > 1 ? "s" : ""} apprise${N > 1 ? "s" : ""}${derniere ? " · dernière le " + dateFr(derniere) : ""}${attente.length ? " · enregistrement…" : ""}`;
};

let vue = "liste";
const retires = new Set(); // retirés pendant cette visite : restent visibles, grisés, pour pouvoir annuler
function afficher() {
  afficherCredit();
  if (!data) return;
  if (!Object.keys(raisons).length && data.liste) raisons = proposer(data).raisons;
  const L = data.liste || {}, P = data.produits;
  const ids = Object.keys(L).filter(id => P[id]);
  const tot = ids.reduce((s, id) => s + prixEstime(P[id]) * L[id], 0);
  $("#total").textContent = eur(tot);
  $("#count").textContent = `${ids.length} produit${ids.length > 1 ? "s" : ""} · estimation`;
  $("#sub").textContent = soustitre();
  const par = {}; ids.forEach(id => par[P[id].rayon] = (par[P[id].rayon] || 0) + 1);
  const rs = Object.keys(par).sort((a, b) => ordre(a) - ordre(b));
  $("#basket").innerHTML = rs.map(r => `<i style="width:${par[r] / ids.length * 100}%;background:${COL[r] || "#999"}"></i>`).join("");
  $("#legend").innerHTML = rs.map(r => `<span style="--c:${COL[r] || "#999"}">${esc(r)} ${par[r]}</span>`).join("");
  afficherComparaison(L);
  $("#catalogue").innerHTML = Object.values(P).map(p => `<option value="${esc(p.nom)}">`).join("");
  $("#foot").textContent = "La liste se remplit seule. Après chaque commande, appuie sur « J'ai passé la commande » : l'appli enregistre ce qui a été acheté, recalcule ce que vous achetez souvent et à quel rythme (sur les 4 derniers mois), puis prépare la liste suivante.";

  if (vue === "histo") return afficherHisto();
  if (vue === "panier") return afficherPanier();
  const { S, N } = stats(data);
  $("#recherche").hidden = vue !== "cherche";
  if (vue === "cherche") {
    const q = $("#q").value.trim();
    if (!q) { $("#list").innerHTML = `<div class="msg">Tape quelques lettres : « yaourt », « jambn », « lessive »… Les fautes et les mots partiels sont acceptés.</div>`; return; }
    const res = chercher(q);
    $("#list").innerHTML = res.length ? `<p class="note">${res.length} résultat${res.length > 1 ? "s" : ""}</p>` + res.slice(0, 60).map(id => ligne(id, L, S, N)).join("")
      : `<div class="msg">Aucun produit ne ressemble à « ${esc(q)} ». Tu peux l'ajouter avec le champ « Ajouter un produit ».</div>`;
    return;
  }
  const montres = vue === "liste" ? [...new Set([...ids, ...[...retires].filter(id => P[id])])] : Object.keys(P);
  if (!montres.length) { $("#list").innerHTML = `<div class="msg">La liste est vide. Importe une facture ou ajoute un produit.</div>`; return; }
  const g = {}; montres.forEach(id => (g[P[id].rayon] ??= []).push(id));
  $("#list").innerHTML = Object.keys(g).sort((a, b) => ordre(a) - ordre(b)).map(r => {
    const rows = g[r].sort((a, b) => (vue === "tout" ? (L[b] ? 1 : 0) - (L[a] ? 1 : 0) : 0) || (S[b]?.n || 0) - (S[a]?.n || 0) || P[a].nom.localeCompare(P[b].nom));
    return `<h2 style="--c:${COL[r] || "#999"}">${esc(r)} <small>${rows.length}</small></h2>` + rows.map(id => ligne(id, L, S, N)).join("");
  }).join("");
}
function ligne(id, L, S, N) {
      const P = data.produits, p = P[id], dans = !!L[id], s = S[id];
      const prix = Object.keys(MAGS()).map(m => prixDe(p, m) != null ? `${nomMag(m).split(" ")[0]} ${eur(prixDe(p, m))}` : "").filter(Boolean).join(" · ");
      const info = [prix, raisons[id] || (s ? `${s.n}/${N} commandes` : "ajouté à la main")].filter(Boolean).join(" · ");
      const rup = Object.entries(p.ruptures || {}).filter(([, d]) => d.length).map(([m, d]) => `déjà en rupture chez ${nomMag(m)} (${dateFr(d.at(-1))})`).join(", ");
      return `<div class="row${dans ? "" : " off"}" data-id="${esc(id)}">
        <input type="checkbox" ${dans ? "checked" : ""} aria-label="Dans la liste">
        <div class="n">${esc(p.nom)}<em>${esc(info)}</em>${rup ? `<em class="warn">${esc(rup)}</em>` : ""}</div>
        <div class="q"><button type="button" data-a="-" aria-label="Moins">−</button><b>${L[id] || p.qte || 1}</b><button type="button" data-a="+" aria-label="Plus">+</button></div>
      </div>`;
}

// ---------- Recherche approximative ----------
// Chaque mot tapé doit ressembler à un mot du produit (nom, noms en magasin, rayon) :
// début de mot, morceau de mot, ou une à deux fautes de frappe.
const mots = t => norm(t).replace(/[^a-z0-9]+/g, " ").split(" ").filter(w => w.length > 1 || /\d/.test(w));
function distance(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let pp = null, prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]; let min = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (pp && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) cur[j] = Math.min(cur[j], pp[j - 2] + 1); // lettres inversées
      min = Math.min(min, cur[j]);
    }
    if (min > max) return max + 1;
    pp = prev; prev = cur;
  }
  return prev[b.length];
}
function scoreMot(q, ws) {
  let best = 0;
  const tol = q.length >= 7 ? 2 : q.length >= 4 ? 1 : 0;
  for (const w of ws) {
    let s = 0;
    if (w === q) s = 10;
    else if (w.startsWith(q)) s = 8;
    else if (q.length >= 3 && w.includes(q)) s = 6;
    else if (tol) {
      const d = Math.min(distance(q, w, tol), q.length >= 5 && w.length > q.length ? distance(q, w.slice(0, q.length), tol) : tol + 1, q.endsWith("s") || q.endsWith("x") ? distance(q.slice(0, -1), w, tol) : tol + 1);
      if (d <= tol) s = 5 - d;
    }
    if (s > best) best = s;
  }
  return best;
}
function chercher(q) {
  const qs = mots(q); if (!qs.length) return [];
  const { S } = stats(data), res = [];
  for (const [id, p] of Object.entries(data.produits)) {
    const ws = [...new Set(mots([p.nom, ...Object.values(p.offres || {}).map(o => o.nom), ...(p.alias || []), p.rayon].join(" ")))];
    let tot = 0, trouves = 0;
    for (const w of qs) { const sc = scoreMot(w, ws); if (sc) { trouves++; tot += sc; } }
    if (trouves) res.push([id, trouves, tot + Math.min(3, S[id]?.n || 0) * 0.5 + (mots(p.nom)[0]?.startsWith(qs[0]) ? 3 : mots(p.nom).some(w => w.startsWith(qs[0])) ? 1 : 0)]);
  }
  // Tous les mots trouvés en priorité ; sinon les produits qui en ont le plus (au moins la moitié).
  const max = Math.max(0, ...res.map(r => r[1]));
  return res.filter(r => r[1] === max && max >= Math.ceil(qs.length / 2)).sort((a, b) => b[2] - a[2] || data.produits[a[0]].nom.localeCompare(data.produits[b[0]].nom)).map(r => r[0]);
}
$("#q").addEventListener("input", () => afficher());
// ---------- Mode « remplir le panier » ----------
let magPanier = null;
// Texte de recherche : le nom du produit chez ce magasin, sans le poids ni le conditionnement.
function termeRecherche(p, m) {
  let n = p.offres?.[m]?.nom || p.nom;
  n = n.replace(/, UNE MARQUE INTERMARCH[ÉE]/i, "").replace(/^LE CHOIX DU PRIMEUR - /i, "");
  n = n.split(",")[0].replace(/\s+-\s+[\d.,]+\s*(g|kg|ml|cl|l|L)\b.*$/i, "").replace(/\s+-\s+x?\d+.*$/i, "").replace(/\s+-\s+/g, " ");
  return n.trim().slice(0, 80);
}
function lienRecherche(m, terme) {
  const modele = cfg().rech[m];
  if (!modele) return null;
  const q = encodeURIComponent(terme);
  if (/lait/i.test(modele)) return modele.replace(/lait/i, q);
  return modele + (modele.includes("?") ? "&" : "") + q;
}
function afficherPanier() {
  const mags = Object.keys(MAGS()); magPanier ??= data.panier?.magasin || mags[0];
  const L = data.liste || {}, P = data.produits;
  const faits = new Set(data.panier?.magasin === magPanier ? data.panier.faits : []);
  const ids = Object.keys(L).filter(id => P[id]).sort((a, b) => ordre(P[a].rayon) - ordre(P[b].rayon) || P[a].nom.localeCompare(P[b].nom));
  const n = ids.filter(id => faits.has(id)).length;
  const sansLien = !cfg().rech[magPanier];
  $("#list").innerHTML = `<div class="panel">
      <div class="actions" style="margin-top:0">${mags.map(m => `<button type="button" data-mag="${esc(m)}" class="${m === magPanier ? "pri" : ""}">${esc(nomMag(m))}</button>`).join("")}</div>
      <p class="note">Appuie sur « Chercher » : la recherche s'ouvre chez ${esc(nomMag(magPanier))} et le nom est copié. Ajoute le produit au panier, reviens ici et coche-le. <b>${n} / ${ids.length}</b> faits.</p>
      ${sansLien ? `<p class="note warn">Adresse de recherche ${esc(nomMag(magPanier))} pas encore réglée : ouvre Plus… → Réglages. En attendant, le bouton copie juste le nom.</p>` : ""}
      <p class="note">Sur ordinateur, tu peux aussi demander à Claude « remplis le panier ${esc(nomMag(magPanier))} » : il lit cette liste directement.</p>
      ${n ? `<button type="button" id="btnPanierZero">Tout décocher</button>` : ""}
    </div>` + ids.map(id => {
      const p = P[id], t = termeRecherche(p, magPanier), url = lienRecherche(magPanier, t), fait = faits.has(id);
      const prix = prixDe(p, magPanier);
      return `<div class="row${fait ? " off" : ""}" data-pid="${esc(id)}">
        <input type="checkbox" ${fait ? "checked" : ""} aria-label="Ajouté au panier">
        <div class="n">${L[id] > 1 ? `<b>${L[id]} ×</b> ` : ""}${esc(p.nom)}<em>${prix != null ? esc(eur(prix)) + " · " : ""}recherche : ${esc(t)}</em></div>
        ${url ? `<a class="btn" href="${esc(url)}" target="_blank" rel="noopener" data-copie="${esc(t)}">Chercher</a>` : `<button type="button" data-copie="${esc(t)}">Copier</button>`}
      </div>`;
    }).join("");
}
$("#list").addEventListener("click", e => {
  const mb = e.target.closest("[data-mag]"); if (mb) { magPanier = mb.dataset.mag; return afficher(); }
  const c = e.target.closest("[data-copie]"); if (c) { navigator.clipboard?.writeText(c.dataset.copie).catch(() => {}); if (c.tagName === "BUTTON") toast("Copié : " + c.dataset.copie); }
  if (e.target.id === "btnPanierZero") modifier(d => { d.panier = { magasin: magPanier, faits: [] }; }, "Panier remis à zéro");
}, true);
function cocherPanier(id, on) {
  const m = magPanier;
  modifier(d => {
    if (d.panier?.magasin !== m) d.panier = { magasin: m, faits: [] };
    const f = new Set(d.panier.faits); if (on) f.add(id); else f.delete(id); d.panier.faits = [...f];
  }, "Panier en cours");
}

function afficherHisto() {
  const c = [...data.commandes].sort((a, b) => b.date.localeCompare(a.date));
  $("#list").innerHTML = c.length ? c.map(x => `<div class="histo"><b>${esc(dateFr(x.date))}</b><span>${esc(nomMag(x.magasin || "leclerc"))} · ${x.articles.length} produits</span><span>${x.total ? esc(eur(x.total)) : ""}</span></div>`).join("") : `<div class="msg">Aucune commande pour l'instant.</div>`;
}

$("#list").addEventListener("change", e => {
  const pr = e.target.closest("[data-pid]"); if (pr) return cocherPanier(pr.dataset.pid, e.target.checked);
  const r = e.target.closest(".row"); if (!r) return; const id = r.dataset.id, on = e.target.checked;
  const q = data.produits[id]?.qte || 1;
  if (on) retires.delete(id); else retires.add(id);
  modifier(d => { d.liste ??= {}; if (on) d.liste[id] = d.liste[id] || q; else delete d.liste[id]; }, on ? "Ajout à la liste" : "Retrait de la liste");
});
$("#list").addEventListener("click", e => {
  const b = e.target.closest("button[data-a]"); if (!b) return; const id = b.closest(".row").dataset.id;
  const delta = b.dataset.a === "+" ? 1 : -1;
  modifier(d => { d.liste ??= {}; const q = (d.liste[id] || 0) + delta; if (q <= 0) delete d.liste[id]; else d.liste[id] = q; }, "Quantité modifiée");
});
document.querySelectorAll(".tabs button").forEach(b => b.onclick = () => { vue = b.dataset.v; retires.clear(); document.querySelectorAll(".tabs button").forEach(x => x.setAttribute("aria-pressed", x === b)); afficher(); if (vue === "cherche") $("#q").focus(); });
$("#add").addEventListener("submit", e => {
  e.preventDefault(); const nom = $("#addName").value.trim(); if (!nom) return; $("#addName").value = "";
  let id = Object.keys(data.produits).find(k => norm(data.produits[k].nom) === norm(nom));
  modifier(d => {
    if (!id) { id = slug(nom) || "p" + Date.now(); while (d.produits[id] && norm(d.produits[id].nom) !== norm(nom)) id += "x"; d.produits[id] ??= { nom, rayon: "Divers", qte: 1, offres: {} }; }
    d.liste ??= {}; d.liste[id] = d.liste[id] || d.produits[id].qte || 1;
  }, "Ajout de " + nom);
  toast(nom + " ajouté");
});
$("#btnMenu").onclick = () => { const m = $("#menu"); m.hidden = !m.hidden; $("#btnMenu").setAttribute("aria-expanded", !m.hidden); };
function confirmer(btn, fn) {
  if (btn.dataset.c !== "1") { btn.dataset.l = btn.textContent; btn.dataset.c = "1"; btn.textContent = "Confirmer ?"; setTimeout(() => { if (btn.dataset.c === "1") { btn.dataset.c = ""; btn.textContent = btn.dataset.l; } }, 3500); return; }
  btn.dataset.c = ""; btn.textContent = btn.dataset.l; fn();
}
$("#btnRegen").onclick = e => confirmer(e.currentTarget, () => {
  const p = proposer(data); raisons = p.raisons;
  modifier(d => { d.liste = { ...p.liste }; d.listeAuto = aujourdhui(); }, "Liste reproposée"); toast("Liste automatique remise");
});
$("#btnPassee").onclick = () => {
  const pan = $("#passeePanel"); pan.hidden = !pan.hidden;
  $("#choixMagasin").innerHTML = Object.entries(MAGS()).map(([m, n]) => `<button class="pri" type="button" data-m="${esc(m)}">Chez ${esc(n)}</button>`).join("") + `<button type="button" data-m="">Annuler</button>`;
};
$("#choixMagasin").addEventListener("click", e => {
  const b = e.target.closest("button"); if (!b) return; $("#passeePanel").hidden = true; const m = b.dataset.m; if (!m) return;
  const L = data.liste || {}; const ids = Object.keys(L).filter(id => data.produits[id]); if (!ids.length) return toast("La liste est vide");
  const total = ids.reduce((s, id) => s + (prixDe(data.produits[id], m) ?? prixEstime(data.produits[id])) * L[id], 0);
  modifier(d => {
    d.commandes.push({ date: aujourdhui(), magasin: m, total: Math.round(total * 100) / 100, source: "manuel", articles: ids.map(id => ({ id, qte: L[id] })) });
    const p = proposer(d); d.liste = p.liste; d.listeAuto = aujourdhui(); d.panier = null;
  }, "Commande passée chez " + nomMag(m));
  raisons = proposer(data).raisons; retires.clear(); toast(`Commande ${nomMag(m)} enregistrée. Liste suivante prête.`);
});
function afficherComparaison(L) {
  const box = $("#compare"); const mags = Object.keys(MAGS());
  if (mags.length < 2 || !Object.keys(L).length) { box.hidden = true; return; }
  const c = comparer(data, L); box.hidden = false;
  if (!c.communs) { box.innerHTML = `<div class="note">Pas encore assez de prix connus pour comparer les magasins.</div>`; return; }
  const tri = [...c.res].sort((a, b) => a.comp - b.comp); const max = tri.at(-1).comp || 1;
  const ecart = tri.at(-1).comp - tri[0].comp;
  box.innerHTML = `<div class="verdict">${ecart < 1 ? "Prix équivalents" : `${esc(nomMag(tri[0].magasin))} moins cher d'environ ${esc(eur(ecart))}`}</div>
    <div class="note">Sur ${c.communs} produits de la liste dont on connaît le prix dans les deux magasins (derniers prix vus, hors promos).</div>` +
    c.res.map(r => `<div class="cmp${r.magasin === tri[0].magasin && ecart >= 1 ? " best" : ""}"><span>${esc(nomMag(r.magasin))}${r.inconnus ? ` <small class="note">· ${r.inconnus} sans prix connu</small>` : ""}${r.ruptures ? ` <small class="warn">· ${r.ruptures} déjà en rupture</small>` : ""}</span><b>${esc(eur(r.comp))}</b><div class="bar"><i style="width:${r.comp / max * 100}%"></i></div></div>`).join("");
}
$("#btnCopier").onclick = async () => {
  const L = data.liste || {}; const ids = Object.keys(L).filter(id => data.produits[id]).sort((a, b) => ordre(data.produits[a].rayon) - ordre(data.produits[b].rayon));
  let t = "", r = ""; ids.forEach(id => { const p = data.produits[id]; if (p.rayon !== r) { r = p.rayon; t += `\n${r}\n`; } t += `- ${L[id] > 1 ? L[id] + " × " : ""}${p.nom}\n`; });
  try { await navigator.clipboard.writeText(t.trim()); toast("Liste copiée"); } catch { toast("Copie impossible"); }
};

// ---------- Import de factures PDF ----------
let pdfjs = null;
$("#fFacture").addEventListener("change", async e => {
  const files = [...e.target.files]; e.target.value = ""; if (!files.length) return;
  toast("Lecture de la facture…");
  try {
    if (!pdfjs) { pdfjs = await import(PDFJS + "pdf.min.mjs"); pdfjs.GlobalWorkerOptions.workerSrc = PDFJS + "pdf.worker.min.mjs"; }
    const { lireFacture } = await import("./facture.js");
    const lues = []; for (const f of files) lues.push(await lireFacture(pdfjs, new Uint8Array(await f.arrayBuffer())));
    let res = [];
    modifier(d => { res = lues.map(f => ({ date: f.date, ...importerFacture(d, f) })); if (!d.liste) { d.liste = proposer(d).liste; d.listeAuto = aujourdhui(); } }, "Import de facture");
    raisons = proposer(data).raisons; afficher();
    toast(res.map(r => r.deja ? `${nomMag(r.magasin)} du ${dateFr(r.date)} : déjà importée` : `${nomMag(r.magasin)} du ${dateFr(r.date)} : ${r.articles} produits${r.nouveaux ? `, ${r.nouveaux} nouveaux` : ""}${r.ruptures ? `, ${r.ruptures} en rupture` : ""}`).join(" · ") + ". Prix mis à jour, nouvelle liste prête.");
  } catch (err) { toast(err.message || "Facture illisible"); }
});

// ---------- Photos du frigo et des placards ----------
async function reduire(f) {
  const bmp = await createImageBitmap(f); const k = Math.min(1, 1400 / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas"); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", 0.82).split(",")[1];
}
const SCHEMA = {
  type: "object", additionalProperties: false, required: ["manque", "enStock", "nouveaux"],
  properties: {
    manque: { type: "array", items: { type: "object", additionalProperties: false, required: ["id", "raison"], properties: { id: { type: "string" }, raison: { type: "string" } } } },
    enStock: { type: "array", items: { type: "object", additionalProperties: false, required: ["id", "raison"], properties: { id: { type: "string" }, raison: { type: "string" } } } },
    nouveaux: { type: "array", items: { type: "object", additionalProperties: false, required: ["nom", "rayon", "raison"], properties: { nom: { type: "string" }, rayon: { type: "string" }, raison: { type: "string" } } } },
  },
};
let sug = null;
$("#fPhotos").addEventListener("change", async e => {
  const files = [...e.target.files].slice(0, 5); e.target.value = ""; if (!files.length) return;
  const pan = $("#photoPanel"); pan.hidden = false;
  if (!cfg().cle) { pan.innerHTML = `<h3>Clé API manquante</h3><p class="note">Ajoute une clé API Anthropic dans les réglages pour analyser les photos.</p>`; return; }
  pan.innerHTML = `<h3>Analyse de ${files.length} photo${files.length > 1 ? "s" : ""}…</h3><p class="note">Environ 20 à 40 secondes.</p>`;
  try {
    const imgs = await Promise.all(files.map(reduire));
    const { default: Anthropic } = await import(SDK);
    const client = new Anthropic({ apiKey: cfg().cle, dangerouslyAllowBrowser: true });
    const L = data.liste || {};
    const cat = Object.entries(data.produits).map(([id, p]) => `${id} | ${p.nom} | ${p.rayon} | ${L[id] ? "dans la liste" : "pas dans la liste"}`).join("\n");
    const consigne = `Tu aides un foyer à préparer sa commande de courses en drive. Les photos montrent leur frigo, leurs placards ou leur congélateur. Voici le catalogue des produits qu'ils achètent (id | nom | rayon | état actuel) :

${cat}

Remplis :
- "manque" : produits du catalogue qui ne sont pas dans la liste et qui sont visiblement finis ou presque finis sur les photos, ou absents d'un endroit photographié où on s'attendrait à les voir.
- "enStock" : produits actuellement dans la liste dont il reste visiblement assez (paquet plein, plusieurs unités).
- "nouveaux" : produits presque finis visibles sur les photos qui ne sont pas au catalogue, avec un rayon parmi : ${RAYONS.map(r => r[0]).join(", ")}.
Raisons courtes en français, moins de 10 mots. Ne conclus rien sur ce qui n'est pas photographié : un produit de placard absent d'une photo de frigo ne manque pas. N'utilise que des id du catalogue.`;
    const rep = await client.beta.messages.create({
      model: "claude-opus-5-5", max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
      output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA } },
      messages: [{ role: "user", content: [...imgs.map(d => ({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: d } })), { type: "text", text: consigne }] }],
    });
    const cout = coutEuros(rep.usage || {});
    modifier(d => { d.api ??= {}; d.api.depense = (d.api.depense || 0) + cout; d.api.analyses = (d.api.analyses || 0) + 1; }, "Coût d'une analyse photo");
    const c = credit();
    const bilan = `<p class="note">Cette analyse a coûté environ ${euros(cout)}.` + (c ? ` Crédit restant estimé : ${euros(c.reste)}, soit environ ${c.photos} analyse${c.photos > 1 ? "s" : ""}.` : ` Indique le crédit mis sur la clé dans les réglages pour voir ce qu'il reste.`) + `</p>`;
    if (rep.stop_reason === "refusal") throw new Error("Claude a refusé d'analyser ces photos.");
    const txt = rep.content.filter(b => b.type === "text").map(b => b.text).join("");
    const r = JSON.parse(txt);
    const P = data.produits;
    sug = { manque: r.manque.filter(x => P[x.id] && !L[x.id]), enStock: r.enStock.filter(x => P[x.id] && L[x.id]), nouveaux: r.nouveaux.filter(x => x.nom) };
    const sec = (t, arr, k, lab) => arr.length ? `<h3>${t}</h3>` + arr.map((x, j) => `<label class="sug"><input type="checkbox" checked data-k="${k}" data-j="${j}"><span>${esc(lab(x))}<em>${esc(x.raison)}</em></span></label>`).join("") : "";
    const html = sec("À ajouter", sug.manque, "manque", x => P[x.id].nom) + sec("Encore en stock, à retirer", sug.enStock, "enStock", x => P[x.id].nom) + sec("Nouveaux produits repérés", sug.nouveaux, "nouveaux", x => x.nom);
    pan.innerHTML = html ? html + bilan + `<div class="actions"><button class="pri" id="btnAppliquer" type="button">Appliquer</button><button id="btnFermer" type="button">Ignorer</button></div>` : `<h3>Rien à changer d'après ces photos</h3>${bilan}<div class="actions"><button id="btnFermer" type="button">Fermer</button></div>`;
  } catch (err) {
    const m = err?.status === 401 ? "Clé API refusée. Vérifie-la dans les réglages." : /credit balance/i.test(err?.message || "") ? "Crédit épuisé sur la clé API. Recharge-le sur platform.claude.com (Facturation), puis indique le nouveau montant dans les réglages." : err?.status === 429 ? "Trop de demandes, réessaie dans une minute." : (err.message || "Erreur inconnue");
    pan.innerHTML = `<h3>Analyse impossible</h3><p class="note">${esc(m)}</p><div class="actions"><button id="btnFermer" type="button">Fermer</button></div>`;
  }
});
$("#photoPanel").addEventListener("click", e => {
  if (e.target.id === "btnFermer") { $("#photoPanel").hidden = true; sug = null; return; }
  if (e.target.id !== "btnAppliquer" || !sug) return;
  const choix = [...$("#photoPanel").querySelectorAll("input:checked")].map(c => sug[c.dataset.k][+c.dataset.j] && [c.dataset.k, sug[c.dataset.k][+c.dataset.j]]).filter(Boolean);
  modifier(d => {
    d.liste ??= {};
    for (const [k, x] of choix) {
      if (k === "manque") d.liste[x.id] = d.produits[x.id]?.qte || 1;
      else if (k === "enStock") delete d.liste[x.id];
      else { let id = slug(x.nom) || "p" + Date.now(); while (d.produits[id] && norm(d.produits[id].nom) !== norm(x.nom)) id += "x"; d.produits[id] ??= { nom: x.nom, rayon: COL[x.rayon] ? x.rayon : "Divers", qte: 1, offres: {} }; d.liste[id] = 1; }
    }
  }, "Liste ajustée d'après les photos");
  $("#photoPanel").hidden = true; sug = null; toast(choix.length + " changement" + (choix.length > 1 ? "s" : "") + " appliqué" + (choix.length > 1 ? "s" : ""));
});

// ---------- Réglages et démarrage ----------
function ouvrirReglages() {
  const c = cfg(); $("#rToken").value = c.token; $("#rRepo").value = c.repo; $("#rCle").value = c.cle; $("#rRechLeclerc").value = lire("rech_leclerc"); $("#rRechIntermarche").value = lire("rech_intermarche");
  const a = data?.api, cr = credit(); $("#rCredit").value = a?.budget || "";
  $("#infoCredit").textContent = cr ? `Dépensé depuis le dernier rechargement : ${euros(a.depense || 0)} en ${a.analyses || 0} analyse${a.analyses > 1 ? "s" : ""}. Reste environ ${euros(cr.reste)}.` : "";
  $("#vueListe").hidden = true; $("#vueReglages").hidden = false; $("#btnAnnuler").hidden = !c.token;
}
$("#btnReglages").onclick = ouvrirReglages;
$("#btnRecharge").onclick = () => {
  const b = parseFloat($("#rCredit").value.replace(",", "."));
  if (!data || !(b > 0)) return toast("Indique d'abord le montant mis sur la clé.");
  modifier(d => { d.api = { budget: b, depense: 0, analyses: 0, depuis: aujourdhui() }; }, "Crédit de la clé API rechargé");
  $("#infoCredit").textContent = `Compteur remis à zéro : ${euros(b)} disponibles.`;
};
$("#btnAnnuler").onclick = () => { $("#vueReglages").hidden = true; $("#vueListe").hidden = false; };
$("#formReglages").addEventListener("submit", e => {
  e.preventDefault();
  ecrire("gh_token", $("#rToken").value.trim()); ecrire("gh_repo", $("#rRepo").value.trim()); ecrire("anthropic_key", $("#rCle").value.trim()); ecrire("rech_leclerc", $("#rRechLeclerc").value.trim()); ecrire("rech_intermarche", $("#rRechIntermarche").value.trim());
  const b = parseFloat($("#rCredit").value.replace(",", "."));
  if (data && b > 0 && b !== data.api?.budget) modifier(d => { d.api = { budget: b, depense: 0, analyses: 0, depuis: aujourdhui() }; }, "Crédit de la clé API");
  demarrer();
});
async function demarrer() {
  if (!cfg().token) { $("#sub").textContent = "Première ouverture : configure l'appli"; return ouvrirReglages(); }
  $("#vueReglages").hidden = true;
  try { await charger(); } catch (e) { toast(e.message); $("#sub").textContent = e.message; return ouvrirReglages(); }
  assurerListe(); $("#vueListe").hidden = false; afficher();
}
demarrer();
