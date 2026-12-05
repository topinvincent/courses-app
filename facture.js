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
    ["BEBE", 10], ["HYGIENE", 11], ["BEAUTE", 11], ["ENTRETIEN", 12], ["NETTOYAGE", 12], ["ANIMAL", 13]];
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
    return out.replace(/\s+$/, "");
  });
}

export async function lireFacture(pdfjs, data) {
  const doc = await pdfjs.getDocument({ data }).promise;
  const all = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    all.push(...lignes((await page.getTextContent()).items));
  }
  return analyserLignes(all);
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
