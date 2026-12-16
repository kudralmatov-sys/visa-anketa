// Веб-панель визовика: всё происходит в браузере, данные туристов никуда не отправляются.
// Сайт по политике безопасности (CSP) может обращаться только к своим файлам.
"use strict";
const $ = (id) => document.getElementById(id);
const enc = new TextEncoder();
const KEYFILE_V = "VISAWEBKEY1";
const KEY_STORE = "visa_panel_key_v1";
const TRIPS_STORE = "visa_panel_trips_v1";
const KDF_ITER = 600000;
const AUTO_LOCK_MS = 30 * 60 * 1000;

function b64(u8) { let s = ""; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s); }
function unb64(s) { s = String(s).replace(/\s+/g, "").replace(/-/g, "+").replace(/_/g, "/"); s += "=".repeat((4 - (s.length % 4)) % 4); return Uint8Array.from(atob(s), (c) => c.charCodeAt(0)); }
function msg(el, text, kind) { el.textContent = text || ""; el.className = "msg " + (kind || ""); }
function download(blob, name) {
  const url = URL.createObjectURL(blob); const a = document.createElement("a");
  a.href = url; a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

// ---------- ключ ----------
let priv = null, lastUse = 0;
function stored() {
  try { const j = JSON.parse(localStorage.getItem(KEY_STORE) || "null"); return validRecord(j) ? j : null; } catch (_) { return null; }
}
function validRecord(j) {
  return j && j.v === KEYFILE_V && typeof j.spki === "string" && typeof j.iv === "string" && typeof j.ct === "string" &&
    j.kdf && j.kdf.name === "PBKDF2" && j.kdf.hash === "SHA-256" && Number.isInteger(j.kdf.iter) &&
    j.kdf.iter >= 100000 && j.kdf.iter <= 5000000 && typeof j.kdf.salt === "string";
}
async function keyId(spkiB64) {
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", unb64(spkiB64)));
  return [...h].map((b) => b.toString(16).padStart(2, "0")).join("").toUpperCase().slice(0, 12).match(/.{4}/g).join("-");
}
async function wrapKey(password, salt, iter) {
  const base = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt, iterations: iter }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
async function seal(pk8, spkiB64, password) {
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const k = await wrapKey(password, salt, KDF_ITER);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: enc.encode(KEYFILE_V) }, k, pk8));
  return { v: KEYFILE_V, spki: spkiB64, kdf: { name: "PBKDF2", hash: "SHA-256", iter: KDF_ITER, salt: b64(salt) }, iv: b64(iv), ct: b64(ct), created: new Date().toISOString() };
}
// Открывает ключ паролем и проверяет, что закрытый ключ подходит к открытому.
async function openRecord(rec, password) {
  let pk8;
  try {
    const k = await wrapKey(password, unb64(rec.kdf.salt), rec.kdf.iter);
    pk8 = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(rec.iv), additionalData: enc.encode(KEYFILE_V) }, k, unb64(rec.ct)));
  } catch (_) { throw new Error("Неверный пароль."); }
  let key;
  try { key = await crypto.subtle.importKey("pkcs8", pk8, { name: "RSA-OAEP", hash: "SHA-256" }, false, ["decrypt"]); }
  catch (_) { throw new Error("Файл ключа повреждён."); }
  finally { pk8.fill(0); }
  let pub;
  try { pub = await crypto.subtle.importKey("spki", unb64(rec.spki), { name: "RSA-OAEP", hash: "SHA-256" }, false, ["encrypt"]); }
  catch (_) { throw new Error("Файл ключа повреждён."); }
  if (pub.algorithm.modulusLength < 3072) throw new Error("Файл ключа не подходит.");
  const probe = crypto.getRandomValues(new Uint8Array(32));
  const back = new Uint8Array(await crypto.subtle.decrypt({ name: "RSA-OAEP" }, key, await crypto.subtle.encrypt({ name: "RSA-OAEP" }, pub, probe)).catch(() => new ArrayBuffer(0)));
  if (b64(back) !== b64(probe)) throw new Error("Файл ключа повреждён: части ключа не совпадают.");
  return key;
}
function getKey() {
  if (priv && Date.now() - lastUse > AUTO_LOCK_MS) lock();
  if (!priv) { const e = new Error("Панель заблокирована — введите пароль."); refresh(); throw e; }
  lastUse = Date.now();
  return priv;
}
function lock() {
  priv = null; setVals($("touristGrid"), DEFAULT_TOURIST);
  for (const k of Object.keys(touristTrip)) setVals($("tripGrid"), { [k]: TRIP_DEFAULTS[k] }, true);  // поездка прошлого туриста; отель остаётся
  $("code").value = ""; touristTrip = {}; refresh(); }
