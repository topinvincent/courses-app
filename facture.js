// Lecture d'une facture Leclerc Drive (PDF) : date, articles, quantités, prix.
// pdfjs est passé en paramètre pour fonctionner dans le navigateur comme dans Node (tests).

export const RAYONS = [
  ["Fruits & légumes", "#3f9d4a"], ["Viandes & poissons", "#c0392b"], ["Charcuterie & traiteur", "#e17a8a"],
  ["Laitier & œufs", "#e8b923"], ["Pains & pâtisseries", "#b7793a"], ["Épicerie salée", "#d2691e"],
  ["Épicerie sucrée", "#8e5aa8"], ["Surgelés", "#3a8fd0"], ["Boissons", "#2bb3a3"], ["Saveurs du monde", "#a0522d"],
  ["Bébé", "#f08cb0"], ["Hygiène & beauté", "#7d8bd6"], ["Entretien & nettoyage", "#5b7083"], ["Animalerie", "#8a8f4a"],
  ["Divers", "#999999"],
];

export function rayonDe(cat) {
  const c = cat.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();
  const t = [["FRUITS", 0], ["VIANDE", 1], ["POISSON", 1], ["CHARCUTERIE", 2], ["TRAITEUR", 2], ["LAITIER", 3], ["OEUF", 3],
    ["PAIN", 4], ["EPICERIE SAL", 5], ["EPICERIE SUC", 6], ["SURGEL", 7], ["BOISSON", 8], ["SAVEURS", 9], ["MONDE", 9],
    ["BEBE", 10], ["HYGIENE", 11], ["BEAUTE", 11], ["ENTRETIEN", 12], ["NETTOYAGE", 12], ["ANIMAL", 13],
    ["COMPOTE", 6], ["BONNE MAMAN", 6], ["BISCUIT", 6], ["CHOCOLAT", 6], ["PRIMEUR", 0], ["JAMBON", 2], ["SAUCISSON", 2], ["SALADE", 2], ["POULET", 1], ["BOEUF", 1], ["FROMAGE", 3], ["CAMEMBERT", 3], ["YAOURT", 3], ["QUIES", 11], ["DOUCHE", 11], ["VIN ", 8], ["BIERE", 8]];
  for (const [k, i] of t) if (c.includes(k)) return RAYONS[i][0];
  return "Divers";
}

export function slug(s) {
  return s.normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^\x00-\x7f]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
}

// Reconstitue les lignes de texte d'une page à partir des fragments positionnés.
function lignes(items) {
  const rows = [];
  for (const it of items) {
    if (!it.str || !it.str.trim()) continue;
    const y = it.transform[5], x = it.transform[4];
    let r = rows.find(r => Math.abs(r.y - y) < 2.5);
    if (!r) rows.push(r = { y, parts: [] });
    r.parts.push({ x, w: it.width, s: it.str });
  }
  rows.sort((a, b) => b.y - a.y);
  return rows.map(r => {
    r.parts.sort((a, b) => a.x - b.x);
    let out = "", end = null;
    for (const p of r.parts) {
      if (end !== null) out += p.x - end > 6 ? "   " : (p.x - end > 0.8 ? " " : "");
      out += p.s; end = p.x + p.w;
    }
    const t = out.replace(/\s+$/, "");
    return Object.assign(new String(t), { x: r.parts[0].x });
  });
}

export async function lireFacture(pdfjs, data) {
  const doc = await pdfjs.getDocument({ data }).promise;
  const all = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    all.push(...lignes((await page.getTextContent()).items));
  }
  const txt = all.join("\n");
  if (/INTERMARCH/i.test(txt) && /Quantité/.test(txt)) return analyserIntermarche(all);
  return { magasin: "leclerc", ...analyserLignes(all.map(String)) };
}

