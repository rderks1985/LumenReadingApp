// Builds samples/the-salt-road.epub — a short original test book (EPUB 3)
// used to try import, reading, Ask and citations. Run: node scripts/make-sample-epub.mjs
import { writeFileSync, mkdirSync } from "node:fs";
import { crc32, deflateRawSync } from "node:zlib";

const chapters = [
  ["The House at Edrine", [
    "Isolde Marr had lived her whole life in the house at Edrine, where the wind came off the hills smelling of heather and woodsmoke. Her mother kept the salt accounts for the valley, and Isolde had learned to read ledgers before she could read stories.",
    "The letter arrived on a grey morning in autumn. It was sealed with the mark of the salt guild, a ring of three waves, and it was addressed to her mother, who had been dead for a month.",
    "Isolde did not open it. She knew the hand that had written it, a narrow, slanted hand she had seen on a hundred invoices, and she knew that whatever it said would change the shape of her life.",
    "Instead she packed a bag, folded the letter against her ribs, and set out for the coast, where the salt was made and where she meant to find the person who had sent it.",
  ]],
  ["The Road from Edrine", [
    "On the second day the road climbed out of the valley and ran along a ridge above the sea. At a crossroads stood a tall stone lighthouse that had not been lit in years.",
    "The keeper was a lean man named Corwin Hale, with weathered hands and a careful way of looking at people. He studied the guild mark on her letter a long moment, then set down his lamp. “I’ll take you as far as the water,” he said.",
    "He spoke little, and watched the horizon the way other men watched a door. Isolde found she did not mind his silences. They were restful, like the sound of rain on a roof.",
    "That night they camped below the lighthouse. Corwin told her that the salt buyers came to Portbrae once a year, at the turning of the autumn moon, and that the merchants always waited for them.",
  ]],
  ["Saltmarsh", [
    "They crossed the saltmarsh in fog. Corwin led, testing the ground with a long staff, and Isolde followed in his footsteps exactly, as he had told her to.",
    "Halfway across they met a woman cutting reeds, who said her name was Mera and that she had a brother who once kept a lighthouse. Corwin did not answer her, and Isolde noticed that his hands had gone very still.",
    "When the fog lifted they could see the sea at last, flat and silver, and the low grey roofs of Portbrae along the shore.",
  ]],
  ["The Harbour", [
    "The tide had drawn back from Portbrae by the time they came down to the water, leaving the flats glazed and silver under a sky that could not decide on rain.",
    "“They moved the salt before the moon turned,” Corwin said at last. “A week early. No one moves the salt early unless they mean to be gone when the buyers come.”",
    "The sheds stood open to the weather. A ledger lay on a cask near the last door, swollen with damp, its final page torn clean away.",
    "“Then we follow the salt,” Isolde said, and for the first time since Edrine Corwin looked almost glad of her.",
  ]],
  ["What the Tide Keeps", [
    "Far up the coast, in a cove that appeared on no chart, the missing salt sat stacked in a cave above the high-water mark. The person who had written the letter was waiting there.",
    "It was Isolde’s mother, alive after all, who had staged her own death to escape the guild.",
  ]],
];

const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
const xhtml = (title, paras) => `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html><html xmlns="http://www.w3.org/1999/xhtml"><head><title>${esc(title)}</title></head>
<body><h1>${esc(title)}</h1>${paras.map((p) => `<p>${esc(p)}</p>`).join("\n")}</body></html>`;

const files = [
  ["mimetype", "application/epub+zip", true],
  ["META-INF/container.xml", `<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`],
  ["OEBPS/content.opf", `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">lumen-sample-salt-road</dc:identifier><dc:title>The Salt Road</dc:title><dc:creator>Lumen Sample</dc:creator><dc:language>en</dc:language><meta property="dcterms:modified">2026-12-22T00:00:00Z</meta></metadata>
<manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
${chapters.map((_, i) => `<item id="c${i + 1}" href="ch${i + 1}.xhtml" media-type="application/xhtml+xml"/>`).join("\n")}</manifest>
<spine>${chapters.map((_, i) => `<itemref idref="c${i + 1}"/>`).join("")}</spine></package>`],
  ["OEBPS/nav.xhtml", `<?xml version="1.0" encoding="utf-8"?><!DOCTYPE html><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>Contents</title></head><body><nav epub:type="toc"><ol>
${chapters.map(([t], i) => `<li><a href="ch${i + 1}.xhtml">${i + 1}. ${esc(t)}</a></li>`).join("\n")}</ol></nav></body></html>`],
  ...chapters.map(([t, p], i) => [`OEBPS/ch${i + 1}.xhtml`, xhtml(`${i + 1}. ${t}`, p)]),
];

// minimal zip writer (mimetype stored, the rest deflated)
const parts = [], central = [];
let offset = 0;
for (const [name, content, store] of files) {
  const data = Buffer.from(content, "utf8");
  const body = store ? data : deflateRawSync(data);
  const nameBuf = Buffer.from(name);
  const crc = crc32(data);
  const h = Buffer.alloc(30);
  h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0, 6); h.writeUInt16LE(store ? 0 : 8, 8);
  h.writeUInt32LE(0, 10); h.writeUInt32LE(crc, 14); h.writeUInt32LE(body.length, 18); h.writeUInt32LE(data.length, 22);
  h.writeUInt16LE(nameBuf.length, 26); h.writeUInt16LE(0, 28);
  parts.push(h, nameBuf, body);
  const c = Buffer.alloc(46);
  c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0, 8); c.writeUInt16LE(store ? 0 : 8, 10);
  c.writeUInt32LE(0, 12); c.writeUInt32LE(crc, 16); c.writeUInt32LE(body.length, 20); c.writeUInt32LE(data.length, 24);
  c.writeUInt16LE(nameBuf.length, 28); c.writeUInt32LE(offset, 42);
  central.push(c, nameBuf);
  offset += h.length + nameBuf.length + body.length;
}
const cd = Buffer.concat(central);
const end = Buffer.alloc(22);
end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
mkdirSync("samples", { recursive: true });
writeFileSync("samples/the-salt-road.epub", Buffer.concat([...parts, cd, end]));
console.log("wrote samples/the-salt-road.epub");