async function backupFile() {
  const rec = stored(); if (!rec) return;
  const id = await keyId(rec.spki);
  download(new Blob([JSON.stringify(rec, null, 1)], { type: "application/json" }), `ключ-визовика-${id}.json`);
}

// ---------- код туриста ----------
async function decryptCode(code) {
  const key = getKey();
  code = String(code).replace(/\s+/g, "");
  const i = code.indexOf("VISA1.");
  if (i < 0) throw new Error("Это не код анкеты (должен начинаться с VISA1.)");
  try {
    const box = JSON.parse(new TextDecoder().decode(unb64(code.slice(i + 6))));
    const raw = new Uint8Array(await crypto.subtle.decrypt({ name: "RSA-OAEP" }, key, unb64(box.k)));
    const aes = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["decrypt"]); raw.fill(0);
    const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(box.iv), additionalData: enc.encode("VISA1") }, aes, unb64(box.ct));
    return JSON.parse(new TextDecoder().decode(pt));
  } catch (_) { throw new Error("Код повреждён или зашифрован другим ключом. Попросите туриста прислать код ещё раз целиком."); }
}

// ---------- поля (как в программе) ----------
const SEL = {
  sex: [["", "—"], ["F", "Женский"], ["M", "Мужской"]],
  civil_status: [["", "—"], ["single", "Холост / не замужем"], ["married", "Женат / замужем"], ["partnership", "Зарег. партнёрство"], ["separated", "Не проживает с супругом"], ["divorced", "Разведён(а)"], ["widowed", "Вдовец / вдова"], ["other", "Иное"]],
  passport_type: [["ordinary", "Обычный паспорт"], ["diplomatic", "Дипломатический"], ["service", "Служебный"], ["official", "Официальный"], ["special", "Особый"], ["other", "Иной"]],
  eu_relationship: [["", "—"], ["spouse", "Супруг(а)"], ["child", "Ребёнок"], ["grandchild", "Внук(чка)"], ["dependent_ascendant", "Иждивенец (восх. линия)"], ["partnership", "Партнёр"], ["other", "Иное"]],
  residence_other_country: [["no", "Нет"], ["yes", "Да"]],
  fingerprints: [["no", "Нет"], ["yes", "Да"]],
  sponsor_kind: [["", "—"], ["host", "Упомянутые в п. 30/31"], ["other", "Иные"]],
  entries: [["", "—"], ["single", "Однократный"], ["two", "Двукратный"], ["multiple", "Многократный"]],
};
const MULTI = {
  purpose: [["tourism", "Туризм"], ["business", "Деловая"], ["family_friends", "Родственники/друзья"], ["cultural", "Культура"], ["sports", "Спорт"], ["official", "Официальная"], ["medical", "Лечение"], ["study", "Учёба"], ["transit", "Транзит"], ["other", "Иная"]],
  self_means: [["cash", "Наличные"], ["travellers_cheques", "Дорожные чеки"], ["credit_card", "Кредитная карта"], ["prepaid_accommodation", "Проживание предоплачено"], ["prepaid_transport", "Транспорт предоплачен"], ["other", "Иные"]],
  sponsor_means: [["cash", "Наличные"], ["accommodation", "Обеспечивается проживание"], ["all_expenses", "Все расходы"], ["prepaid_transport", "Транспорт предоплачен"], ["other", "Иные"]],
};
const BOOL = new Set(["cost_by_self", "cost_by_sponsor"]);

