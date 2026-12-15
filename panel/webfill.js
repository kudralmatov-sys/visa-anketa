// Заполнение оригинальной анкеты Word прямо в браузере (порт core/fill.py).
// Без библиотек: ZIP читается/пишется вручную, сжатие — встроенный CompressionStream.
// Правки в document.xml точечные, по смещениям — как в fill.py, остальное байт в байт.
"use strict";

const WF = (() => {
  const TEMPLATE_SHA256 = "d2c145180f43a1efbe36db3625d72e8253cef0971ad84984ccd10c13aeb681b3";
  const CHECKED = "\u2612";

  const TEXT_FIELDS = {
    surname: [[0, 0, 0, 0], "para"], surname_at_birth: [[0, 1, 0, 1], "para"], given_names: [[0, 2, 0, 0], "para"],
    birth_date: [[0, 3, 0, 1], "para"], birth_place: [[0, 3, 1, 0], "para"], birth_country: [[0, 3, 1, 1], "para"],
    nationality: [[0, 3, 2, 0], "para"], nationality_at_birth: [[0, 3, 2, 1], "para"], other_nationalities: [[0, 3, 2, 2], "para"],
    civil_status_other: [[0, 4, 1, 8], "inline"], guardian: [[0, 5, 0, 1], "inline"], national_id: [[0, 6, 0, 1], "inline"],
    passport_type_other: [[0, 7, 0, 7], "inline"], passport_number: [[1, 0, 0, 1], "para"], passport_issue_date: [[1, 0, 1, 0], "para"],
    passport_valid_until: [[1, 0, 2, 0], "para"], passport_issued_by: [[1, 0, 3, 1], "para"], eu_surname: [[1, 2, 0, 0], "inline"],
    eu_given_names: [[1, 2, 1, 0], "inline"], eu_birth_date: [[1, 3, 0, 1], "inline"], eu_nationality: [[1, 3, 1, 0], "para"],
    eu_document_number: [[1, 3, 2, 1], "inline"], eu_relationship_other: [[1, 4, 0, 6], "inline"],
    home_address_email: [[1, 5, 0, 0], "para"], phone: [[1, 5, 1, 0], "para"], residence_permit: [[1, 6, 0, 4], "para"],
    occupation: [[1, 7, 0, 1], "inline"], employer: [[1, 8, 0, 1], "inline"], fingerprints_details: [[2, 1, 0, 3], "para"],
    purpose_other: [[1, 9, 0, 11], "inline"], purpose_info: [[1, 10, 0, 0], "inline"], main_destination: [[1, 11, 0, 2], "inline"],
    first_entry: [[1, 11, 1, 0], "para"], arrival_date: [[1, 12, 0, 6], "para"], departure_date: [[2, 0, 0, 0], "para"],
    entry_permit: [[2, 2, 0, 2], "para"], host_name: [[2, 3, 0, 1], "para"], host_address_email: [[2, 4, 0, 1], "para"],
    host_phone: [[2, 4, 1, 0], "para"], company_name_address: [[2, 5, 0, 0], "para"], company_contact: [[2, 6, 0, 1], "para"],
    company_phone: [[2, 6, 1, 0], "para"], self_means_other: [[2, 8, 0, 8], "inline"], sponsor_name: [[2, 8, 1, 1], "inline"],
    sponsor_means_other: [[2, 8, 1, 9], "inline"], place_and_date: [[3, 1, 0, 0], "para"],
  };
  const CHOICE_FIELDS = {
    civil_status: { single: [0, 4, 1, 2], married: [0, 4, 1, 3], partnership: [0, 4, 1, 4], separated: [0, 4, 1, 5], divorced: [0, 4, 1, 6], widowed: [0, 4, 1, 7], other: [0, 4, 1, 8] },
    passport_type: { ordinary: [0, 7, 0, 2], diplomatic: [0, 7, 0, 3], service: [0, 7, 0, 4], official: [0, 7, 0, 5], special: [0, 7, 0, 6], other: [0, 7, 0, 7] },
    eu_relationship: { spouse: [1, 4, 0, 1], child: [1, 4, 0, 2], grandchild: [1, 4, 0, 3], dependent_ascendant: [1, 4, 0, 4], partnership: [1, 4, 0, 5], other: [1, 4, 0, 6] },
    residence_other_country: { no: [1, 6, 0, 1], yes: [1, 6, 0, 2] },
    fingerprints: { no: [2, 1, 0, 1], yes: [2, 1, 0, 2] },
    entries: { single: [1, 12, 0, 2], two: [1, 12, 0, 3], multiple: [1, 12, 0, 4] },
  };
  const MULTI_FIELDS = {
    purpose: { tourism: [1, 9, 0, 2], business: [1, 9, 0, 3], family_friends: [1, 9, 0, 4], cultural: [1, 9, 0, 5], sports: [1, 9, 0, 6], official: [1, 9, 0, 7], medical: [1, 9, 0, 8], study: [1, 9, 0, 9], transit: [1, 9, 0, 10], other: [1, 9, 0, 11] },
    self_means: { cash: [2, 8, 0, 3], travellers_cheques: [2, 8, 0, 4], credit_card: [2, 8, 0, 5], prepaid_accommodation: [2, 8, 0, 6], prepaid_transport: [2, 8, 0, 7], other: [2, 8, 0, 8] },
    sponsor_means: { cash: [2, 8, 1, 5], accommodation: [2, 8, 1, 6], all_expenses: [2, 8, 1, 7], prepaid_transport: [2, 8, 1, 8], other: [2, 8, 1, 9] },
  };
  const FLAG_FIELDS = { cost_by_self: [2, 8, 0, 0], cost_by_sponsor: [2, 8, 1, 0] };
  const INLINE_BOXES = [
    ["sex", "M", [0, 4, 0, 2], 0], ["sex", "F", [0, 4, 0, 2], 1],
    ["sponsor_kind", "host", [2, 8, 1, 2], 0], ["sponsor_kind", "other", [2, 8, 1, 3], 0],
  ];
  const SPONSOR_OTHER = [2, 8, 1, 3], SPONSOR_MARK = "(указать) Means of support:";
  const SPONSOR_OPEN = ["</w:t></w:r>", '<w:r><w:rPr><w:sz w:val="20"/></w:rPr><w:br/><w:t xml:space="preserve">'];
  const PAGENUM_DML = '<wp:positionV relativeFrom="page"><wp:posOffset>9882457</wp:posOffset>';
  const PAGENUM_DML_NEW = '<wp:positionV relativeFrom="page"><wp:posOffset>10299700</wp:posOffset>';
  const PAGENUM_VML = "margin-top:778.14624pt;";
  const PAGENUM_VML_NEW = "margin-top:811pt;";
  const LAYOUT_TWEAKS = [
    ['<w:pStyle w:val="BodyText"/><w:spacing w:before="251"/>', '<w:pStyle w:val="BodyText"/><w:spacing w:before="60"/>'],
    ['<w:sectPr><w:pgSz w:w="11910" w:h="16840"/><w:pgMar w:header="0" w:footer="1055" w:top="680" w:bottom="1240" w:left="708" w:right="708"/></w:sectPr></w:pPr></w:p><w:tbl>',
     '<w:sectPr><w:type w:val="continuous"/><w:pgSz w:w="11910" w:h="16840"/><w:pgMar w:header="0" w:footer="1055" w:top="680" w:bottom="1240" w:left="708" w:right="708"/></w:sectPr></w:pPr></w:p><w:tbl>'],
  ];
  const VALUE_RPR = '<w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:cs="Times New Roman"/><w:b/><w:bCs/><w:sz w:val="20"/><w:szCs w:val="20"/></w:rPr>';

  // ---------- ZIP ----------
  const CRC_TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(b) { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC_TABLE[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
  async function pipe(bytes, stream) { return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer()); }
  const inflate = (b) => pipe(b, new DecompressionStream("deflate-raw"));
  const deflate = (b) => pipe(b, new CompressionStream("deflate-raw"));

  async function unzip(buf) {
    const u8 = new Uint8Array(buf), dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    let e = u8.length - 22;
    while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw new Error("Повреждён шаблон анкеты (zip)");
    const count = dv.getUint16(e + 10, true);
    let p = dv.getUint32(e + 16, true);
    const files = [];
    for (let i = 0; i < count; i++) {
      if (dv.getUint32(p, true) !== 0x02014b50) throw new Error("Повреждён шаблон анкеты (zip)");
      const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
      const nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
      const off = dv.getUint32(p + 42, true);
      const name = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nlen));
      const ds = off + 30 + dv.getUint16(off + 26, true) + dv.getUint16(off + 28, true);
      const raw = u8.subarray(ds, ds + csize);
      files.push({ name, data: method === 0 ? raw.slice() : await inflate(raw) });
      p += 46 + nlen + xlen + clen;
    }
    return files;
  }

  async function zip(files) {
    const parts = [], central = [];
    let off = 0;
    const DOS_TIME = 0, DOS_DATE = (2026 - 1980) << 9 | 1 << 5 | 1;
    for (const f of files) {
      const name = new TextEncoder().encode(f.name), comp = await deflate(f.data), crc = crc32(f.data);
      const lh = new DataView(new ArrayBuffer(30));
      lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, 8, true);
      lh.setUint16(10, DOS_TIME, true); lh.setUint16(12, DOS_DATE, true); lh.setUint32(14, crc, true);
      lh.setUint32(18, comp.length, true); lh.setUint32(22, f.data.length, true); lh.setUint16(26, name.length, true);
      parts.push(new Uint8Array(lh.buffer), name, comp);
      const ch = new DataView(new ArrayBuffer(46));
      ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true);
      ch.setUint16(10, 8, true); ch.setUint16(12, DOS_TIME, true); ch.setUint16(14, DOS_DATE, true); ch.setUint32(16, crc, true);
      ch.setUint32(20, comp.length, true); ch.setUint32(24, f.data.length, true); ch.setUint16(28, name.length, true);
      ch.setUint32(42, off, true);
      central.push(new Uint8Array(ch.buffer), name);
      off += 30 + name.length + comp.length;
    }
    const cdSize = central.reduce((s, b) => s + b.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
    end.setUint32(12, cdSize, true); end.setUint32(16, off, true);
    return new Blob([...parts, ...central, new Uint8Array(end.buffer)],
      { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
  }

  // ---------- разбор document.xml ----------
  function index(xml) {
    const re = /<w:tbl>|<\/w:tbl>|<w:tr[ >]|<\/w:tr>|<w:tc>|<\/w:tc>|<w:p>|<w:p |<\/w:p>/g;
    const tables = []; let t = null, r = null, c = null, ps = null, m;
    while ((m = re.exec(xml))) {
      const tok = m[0];
      if (tok === "<w:tbl>") t = [];
      else if (tok === "</w:tbl>") { tables.push(t); t = null; }
      else if (tok.startsWith("<w:tr") && t !== null) r = [];
      else if (tok === "</w:tr>" && t !== null) t.push(r);
      else if (tok === "<w:tc>") c = [];
      else if (tok === "</w:tc>") { r.push(c); c = null; }
      else if ((tok === "<w:p>" || tok === "<w:p ") && c !== null) ps = m.index;
      else if (tok === "</w:p>" && c !== null) c.push([ps, m.index + tok.length]);
    }
    return tables;
  }

  const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const clean = (v) => (v == null ? "" : String(v).trim());
  function valueRun(text, lead = "") {
    const flat = String(text).trim().split(/\r\n|[\n\r\v\f\x1c\x1d\x1e\x85\u2028\u2029]/).map((l) => l.trim()).filter(Boolean).join(", ");
    return `<w:r>${VALUE_RPR}<w:t xml:space="preserve">${lead}${esc(flat)}</w:t></w:r>`;
  }
  const valuePara = (text) => '<w:p><w:pPr><w:pStyle w:val="TableParagraph"/><w:ind w:left="110" w:right="57"/><w:rPr><w:b/><w:sz w:val="20"/></w:rPr></w:pPr>' + valueRun(text) + "</w:p>";

  function addCheckedLists(numbering, checkedNum) {
    const abstractOf = {};
    for (const m of numbering.matchAll(/<w:num w:numId="(\d+)"[^>]*><w:abstractNumId w:val="(\d+)"\/>/g)) abstractOf[m[1]] = m[2];  // как dict(): побеждает последний
    const newAbs = [], newNums = [];
    for (const [oldNum, newNum] of checkedNum) {
      const absId = abstractOf[oldNum];
      const m = new RegExp(`<w:abstractNum w:abstractNumId="${absId}"[^>]*>[\\s\\S]*?</w:abstractNum>`).exec(numbering);
      let block = m[0];
      const nAbs = String(1000 + Number(absId));
      block = block.replace(`w:abstractNumId="${absId}"`, `w:abstractNumId="${nAbs}"`);
      block = block.split('<w:lvlText w:val="\u25a1"/>').join(`<w:lvlText w:val="${CHECKED}"/>`);
      block = block.replace(new RegExp(`(<w:lvlText w:val="${CHECKED}"/>[\\s\\S]*?<w:rFonts)[^>]*/>`, "g"),
        '$1 w:ascii="Segoe UI Symbol" w:hAnsi="Segoe UI Symbol" w:eastAsia="Segoe UI Symbol" w:cs="Segoe UI Symbol"/>');
      block = block.replace(new RegExp(`(<w:lvlText w:val="${CHECKED}"/>[\\s\\S]*?)<w:w w:val="\\d+"/>`, "g"), '$1<w:w w:val="75"/>');
      newAbs.push(block);
      newNums.push(`<w:num w:numId="${newNum}"><w:abstractNumId w:val="${nAbs}"/></w:num>`);
    }
    const first = numbering.indexOf("<w:num ");
    numbering = numbering.slice(0, first) + newAbs.join("") + numbering.slice(first);
    const close = numbering.lastIndexOf("</w:numbering>");
    return numbering.slice(0, close) + newNums.join("") + numbering.slice(close);
  }

  async function sha256hex(bytes) {
    const h = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    return [...h].map((b) => b.toString(16).padStart(2, "0")).join("");
  }

  // data -> Blob готовой анкеты
  async function fill(data, templateBytes) {
    if ((await sha256hex(templateBytes)) !== TEMPLATE_SHA256) throw new Error("Шаблон анкеты отличается от оригинала — заполнение остановлено.");
    const files = await unzip(templateBytes);
    const get = (n) => files.find((f) => f.name === n);
    const dec = new TextDecoder("utf-8");
    let xml = dec.decode(get("word/document.xml").data);
    let numbering = dec.decode(get("word/numbering.xml").data);
    let footer = dec.decode(get("word/footer1.xml").data);
    const tables = index(xml);
    const para = ([t, r, c, p]) => tables[t][r][c][p];
    const edits = [];

    for (const [key, [addr, mode]] of Object.entries(TEXT_FIELDS)) {
      const val = clean(data[key]); if (!val) continue;
      if (key === "sponsor_name" && clean(data.sponsor_kind) === "other") {  // п. 32: сразу после «иные (указать)»
        const [s, e] = para(SPONSOR_OTHER); const i = xml.slice(s, e).indexOf(SPONSOR_MARK);
        if (i < 0) throw new Error("Шаблон не совпадает со схемой (п. 32)");
        const at = s + i + "(указать)".length;
        edits.push([at, at, SPONSOR_OPEN[0] + valueRun(val, " ") + SPONSOR_OPEN[1]]);
        continue;
      }
      const end = para(addr)[1];
      if (mode === "para") edits.push([end, end, valuePara(val)]);
      else { const pos = end - "</w:p>".length; edits.push([pos, pos, valueRun(val, " ")]); }
    }
    const ticks = [];
    for (const [key, opts] of Object.entries(CHOICE_FIELDS)) {
      const val = clean(data[key]);
      if (val) { if (!(val in opts)) throw new Error(`${key}: неизвестное значение ${val}`); ticks.push(opts[val]); }
    }
    for (const [key, opts] of Object.entries(MULTI_FIELDS)) {
      for (const val of data[key] || []) { if (!(val in opts)) throw new Error(`${key}: неизвестное значение ${val}`); ticks.push(opts[val]); }
    }
    for (const [key, addr] of Object.entries(FLAG_FIELDS)) if (data[key]) ticks.push(addr);

    const checkedNum = new Map();
    for (const addr of ticks) {
      const [s, e] = para(addr);
      const m = /<w:numId w:val="(\d+)"\/>/.exec(xml.slice(s, e));
      if (!m) throw new Error("В абзаце нет маркера-чекбокса");
      const old = m[1];
      if (!checkedNum.has(old)) checkedNum.set(old, String(1000 + Number(old)));
      edits.push([s + m.index, s + m.index + m[0].length, `<w:numId w:val="${checkedNum.get(old)}"/>`]);
    }
    for (const [key, val, addr, nth] of INLINE_BOXES) {
      if (clean(data[key]) !== val) continue;
      const [s, e] = para(addr); const seg = xml.slice(s, e);
      const pos = []; for (let i = seg.indexOf("\u25a1"); i >= 0; i = seg.indexOf("\u25a1", i + 1)) pos.push(i);
      const at = s + pos[nth]; edits.push([at, at + 1, CHECKED]);
    }
    for (const [marker, rep] of LAYOUT_TWEAKS) {
      const i = xml.indexOf(marker); if (i < 0) throw new Error("Шаблон не совпадает со схемой (layout)");
      edits.push([i, i + marker.length, rep]);
    }
    edits.sort((a, b) => b[0] - a[0] || b[1] - a[1]);
    for (const [s, e, rep] of edits) xml = xml.slice(0, s) + rep + xml.slice(e);

    const cnt = (h, n) => h.split(n).length - 1;
    if (cnt(xml, 'w:bottom="1240"') !== 5 || cnt(xml, 'w:footer="1055"') !== 5 || cnt(footer, PAGENUM_DML) !== 1 || cnt(footer, PAGENUM_VML) !== 1)
      throw new Error("Шаблон не совпадает со схемой (поля страницы)");
    xml = xml.split('w:bottom="1240"').join('w:bottom="660"').split('w:footer="1055"').join('w:footer="300"');
    footer = footer.replace(PAGENUM_DML, PAGENUM_DML_NEW).replace(PAGENUM_VML, PAGENUM_VML_NEW);
    if (checkedNum.size) numbering = addCheckedLists(numbering, checkedNum);

    const enc = new TextEncoder();
    const out = files.map((f) =>
      f.name === "word/document.xml" ? { name: f.name, data: enc.encode(xml) }
      : f.name === "word/numbering.xml" ? { name: f.name, data: enc.encode(numbering) }
      : f.name === "word/footer1.xml" ? { name: f.name, data: enc.encode(footer) } : f);
    return { blob: await zip(out), xml, numbering, footer };
  }

  // ---------- ответы туриста -> поля анкеты (порт panel.py) ----------
  function touristToFields(t) {
    const g = (k) => (typeof t[k] === "string" ? t[k].trim() : "");
    const f = {};
    for (const k of ["surname", "given_names", "surname_at_birth", "sex", "birth_date", "birth_place", "birth_country",
      "nationality", "nationality_at_birth", "other_nationalities", "national_id", "passport_number",
      "passport_issue_date", "passport_valid_until", "passport_issued_by", "guardian", "civil_status",
      "civil_status_other", "phone", "occupation", "eu_surname", "eu_given_names", "eu_birth_date",
      "eu_nationality", "eu_document_number", "eu_relationship"]) f[k] = g(k);
    f.passport_type = "ordinary";
    f.home_address_email = [g("address"), g("email")].filter(Boolean).join(", ");
    f.residence_other_country = g("residence_other") || "no";
    if (f.residence_other_country === "yes") {
      const p = [];
      if (g("residence_permit_number")) p.push(`No ${g("residence_permit_number")}`);
      if (g("residence_permit_valid_until")) p.push(`valid until ${g("residence_permit_valid_until")}`);
      f.residence_permit = p.join(", ");
    }
    f.employer = [g("employer_name"), g("employer_address"), g("employer_phone")].filter(Boolean).join(", ");
    f.fingerprints = g("fingerprints") || "no";
    if (f.fingerprints === "yes") {
      const p = [];
      if (g("fingerprints_date")) p.push(`Date: ${g("fingerprints_date")}`);
      if (g("visa_sticker")) p.push(`Visa sticker: ${g("visa_sticker")}`);
      f.fingerprints_details = p.join(", ");
    }
    if (g("payer") === "sponsor") {
      f.cost_by_sponsor = true; f.sponsor_kind = "other";
      f.sponsor_name = [g("sponsor_relation"), g("sponsor_name")].filter(Boolean).join(": ");
    } else f.cost_by_self = true;
    for (const k of Object.keys(f)) if (f[k] === "" || f[k] == null) delete f[k];
    return f;
  }
  function touristToTrip(t) {
    const g = (k) => (typeof t[k] === "string" ? t[k].trim() : "");
    const trip = {};
    const dest = [g("main_destination"), g("other_destinations")].filter(Boolean).join(", ");
    if (dest) trip.main_destination = dest;
    for (const k of ["first_entry", "entries", "arrival_date", "departure_date", "purpose_other", "company_name_address", "company_contact", "company_phone"]) if (g(k)) trip[k] = g(k);
    for (const k of ["purpose", "self_means"]) if (Array.isArray(t[k]) && t[k].length) trip[k] = t[k].map(String);
    return trip;
  }
  // как api_generate: средства отмечаются только у того, кто платит
  function prepare(fields) {
    const f = Object.assign({}, fields);
    if (!f.cost_by_self) { delete f.self_means; delete f.self_means_other; }
    if (!f.cost_by_sponsor) for (const k of ["sponsor_means", "sponsor_means_other", "sponsor_kind", "sponsor_name"]) delete f[k];
    return f;
  }
  const safeName = (s) => (s.replace(/[<>:"/\\|?*\x00-\x1f]/g, "").trim().replace(/\s+/g, " ").slice(0, 80) || "ANKETA");

  return { fill, touristToFields, touristToTrip, prepare, safeName, unzip };
})();
if (typeof module !== "undefined") module.exports = WF;