// Facture Intermarché drive : quantités commandée / livrée ; livrée 0 = rupture.
const nombre = s => parseFloat(s.replace(",", ".").replace(/kg|g/, ""));
export function analyserIntermarche(rows) {
  const txt = rows.join("\n");
  const m = txt.match(/Date de la commande\s*:\s*(\d\d)\/(\d\d)\/(\d{4})/) || txt.match(/Date de facturation\s*:\s*(\d\d)\/(\d\d)\/(\d{4})/);
  if (!m) throw new Error("Date de commande introuvable dans cette facture Intermarché.");
  const date = `${m[3]}-${m[2]}-${m[1]}`;
  const cmd = (txt.match(/COMMANDE N°\s*(\d+)/i) || [])[1] || null;
  const Q = "([\\d,]+(?:kg|g)?)";
  const ligne = new RegExp(`^(?:(.*?)\\s+)?${Q}\\s+${Q}\\s+(?:[\\d,]+ %\\s+)?([\\d,]+) €\\s+([\\d,]+) €\\s+(-?[\\d,]+) €$`);
  const articles = []; let cat = null, enAttente = "", dernier = null, sansNom = null;
  for (const r of rows) {
    const t = String(r).trim().replace(/\s+[\d,]+ %$/, "");
    const h = t.match(/^([A-ZÉÈÊËÀÂÎÏÔÙÛÜÇŒ ,'’\-]+) \((\d+)\)$/);
    if (h) { cat = h[1].trim(); dernier = null; continue; }
    const a = t.match(ligne);
    if (a && cat) {
      const poids = /kg|g/.test(a[2]) || /kg|g/.test(a[3]);
      const qc = poids ? 1 : nombre(a[2]), ql = poids ? (nombre(a[3]) > 0 ? 1 : 0) : nombre(a[3]);
      const art = { nom: (a[1] || "").trim(), qc, ql, prix: nombre(a[5]), total: nombre(a[6]), cat };
      if (!art.nom) { art.nom = enAttente; enAttente = ""; }   // produit de remplacement : nom sur la ligne d'avant
      articles.push(art); dernier = art; sansNom = art.nom ? null : art; continue;
    }
    if (r.x > 30 && r.x < 80 && !/€/.test(t)) {                // nom décalé d'un produit de remplacement
      if (sansNom) { sansNom.nom = (sansNom.nom + " " + t).trim(); dernier = sansNom; }
      else enAttente = (enAttente + " " + t).trim();
      continue;
    }
    if (/^(Origine|\[|[A-Z]{3,} de |\*|Page |Nom commercial|RSC )/.test(t)) { dernier = null; continue; }
    if (dernier && r.x < 30 && /^[a-zàâéèêîôûç\d(]/.test(t) && !/€/.test(t) && t.length < 90) dernier.nom += " " + t;
  }
  const res = articles.map(x => {
    const nom = x.nom.replace(/\s+/g, " ").trim();
    let qte = x.ql, prix = x.prix;
    if (/les 12 briquettes/i.test(nom)) { qte *= 2; prix = Math.round(prix / 2 * 100) / 100; }
    return { nom, qte, commande: x.qc, prix, rayon: rayonDe(x.cat === "PROMOTIONS" || x.cat === "AUTRES" ? nom : x.cat), rupture: x.qc > 0 && x.ql === 0 };
  });
  if (!res.length) throw new Error("Aucun article reconnu dans cette facture Intermarché.");
  return { magasin: "intermarche", date, commande: cmd, articles: res };
}

export function analyserLignes(all) {
  const txt = all.join("\n");
  const m = txt.match(/Ticket\s+(\d\d)\/(\d\d)\/(\d{4})/) || txt.match(/du\s+(\d\d)\/(\d\d)\/(\d{4})/);
  if (!m) throw new Error("Date de commande introuvable : est-ce bien une facture Leclerc Drive ?");
  const date = `${m[3]}-${m[2]}-${m[1]}`;
  const cmd = (txt.match(/Commande\s+n°\s*(\d+)/) || [])[1] || null;
  let cat = null; const articles = [];
  for (const raw of all) {
    const l = raw.trim();
    const h = l.match(/^([A-ZÉÈÊËÀÂÎÏÔÙÛÜÇŒ ,&'\-]+?)\s*\((\d+) produits?\)$/);
    if (h && !/^FACTURE/i.test(l)) { cat = h[1].trim(); continue; }
    const a = l.match(/^(.+?)\s{2,}(\d+)\s+(\d+[.,]\d+)\s+(\d+[.,]\d+)\s+(-?\d+[.,]\d+)$/);
    if (a && cat) {
      const qte = +a[2], total = +a[5].replace(",", ".");
      articles.push({ nom: a[1].trim().replace(/\s+/g, " "), qte, prix: Math.round(total / qte * 100) / 100, rayon: rayonDe(cat) });
    }
  }
  if (!articles.length) throw new Error("Aucun article reconnu dans ce PDF.");
  return { date, commande: cmd, articles };
}