const TOURIST = [
  ["", "Паспортные данные"],
  ["surname", "1. Фамилия"], ["surname_at_birth", "2. Фамилия при рождении"], ["given_names", "3. Имя"],
  ["birth_date", "4. Дата рождения (ДД.ММ.ГГГГ)"], ["birth_place", "5. Место рождения"], ["birth_country", "6. Страна рождения"],
  ["nationality", "7. Гражданство"], ["nationality_at_birth", "7. Гражданство при рождении (если другое)"], ["other_nationalities", "7. Иное гражданство"],
  ["sex", "8. Пол"], ["civil_status", "9. Семейное положение"], ["civil_status_other", "9. Иное (уточнить)"],
  ["guardian", "10. Законный представитель (для детей)"], ["national_id", "11. ИИН"], ["passport_type", "12. Тип паспорта"],
  ["passport_number", "13. Номер паспорта"], ["passport_issue_date", "14. Дата выдачи"], ["passport_valid_until", "15. Действителен до"], ["passport_issued_by", "16. Кем выдан (страна)"],
  ["", "Контакты и работа"],
  ["home_address_email", "19. Домашний адрес и e-mail"], ["phone", "19. Телефон"],
  ["residence_other_country", "20. Живёт не в стране гражданства"], ["residence_permit", "20. ВНЖ: номер, срок"],
  ["occupation", "21. Профессия"], ["employer", "22. Работодатель / учёба (название, адрес, тел.)"],
  ["fingerprints", "28. Отпечатки сдавались ранее"], ["fingerprints_details", "28. Дата / номер визы"],
  ["", "Оплата (п. 32)"],
  ["cost_by_self", "Платит сам заявитель"], ["cost_by_sponsor", "Платит спонсор"], ["sponsor_kind", "Спонсор: вид"], ["sponsor_name", "Спонсор: кто (напр. SPOUSE: IVANOV IVAN)"],
  ["", "Родственник — гражданин ЕС (п. 17–18, обычно пусто)"],
  ["eu_surname", "17. Фамилия"], ["eu_given_names", "17. Имя"], ["eu_birth_date", "17. Дата рождения"], ["eu_nationality", "17. Гражданство"],
  ["eu_document_number", "17. Номер документа"], ["eu_relationship", "18. Родство"], ["eu_relationship_other", "18. Иное"],
];
const TRIP = [
  ["purpose", "23. Цель поездки"], ["purpose_other", "23. Иная цель (указать)"], ["purpose_info", "24. Доп. сведения о цели"],
  ["main_destination", "25. Страна основного пребывания"], ["first_entry", "26. Страна первого въезда"], ["entries", "27. Количество въездов"],
  ["arrival_date", "27. Дата въезда"], ["departure_date", "27. Дата выезда"], ["entry_permit", "29. Разрешение на въезд (если нужно)"],
  ["host_name", "30. Отель / приглашающий"], ["host_address_email", "30. Адрес и e-mail отеля"], ["host_phone", "30. Телефон отеля"],
  ["company_name_address", "31. Приглашающая компания"], ["company_contact", "31. Контактное лицо"], ["company_phone", "31. Телефон компании"],
  ["self_means", "32. Средства (сам)"], ["self_means_other", "32. Иные средства (сам)"],
  ["sponsor_means", "32. Средства (спонсор)"], ["sponsor_means_other", "32. Иные средства (спонсор)"],
  ["place", "Город подачи (для «Место и дата»)"],
];
const TRIP_DEFAULTS = { purpose: ["tourism"], purpose_info: "TRAVEL", main_destination: "ITALY", first_entry: "ITALY", self_means: ["cash", "credit_card"], sponsor_means: ["all_expenses"] };
const DEFAULT_TOURIST = { passport_type: "ordinary", residence_other_country: "no", fingerprints: "no" };

