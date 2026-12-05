// Logique pure : statistiques d'achat, liste proposée automatiquement, import de facture.
import { slug } from "./facture.js";

const J = 86400000;
const jours = (a, b) => Math.round((new Date(b) - new Date(a)) / J);
export const aujourdhui = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
export const norm = s => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

// Pour chaque produit : nombre d'achats, dernier achat, intervalle moyen, quantité habituelle.
// Seules les commandes des 4 derniers mois comptent, pour suivre les habitudes actuelles.
export const FENETRE = 120;
export function stats(data) {
  const toutes = [...data.commandes].sort((a, b) => a.date.localeCompare(b.date));
  const fin = toutes.at(-1)?.date;
  const cmds = fin ? toutes.filter(c => jours(c.date, fin) <= FENETRE) : [];
  const N = cmds.length;
  const ecarts = cmds.slice(1).map((c, i) => jours(cmds[i].date, c.date)).filter(e => e > 0).sort((a, b) => a - b);
  const rythme = ecarts.length ? ecarts[Math.floor(ecarts.length / 2)] : 10;
  const S = {};
  for (const c of cmds) for (const a of c.articles) {
    const s = S[a.id] ??= { n: 0, dates: [], qtes: [] };
    if (s.dates.at(-1) !== c.date) { s.n++; s.dates.push(c.date); }
    s.qtes.push(a.qte);
  }
  for (const s of Object.values(S)) {
    s.dernier = s.dates.at(-1);
    s.intervalle = s.n > 1 ? jours(s.dates[0], s.dernier) / (s.n - 1) : null;
    const q = [...s.qtes].sort((a, b) => a - b); s.qte = q[Math.floor(q.length / 2)];
    s.freq = s.n / N;
  }
  return { S, N, rythme, derniere: fin ?? null, total: toutes.length };
}

// Prix connu d'un produit dans un magasin (dernier prix vu sur une facture).
export const prixDe = (p, m) => p?.offres?.[m]?.prix ?? null;

// Compare le coût de la liste entre magasins, sur les produits dont le prix est connu partout.
export function comparer(data, liste = data.liste || {}) {
  const mags = Object.keys(data.magasins || { leclerc: 1 });
  const ids = Object.keys(liste).filter(id => data.produits[id]);
  const communs = ids.filter(id => mags.every(m => prixDe(data.produits[id], m) != null));
  const res = mags.map(m => {
    const tout = ids.reduce((s, id) => s + (prixDe(data.produits[id], m) ?? 0) * liste[id], 0);
    const comp = communs.reduce((s, id) => s + prixDe(data.produits[id], m) * liste[id], 0);
    const inconnus = ids.filter(id => prixDe(data.produits[id], m) == null).length;
    const ruptures = ids.filter(id => (data.produits[id].ruptures?.[m] || []).length).length;
    return { magasin: m, tout, comp, inconnus, ruptures };
  });
  return { res, communs: communs.length, total: ids.length };
}

// Liste proposée : produits achetés au moins une commande sur deux, ou dont le rythme d'achat
// dit qu'ils seront épuisés d'ici la prochaine commande.
export function proposer(data, jour = aujourdhui()) {
  const { S, N, rythme } = stats(data);
  const liste = {}, raisons = {};
  if (!N) return { liste, raisons };
  for (const [id, s] of Object.entries(S)) {
    if (!data.produits[id] || data.produits[id].jamais) continue;
    const ecart = jours(s.dernier, jour);
    let r = null;
    if (s.freq >= 0.75 && s.n >= 2) r = "à chaque commande";
    else if (s.freq >= 0.5 && s.n >= 2) r = `${s.n} commandes sur ${N}`;
    else if (s.intervalle && ecart + rythme / 2 >= s.intervalle) r = `environ tous les ${Math.round(s.intervalle)} jours`;
    if (r) { liste[id] = s.qte || 1; raisons[id] = r; }
  }
  return { liste, raisons };
}

// Ajoute une facture lue (voir facture.js, Leclerc ou Intermarché) aux données.
export function importerFacture(data, f) {
  const m = f.magasin || "leclerc";
  if (data.commandes.some(c => (f.commande && c.commande === f.commande) || (c.date === f.date && c.source === "facture" && (c.magasin || "leclerc") === m)))
    return { deja: true, magasin: m };
  const parNom = {};
  for (const [id, p] of Object.entries(data.produits)) { parNom[norm(p.nom)] = id; for (const o of Object.values(p.offres || {})) parNom[norm(o.nom)] = id; for (const n of p.alias || []) parNom[norm(n)] = id; }
  let nouveaux = 0, ruptures = 0; const articles = []; let total = 0;
  for (const a of f.articles) {
    let id = parNom[norm(a.nom)];
    if (!id) {
      id = slug(a.nom) || "p" + Date.now(); while (data.produits[id]) id += "x";
      data.produits[id] = { nom: a.nom, rayon: a.rayon, qte: Math.max(1, a.qte || a.commande || 1), offres: {} }; parNom[norm(a.nom)] = id; nouveaux++;
    }
    const p = data.produits[id];
    const ancien = p.offres?.[m]?.nom;
    if (ancien && norm(ancien) !== norm(a.nom) && !(p.alias || []).includes(ancien)) (p.alias ??= []).push(ancien);
    (p.offres ??= {})[m] = { nom: a.nom, prix: a.prix, maj: f.date };
    if (a.rupture) { ((p.ruptures ??= {})[m] ??= []).push(f.date); ruptures++; }
    if (!a.qte) continue;
    const ex = articles.find(x => x.id === id);
    if (ex) ex.qte += a.qte; else articles.push({ id, qte: a.qte });
    total += a.prix * a.qte;
  }
  // Une commande enregistrée avec le bouton le même jour, dans le même magasin, est remplacée par la vraie facture.
  data.commandes = data.commandes.filter(c => !(c.date === f.date && c.source === "manuel" && (c.magasin || "leclerc") === m));
  data.commandes.push({ date: f.date, commande: f.commande, total: Math.round(total * 100) / 100, source: "facture", magasin: m, articles });
  data.liste = null;
  return { magasin: m, nouveaux, ruptures, articles: articles.length };
}
