// Actualiza el catálogo ShopEliu con los productos DISPONIBLES del importador.
// Uso (desde la carpeta ShopEliu):  node catalogo/actualizar.mjs
// Saca: nombre, descripción, categoría, fotos y stock. Calcula TUS precios con la regla de la hoja Configuracion.
// Las fotos se bajan a catalogo/img para que el catálogo no muestre de dónde vienen.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = path.dirname(fileURLToPath(import.meta.url));
// El link del importador NO va escrito aquí (el código es público): en GitHub es el secreto IMPORTADOR_URL; en la PC, el archivo catalogo/.importador
const API = process.env.IMPORTADOR_URL || (await fs.readFile(path.join(DIR, '.importador'), 'utf8')).trim();
const FOTOS_POR_PRODUCTO = 4;

const CATEGORIAS = {
  'cat-1790438344618-3j7d6mdhz': 'Navidad', 'cat-1790438344618-84x2mg00l': 'Tachos', 'cat-1790438344618-9ulu2goie': 'Electrohogar',
  'cat-1790438344618-9uq16bcqz': 'Baño', 'cat-1790438344618-a1nfvkzj9': 'Herramientas y jardín', 'cat-1790438344618-bg8mu4v42': 'Tecnología',
  'cat-1790438344618-csn61uoo8': 'Termos y tomatodos', 'cat-1790438344618-rfl30q1ya': 'Muebles y organización',
  'cat-1790438344618-v3v7h86d4': 'Belleza y accesorios', 'cat-1790438344618-vqzznue4t': 'Cocina', 'cat-1790438344618-w6lenvodo': 'Salud y cuidado personal',
  'cat-1790438344618-xu9oaa4n6': 'Autos', 'cat-1790438344618-xxuzcxtp4': 'Bebés y niños', 'cat-1791099184499-tzj7pi7l8': 'Ventiladores',
  'cat-1793234391156-k6paj1gw2': 'Juguetes', 'cat-1791909989422-1nubio6g8': 'Iluminación',
};
// Si el importador crea una categoría nueva (no está arriba), se adivina por el nombre del producto para que caiga en su temporada.
const ADIVINAR = [
  [/navide|navidad|papa noel|grinch/, 'Navidad'], [/ventilador|abanico|piscina|playa/, 'Ventiladores'], [/termo|tomatodo/, 'Termos y tomatodos'],
  [/juguete|munec|peluche|carrito/, 'Juguetes'], [/olla|sarten|cuchar|taper|cocina|licuadora/, 'Cocina'], [/foco|lampara|luces|led/, 'Iluminación'],
  [/mochila|lonchera|cartuchera|escolar|colegio/, 'Escolar'], [/valentin|corazon/, 'San Valentín'], [/halloween|calabaza|disfraz/, 'Halloween'],
];
const nuevasCategorias = new Set();
function categoriaDe(p) {
  if (CATEGORIAS[p.category]) return CATEGORIAS[p.category];
  nuevasCategorias.add(p.category);
  const n = (p.name || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const g = ADIVINAR.find(([re]) => re.test(n));
  return g ? g[1] : 'Otros';
}

// Regla de la hoja Configuracion (Precios_Tienda.xlsx): mayor = costo + 10; unidad = costo + 17.50 / 18 / 18 / 24 según rango; redondeo hacia arriba al medio sol.
const medio = (x) => Math.ceil(Math.round(x * 100) / 50) / 2;
function precios(costo) {
  const sumaUnidad = costo <= 10 ? 17.5 : costo <= 50 ? 18 : 24;
  return { mayor: medio(costo + 10), unidad: medio(costo + sumaUnidad) };
}

const limpiarDescripcion = (d) => (d || '')
  .split('\n').map((l) => l.trim())
  .filter((l) => l && !/s\/\s*\d|precio|mayor|docena|stock|whats|wsp|import/i.test(l))
  .map((l) => l.replace(/^[^\p{L}\p{N}]+/u, '').trim())
  .filter(Boolean);

async function bajar(url, archivo) {
  const destino = path.join(DIR, 'img', archivo);
  try { await fs.access(destino); return true; } catch {}
  const r = await fetch(url);
  if (!r.ok) return false;
  await fs.writeFile(destino, Buffer.from(await r.arrayBuffer()));
  return true;
}

const datos = await (await fetch(API)).json();
await fs.mkdir(path.join(DIR, 'img'), { recursive: true });
const salida = [];
for (const p of datos.productos) {
  if (p.catalogHidePrice || p.catalogComingSoon) continue;
  const conStock = (p.variants || []).filter((v) => (v.stock ?? 0) > 0);
  const stock = p.hasVariants ? conStock.reduce((a, v) => a + v.stock, 0) : (p.stock ?? 0);
  if (stock <= 0) continue;
  const costo = p.hasVariants ? Math.max(...conStock.map((v) => v.price ?? p.price ?? 0)) : p.price;
  if (!costo) continue;
  const urls = [...new Set(p.imageUrls?.length ? p.imageUrls : [p.imageUrl])].filter(Boolean).slice(0, FOTOS_POR_PRODUCTO);
  const fotos = [];
  for (let i = 0; i < urls.length; i++) {
    const nombre = `${p.id}-${i}.webp`;
    if (await bajar(urls[i], nombre)) fotos.push(`img/${nombre}`);
  }
  if (!fotos.length) continue;
  salida.push({
    id: p.id,
    nombre: p.name.replace(/\s+/g, ' ').trim(),
    categoria: categoriaDe(p),
    detalles: limpiarDescripcion(p.description),
    colores: p.hasVariants ? conStock.map((v) => Object.values(v.attributes || {}).join(' ')).filter(Boolean) : [],
    pocas: stock <= 5,
    fotos,
    costo,
    ...precios(costo),
    nuevo: Date.now() - new Date(p.createdAt).getTime() < 15 * 864e5,
    fecha: (p.createdAt || '').slice(0, 10),
  });
}
salida.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));

// El catálogo público NO lleva el costo. El costo queda solo en costos.json (local, no se publica).
await fs.writeFile(path.join(DIR, 'costos.json'), JSON.stringify(salida.map(({ nombre, costo, mayor, unidad }) => ({ nombre, costo, mayor, unidad })), null, 1));
const publico = salida.map(({ costo, ...resto }) => resto);
const hoy = new Date().toLocaleString('es-PE', { day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'America/Lima' });
await fs.writeFile(path.join(DIR, 'productos.js'), `window.ACTUALIZADO=${JSON.stringify(hoy)};\nwindow.ACTUALIZADO_ISO=${JSON.stringify(new Date().toISOString())};\nwindow.PRODUCTOS=${JSON.stringify(publico)};\n`);
const usadas = new Set(publico.flatMap((p) => p.fotos.map((f) => path.basename(f))));
for (const f of await fs.readdir(path.join(DIR, 'img'))) if (!usadas.has(f)) await fs.unlink(path.join(DIR, 'img', f));
console.log(`Listo: ${publico.length} productos disponibles, ${usadas.size} fotos. Actualizado: ${hoy}`);
const porCat = {}; for (const p of publico) porCat[p.categoria] = (porCat[p.categoria] || 0) + 1;
console.log(porCat);
if (nuevasCategorias.size) console.log('Ojo: el importador tiene categorías nuevas (se adivinaron por el nombre):', [...nuevasCategorias].join(', '));