function build(grid, defs) {
  grid.textContent = "";
  for (const [key, label] of defs) {
    if (!key) { const d = document.createElement("div"); d.className = "sub"; d.textContent = label; grid.append(d); continue; }
    const box = document.createElement("div"); box.className = "fld";
    const l = document.createElement("label"); l.textContent = label; box.append(l);
    let el;
    if (SEL[key]) {
      el = document.createElement("select");
      for (const [v, t] of SEL[key]) { const o = document.createElement("option"); o.value = v; o.textContent = t; el.append(o); }
    } else if (MULTI[key]) {
      el = document.createElement("div"); el.className = "multi";
      for (const [v, t] of MULTI[key]) {
        const lab = document.createElement("label"); const cb = document.createElement("input"); cb.type = "checkbox"; cb.value = v;
        lab.append(cb, document.createTextNode(t)); el.append(lab);
      }
    } else if (BOOL.has(key)) {
      el = document.createElement("div"); el.className = "multi";
      const lab = document.createElement("label"); const cb = document.createElement("input"); cb.type = "checkbox";
      lab.append(cb, document.createTextNode("да")); el.append(lab);
    } else { el = document.createElement("input"); el.type = "text"; el.autocomplete = "off"; }
    el.dataset.key = key; box.append(el); grid.append(box);
  }
}
let touristTrip = {};
function setVals(grid, data, onlyGiven) {
  for (const el of grid.querySelectorAll("[data-key]")) {
    const k = el.dataset.key, v = data[k];
    if (onlyGiven && !(k in data)) continue;
    if (MULTI[k]) { for (const cb of el.querySelectorAll("input")) cb.checked = Array.isArray(v) && v.includes(cb.value); }
    else if (BOOL.has(k)) { el.querySelector("input").checked = !!v; }
    else if (SEL[k]) { el.value = v == null ? SEL[k][0][0] : v; }
    else { el.value = v == null ? "" : v; }
  }
}
function getVals(grid) {
  const out = {};
  for (const el of grid.querySelectorAll("[data-key]")) {
    const k = el.dataset.key;
    if (MULTI[k]) { const a = [...el.querySelectorAll("input:checked")].map((c) => c.value); if (a.length) out[k] = a; }
    else if (BOOL.has(k)) { if (el.querySelector("input").checked) out[k] = true; }
    else { const v = el.value.trim(); if (v) out[k] = v; }
  }
  return out;
}

// ---------- шаблоны поездок (в этом браузере, без данных туристов) ----------
function trips() { try { return JSON.parse(localStorage.getItem(TRIPS_STORE) || "{}") || {}; } catch (_) { return {}; } }
function fillTripSel(select) {
  const sel = $("tripSel"); const cur = select || sel.value; sel.length = 1;
  for (const n of Object.keys(trips()).sort()) { const o = document.createElement("option"); o.value = n; o.textContent = n; sel.append(o); }
  sel.value = cur;
}

// ---------- экраны ----------
let backupPending = false;
async function refresh() {
  const rec = stored();
  const show = (id, on) => $(id).classList.toggle("hidden", !on);
  show("setup", !rec); show("backup", !!rec && backupPending);
  show("unlock", !!rec && !backupPending && !priv); show("work", !!rec && !backupPending && !!priv);
  show("lockBtn", !!priv);
  $("status").textContent = priv ? "открыто" : "заблокировано";
  $("status").className = "pill" + (priv ? "" : " locked");
  if (rec) {
    const id = await keyId(rec.spki);
    for (const el of document.querySelectorAll(".keyIdOut")) el.textContent = id;
    $("keyText").value = "VISAKEY1." + rec.spki;
  }
}

