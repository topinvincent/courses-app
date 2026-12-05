// Logique pure : statistiques d'achat, liste proposée automatiquement, import de facture.
import { slug } from "./facture.js";

const J = 86400000;
const jours = (a, b) => Math.round((new Date(b) - new Date(a)) / J);
export const aujourdhui = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
export const norm = s => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

// Pour chaque produit : nombre d'achats, dernier achat, intervalle moyen, quantité habituelle.
export function stats(data) {
  const cmds = [...data.commandes].sort((a, b) => a.date.localeCompare(b.date));
  const N = cmds.length;
  const rythme = N > 1 ? jours(cmds[0].date, cmds[N - 1].date) / (N - 1) : 10;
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
  return { S, N, rythme, derniere: cmds.at(-1)?.date ?? null };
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

// Ajoute une facture lue (voir facture.js) aux données. Renvoie le nombre de nouveaux produits.
export function importerFacture(data, f) {
  if (data.commandes.some(c => (f.commande && c.commande === f.commande) || (c.date === f.date && c.source === "facture")))
    return { deja: true };
  const parNom = Object.fromEntries(Object.entries(data.produits).map(([id, p]) => [norm(p.nom), id]));
  let nouveaux = 0; const articles = []; let total = 0;
  for (const a of f.articles) {
    let id = parNom[norm(a.nom)];
    if (!id) {
      id = slug(a.nom) || "p" + Date.now(); while (data.produits[id]) id += "x";
      data.produits[id] = { nom: a.nom, rayon: a.rayon, prix: a.prix, qte: a.qte }; parNom[norm(a.nom)] = id; nouveaux++;
    } else data.produits[id].prix = a.prix;
    const ex = articles.find(x => x.id === id);
    if (ex) ex.qte += a.qte; else articles.push({ id, qte: a.qte });
    total += a.prix * a.qte;
  }
  // Une commande enregistrée à la main le même jour est remplacée par la vraie facture.
  data.commandes = data.commandes.filter(c => !(c.date === f.date && c.source === "manuel"));
  data.commandes.push({ date: f.date, commande: f.commande, total: Math.round(total * 100) / 100, source: "facture", articles });
  data.liste = null;
  return { nouveaux, articles: articles.length };
}