$("createBtn").onclick = async () => {
  const p1 = $("pw1").value, p2 = $("pw2").value;
  if (p1.length < 10) return msg($("setupMsg"), "Пароль слишком короткий: нужно минимум 10 символов.", "err");
  if (p1 !== p2) return msg($("setupMsg"), "Пароли не совпадают.", "err");
  if (stored()) return msg($("setupMsg"), "Ключ уже есть в этом браузере.", "err");
  msg($("setupMsg"), "Создаю ключ…", "");
  try {
    const kp = await crypto.subtle.generateKey({ name: "RSA-OAEP", modulusLength: 3072, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["encrypt", "decrypt"]);
    const spki = b64(new Uint8Array(await crypto.subtle.exportKey("spki", kp.publicKey)));
    const pk8 = new Uint8Array(await crypto.subtle.exportKey("pkcs8", kp.privateKey));
    const rec = await seal(pk8, spki, p1); pk8.fill(0);
    localStorage.setItem(KEY_STORE, JSON.stringify(rec));
    priv = await openRecord(rec, p1); lastUse = Date.now();
    $("pw1").value = $("pw2").value = ""; msg($("setupMsg"), "");
    backupPending = true;
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    await refresh();
  } catch (e) { msg($("setupMsg"), e.message || "Не удалось создать ключ", "err"); }
};
$("restoreBtn").onclick = async () => {
  const f = $("restoreFile").files[0];
  if (!f) return msg($("restoreMsg"), "Выберите файл ключа.", "err");
  if (stored()) return msg($("restoreMsg"), "Ключ уже есть в этом браузере.", "err");
  msg($("restoreMsg"), "Проверяю…", "");
  try {
    let rec; try { rec = JSON.parse(await f.text()); } catch (_) { rec = null; }
    if (!validRecord(rec)) throw new Error("Это не файл ключа визовика.");
    rec = { v: rec.v, spki: rec.spki, kdf: { name: rec.kdf.name, hash: rec.kdf.hash, iter: rec.kdf.iter, salt: rec.kdf.salt }, iv: rec.iv, ct: rec.ct, created: String(rec.created || "") };
    priv = await openRecord(rec, $("restorePw").value); lastUse = Date.now();
    localStorage.setItem(KEY_STORE, JSON.stringify(rec));
    $("restorePw").value = ""; msg($("restoreMsg"), "");
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    await refresh();
  } catch (e) { msg($("restoreMsg"), e.message, "err"); }
};
$("backupBtn").onclick = async () => { await backupFile(); $("backupDone").disabled = false; };
$("backupDone").onchange = () => { $("backupContinue").disabled = !$("backupDone").checked; };
$("backupContinue").onclick = () => { backupPending = false; refresh(); };
$("backupAgain").onclick = () => backupFile();
$("forget").onclick = () => {
  const answer = prompt("Ключ будет удалён из этого браузера. Без резервной копии коды туристов не открыть.\nЧтобы удалить, напишите: УДАЛИТЬ");
  if ((answer || "").trim().toUpperCase() !== "УДАЛИТЬ") return msg($("keyMsg"), "Не удалено.", "");
  localStorage.removeItem(KEY_STORE); lock();
};
$("unlockBtn").onclick = async () => {
  msg($("unlockMsg"), "Проверяю…", "");
  try { priv = await openRecord(stored(), $("pw").value); lastUse = Date.now(); $("pw").value = ""; msg($("unlockMsg"), ""); await refresh(); }
  catch (e) { msg($("unlockMsg"), e.message, "err"); }
};
$("pw").addEventListener("keydown", (e) => { if (e.key === "Enter") $("unlockBtn").click(); });
$("lockBtn").onclick = () => lock();
for (const ev of ["click", "keydown"]) document.addEventListener(ev, () => { if (priv) { if (Date.now() - lastUse > AUTO_LOCK_MS) lock(); else lastUse = Date.now(); } }, true);
setInterval(() => { if (priv && Date.now() - lastUse > AUTO_LOCK_MS) lock(); }, 30000);

$("decryptBtn").onclick = async () => {
  try {
    const payload = await decryptCode($("code").value);
    const t = (payload && payload.tourist) || {};
    setVals($("touristGrid"), Object.assign({}, DEFAULT_TOURIST, WF.touristToFields(t)));
    $("touristGrid").classList.add("filled");
    const next = WF.touristToTrip(t);
    for (const k of Object.keys(touristTrip)) if (!(k in next)) setVals($("tripGrid"), { [k]: TRIP_DEFAULTS[k] }, true);  // ответы прошлого туриста не переносим
    touristTrip = next;
    setVals($("tripGrid"), touristTrip, true);
    $("code").value = "";
    const when = payload.created ? " (заполнено " + new Date(payload.created).toLocaleString("ru-RU") + ")" : "";
    msg($("decMsg"), "Расшифровано" + when + ". Проверьте данные ниже.", "ok"); msg($("genMsg"), "");
  } catch (e) { msg($("decMsg"), e.message, "err"); }
};
$("newBtn").onclick = () => { touristTrip = {}; setVals($("tripGrid"), TRIP_DEFAULTS); setVals($("touristGrid"), DEFAULT_TOURIST); $("touristGrid").classList.remove("filled"); $("code").value = ""; msg($("decMsg"), ""); msg($("genMsg"), ""); };

$("tripLoad").onclick = () => {
  const n = $("tripSel").value; if (!n) return;
  const f = trips()[n]; if (!f) return msg($("tripMsg"), "Шаблон не найден", "err");
  setVals($("tripGrid"), f, true); setVals($("tripGrid"), touristTrip, true);
  $("tripName").value = n;
  msg($("tripMsg"), Object.keys(touristTrip).length ? "Подставлено (ответы туриста о поездке сохранены)" : "Подставлено", "ok");
};
$("tripSave").onclick = () => {
  const n = $("tripName").value.trim().slice(0, 80);
  if (!n) return msg($("tripMsg"), "Введите название шаблона", "err");
  const all = trips(); const f = getVals($("tripGrid"));
  for (const k of ["arrival_date", "departure_date", "company_name_address", "company_contact", "company_phone"]) if (touristTrip[k] && f[k] === touristTrip[k]) delete f[k];
  all[n] = f; localStorage.setItem(TRIPS_STORE, JSON.stringify(all)); fillTripSel(n); msg($("tripMsg"), "Сохранено", "ok");
};
$("tripDel").onclick = () => {
  const n = $("tripSel").value; if (!n) return;
  const all = trips(); delete all[n]; localStorage.setItem(TRIPS_STORE, JSON.stringify(all)); fillTripSel(""); msg($("tripMsg"), "Удалено", "ok");
};

let templateBytes = null;
async function template() {
  if (templateBytes) return templateBytes;
  const r = await fetch("anketa.docx?v=e4824060f0", { cache: "no-cache", credentials: "omit" });
  if (!r.ok) throw new Error("Не удалось загрузить бланк анкеты. Проверьте интернет и обновите страницу.");
  templateBytes = new Uint8Array(await r.arrayBuffer());
  return templateBytes;
}
$("genBtn").onclick = async () => {
  try {
    getKey();
    const fields = Object.assign({}, getVals($("tripGrid")), getVals($("touristGrid")));
    if (!fields.surname) throw new Error("Нет фамилии туриста.");
    const d = new Date(), pad = (n) => String(n).padStart(2, "0");
    if (fields.place) fields.place_and_date = `${fields.place}, ${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}`;
    delete fields.place;
    if (fields.cost_by_sponsor && !fields.sponsor_kind) fields.sponsor_kind = "other";
    msg($("genMsg"), "Собираю анкету…", "");
    const r = await WF.fill(WF.prepare(fields), await template());
    const name = WF.safeName(`${fields.surname} ${fields.given_names || ""} ANKETA`) + ".docx";
    download(r.blob, name);
    msg($("genMsg"), "Готово: " + name + " — смотрите в «Загрузках».", "ok");
  } catch (e) { msg($("genMsg"), e.message, "err"); }
};

$("copyKey").onclick = async () => {
  try { await navigator.clipboard.writeText($("keyText").value); msg($("copyKeyMsg"), "Скопировано", "ok"); }
  catch (_) { $("keyText").select(); msg($("copyKeyMsg"), "Нажмите Ctrl+C", ""); }
};
$("checkLink").onclick = async () => {
  const el = $("linkMsg"); msg(el, "Проверяю…", "");
  try {
    let u; try { u = new URL($("linkInput").value.trim()); } catch (_) { throw new Error("Это не ссылка."); }
    if (u.origin !== location.origin) throw new Error("Ссылка должна начинаться с " + location.origin + "/");
    const r = await fetch(u.href, { cache: "no-store", credentials: "omit" });
    if (!r.ok) throw new Error("Страница не открылась (" + r.status + "). Проверьте ссылку.");
    const m = /const PUBLIC_KEY_SPKI = "([^"]+)"/.exec(await r.text());
    if (!m) throw new Error("По этой ссылке нет анкеты для туристов.");
    if (m[1] !== stored().spki) throw new Error("ОПАСНО: в этой анкете чужой ключ (" + await keyId(m[1]) + "). Не отправляйте её туристам и напишите продавцу.");
    msg(el, "✔ Ссылка верная — в ней ваш ключ. Можно отправлять туристам: " + u.href, "ok");
    localStorage.setItem("visa_panel_link_v1", u.href);
  } catch (e) { msg(el, e.message, "err"); }
};

function supported() {
  return window.crypto && crypto.subtle && typeof CompressionStream === "function" && typeof DecompressionStream === "function" && window.localStorage;
}
if (!supported()) { $("oldBrowser").classList.remove("hidden"); }
else {
  build($("touristGrid"), TOURIST); build($("tripGrid"), TRIP);
  setVals($("touristGrid"), DEFAULT_TOURIST); setVals($("tripGrid"), TRIP_DEFAULTS);
  fillTripSel(""); $("linkInput").value = localStorage.getItem("visa_panel_link_v1") || "";
  refresh();
}
