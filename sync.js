// Keeps the phone and the computer in step through a private GitHub repository.
//
// The same code runs in the Windows app and on the phone. It never talks to a server of
// ours: each device reads and writes one JSON file in the user's own repo, merges what it
// finds with what it has, and hands the result back to its local store through
// api.export_store() / api.import_store().
//
// The unit of merging is a goal (whole), a day's plan (whole) and the goal list's order:
// whichever device changed it last wins. Photos are kept out of the main file, in
// blobs/<hash>.txt, so the history of the main file stays small.

const Sync = (() => {
  const GITHUB = "https://api.github.com";
  const newSpace = () => typeof lastData!=="undefined" && lastData?.workspace==="start-v1";
  const coreFile = () => newSpace() ? "start-v1.json" : "data.json";
  const nativeGit = () => typeof IN_DESKTOP!=="undefined" && IN_DESKTOP && newSpace() && cfg.transport==="git";
  const connected = () => !!cfg.token || nativeGit();
  const POLL_MS = 30 * 1000;
  const DEBOUNCE_MS = 1600;

  let cfg = {}; // {token, repo, baseSha, lastSyncAt}
  const state = { syncing: false, error: "", at: 0 };
  let debounce = null;
  let running = false;
  let again = false;
  let remoteCache = null; // {etag, sha, core}
  let retryMs = 7500; // grows while syncing keeps failing
  let lastFp = ""; // fingerprint of the local data at the end of the last sync
  const hashOf = new Map(); // photo data URL -> short hash

  /* ---------- small helpers ---------- */

  const clone = (x) => JSON.parse(JSON.stringify(x));
  const num = (x) => Number(x) || 0;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

  // JSON with sorted keys, so two equal stores always compare equal as text
  function stable(x) {
    if (Array.isArray(x)) return "[" + x.map(stable).join(",") + "]";
    if (x && typeof x === "object") {
      return (
        "{" +
        Object.keys(x)
          .sort()
          .filter((k) => x[k] !== undefined)
          .map((k) => JSON.stringify(k) + ":" + stable(x[k]))
          .join(",") +
        "}"
      );
    }
    // a photo is hundreds of KB of text; comparing a few samples of it is enough to tell
    // whether it changed, and keeps a round of syncing from re-reading all of it several times
    if (typeof x === "string" && x.length > 512) {
      let probe = x.length + ":";
      for (let i = 0; i < 24; i++) probe += x.slice(Math.floor(((x.length - 16) * i) / 23), Math.floor(((x.length - 16) * i) / 23) + 16);
      return JSON.stringify(probe);
    }
    return JSON.stringify(x);
  }

  // what actually has to match between devices: not this device's settings or open goal
  function shared(store) {
    const {settings,activeGoalId,fresh,revision,...data}=store;
    const board=data.planner?.["canvas-main"];
    if(board){
      const {camera,filters,fresh:unseen,...objects}=board;
      data.planner={...data.planner,"canvas-main":objects};
    }
    return data;
  }
  const fingerprint = store => stable(shared(store));

  function utf8ToB64(text) {
    const bytes = new TextEncoder().encode(text);
    let bin = "";
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  }

  function b64ToUtf8(b64) {
    const bin = atob(b64.replace(/\s/g, ""));
    return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
  }

  async function shortHash(text) {
    if (hashOf.has(text)) return hashOf.get(text);
    const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
    const hex = [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 24);
    hashOf.set(text, hex);
    return hex;
  }

  /* ---------- merging two copies of the data ---------- */

  // Both devices run this on the same two inputs and must reach the same answer, or they
  // would keep overwriting each other. So every tie is broken by comparing the content.
  function pickNewer(a, b, stampOf) {
    const ta = num(stampOf(a));
    const tb = num(stampOf(b));
    if (ta !== tb) return ta > tb ? a : b;
    return stable(a) >= stable(b) ? a : b;
  }

  // A goal nobody has worked on: the starting one a new device makes for itself. It must never
  // win over a real goal with the same id just because it was made later.
  function isBlankGoal(g) {
    const woop = g.woop || {};
    const title = (g.mainGoal || "").trim();
    return (
      !Object.keys(g.details || {}).length &&
      !(g.subGoals || []).length &&
      !(g.checkins || []).length &&
      !Object.values(woop).some((v) => String(v || "").trim()) &&
      (title === "" || title === "Моя цель" || title === "Новая цель")
    );
  }

  function pickGoal(a, b) {
    const blankA = isBlankGoal(a);
    const blankB = isBlankGoal(b);
    if (blankA !== blankB) return blankA ? b : a;
    return pickNewer(a, b, (x) => x.updatedAt);
  }

  function mergeBoard(left, right) {
    const result = clone(pickNewer(left,right,x=>x.updatedAt));
    const a=Planning.boardParts(left), b=Planning.boardParts(right);
    result.changes={};
    const keys=new Set([...Object.keys(left.changes||{}),...Object.keys(right.changes||{})]);
    for(const part of Object.keys(a)){
      for(const id of [...Object.keys(a[part]),...Object.keys(b[part])])keys.add(part+"/"+id);
    }
    const parts=Planning.boardParts();
    for(const name of [...keys].sort()){
      const at=name.indexOf("/"),part=name.slice(0,at),id=name.slice(at+1);
      if(!Object.hasOwn(parts,part)||!id||id==="__proto__")continue;
      const version=(board,values)=>board.changes?.[name] ?? (Object.hasOwn(values,id)?board.updatedAt||0:-1);
      const ta=version(left,a[part]),tb=version(right,b[part]);
      const first=ta===tb?(stable(a[part][id])||"")>=(stable(b[part][id])||""):ta>tb;
      const source=first?a[part]:b[part];
      if(Object.hasOwn(source,id))parts[part][id]=clone(source[id]);
      result.changes[name]=Math.max(ta,tb);
    }
    for(const part of ["groups","links","notes","hidden"])parts[part]=Object.values(parts[part]);
    return {...result,...parts,camera:left.camera||null,...(left.filters ? {filters:left.filters} : {}),fresh:left.fresh||[]};
  }
  function mergeStores(local, remote) {
    const out = clone(local);
    delete out.fresh;

    // goals: whole goals, the later change wins; a deletion wins over an older edit
    const tomb = { ...(remote.deletedGoals || {}) };
    for (const [id, ts] of Object.entries(local.deletedGoals || {})) tomb[id] = Math.max(num(tomb[id]), num(ts));
    const byId = new Map(local.goals.map((g) => [g.id, g]));
    for (const g of remote.goals) {
      const mine = byId.get(g.id);
      byId.set(g.id, mine ? pickGoal(mine, g) : g);
    }
    for (const [id, ts] of Object.entries(tomb)) {
      const g = byId.get(Number(id));
      if (g && num(g.updatedAt) <= num(ts)) byId.delete(Number(id));
    }

    // order follows whichever device last changed it (a tie is settled by the order itself)
    const ordKey = (s) => s.goals.map((g) => g.id).join(",");
    const ta = num(local.orderAt);
    const tb = num(remote.orderAt);
    const localFirst = ta !== tb ? ta > tb : ordKey(local) >= ordKey(remote);
    const [first, second] = localFirst ? [local, remote] : [remote, local];
    const order = [];
    for (const g of [...first.goals, ...second.goals]) if (byId.has(g.id) && !order.includes(g.id)) order.push(g.id);
    out.goals = order.map((id) => clone(byId.get(id)));
    if(out.goals.some(g=>!g.emptySlot))out.goals=out.goals.filter(g=>!g.emptySlot);
    if (!out.goals.length && local.workspace==="start-v1")
      out.goals=[{id:1,emptySlot:true,mainGoal:"",subGoals:[],woop:{},checkins:[],reviews:[],log:{},relapses:[],updatedAt:0,createdAt:todayISO()}];
    if (!out.goals.length) out.goals = clone(local.goals); // never end up with nothing
    out.deletedGoals = tomb;
    out.orderAt = Math.max(num(local.orderAt), num(remote.orderAt));

    // each day's plan and mark travel together
    const days = new Set(
      [local, remote].flatMap((s) => [...Object.keys(s.plans || {}), ...Object.keys(s.marks || {}), ...Object.keys(s.daysAt || {})])
    );
    out.plans = {};
    out.marks = {};
    out.daysAt = {};
    for (const day of days) {
      const lt = num((local.daysAt || {})[day]);
      const rt = num((remote.daysAt || {})[day]);
      const snap = (s) => stable({ p: (s.plans || {})[day], m: (s.marks || {})[day] });
      const src = lt !== rt ? (rt > lt ? remote : local) : snap(local) >= snap(remote) ? local : remote;
      if ((src.plans || {})[day] !== undefined) out.plans[day] = clone(src.plans[day]);
      if ((src.marks || {})[day] !== undefined) out.marks[day] = src.marks[day];
      if (Math.max(lt, rt)) out.daysAt[day] = Math.max(lt, rt);
    }

    // study subjects (tasks inside): like goals, the later change to a whole subject wins
    const subTomb = { ...(remote.deletedSubjects || {}) };
    for (const [id, ts] of Object.entries(local.deletedSubjects || {})) subTomb[id] = Math.max(num(subTomb[id]), num(ts));
    const subs = new Map((local.subjects || []).map((x) => [x.id, x]));
    for (const x of remote.subjects || []) {
      const mine = subs.get(x.id);
      subs.set(x.id, mine ? pickNewer(mine, x, (y) => y.updatedAt) : x);
    }
    for (const [id, ts] of Object.entries(subTomb)) {
      const x = subs.get(id);
      if (x && num(x.updatedAt) <= num(ts)) subs.delete(id);
    }
    // creation order: whichever device knew a subject first keeps it ahead
    const subOrder = [];
    for (const x of [...(local.subjects || []), ...(remote.subjects || [])]) if (subs.has(x.id) && !subOrder.includes(x.id)) subOrder.push(x.id);
    out.subjects = subOrder.map((id) => clone(subs.get(id)));
    out.deletedSubjects = subTomb;

    out.planner = {...local.planner};
    for (const [key,x] of Object.entries(remote.planner || {})) {
      const mine=out.planner[key];
      // Finance entries have independent IDs. A stale offline edit cannot
      // resurrect a removed transaction or milestone.
      if(mine && (x.kind==="finTx" || x.kind==="finGoal") && !!mine.deleted!==!!x.deleted) {
        out.planner[key]=mine.deleted ? mine : clone(x);
        continue;
      }
      out.planner[key] = mine && key==="canvas-main" ? mergeBoard(mine,x) :
        mine ? pickNewer(mine,x,y=>y.updatedAt) : clone(x);
    }
    // A changed task has its own timestamp. Preserve independent edits to
    // the same day and resolve concurrent moves to a single destination.
    const positions = new Map();
    for (const source of [local,remote]) {
      for (const [day,items] of Object.entries(source.plans || {})) {
        for (const item of items) {
          if (!item.updatedAt) continue; // untouched legacy items use daysAt
          const moved={day,item}, old=positions.get(item.id);
          positions.set(item.id,old ? pickNewer(old,moved,x=>x.item.updatedAt) : moved);
        }
      }
    }
    const seen=new Set();
    for (const day of Object.keys(out.plans)) {
      out.plans[day]=out.plans[day].flatMap(item=>{
        const slot=positions.get(item.id), stored=out.planner["task-"+item.id];
        if (stored && (!stored.scheduled || stored.cancelled) && stored.updatedAt>=num(slot?.item.updatedAt)) return [];
        if (!slot) return [item];
        if (slot.day!==day || seen.has(item.id)) return [];
        seen.add(item.id);
        return [clone(slot.item)];
      });
    }
    for (const [id,{item,day}] of positions) {
      const stored=out.planner["task-"+id];
      if (stored && (!stored.scheduled || stored.cancelled) && stored.updatedAt>=item.updatedAt) continue;
      if (!seen.has(id)) (out.plans[day] ||= []).push(clone(item));
      if (stored && !stored.scheduled) out.planner["task-"+id]={kind:"task",id,scheduled:true,updatedAt:item.updatedAt};
    }
    out.nextPlanId = Math.max(num(local.nextPlanId) || 1, num(remote.nextPlanId) || 1);
    out.version = Math.max(num(local.version), num(remote.version)) || 3;
    return out;
  }

  /* ---------- photos live outside the main file ---------- */

  async function externalize(store) {
    const core = clone(shared(store));
    // what each device keeps for itself never goes to the cloud
    delete core.settings;
    delete core.activeGoalId;
    delete core.fresh;
    const blobs = new Map();
    for (const g of core.goals) {
      for (const step of g.subGoals || []) {
        for (const im of step.images || []) {
          if (!im.src) continue;
          const key = await shortHash(im.src);
          blobs.set(key, im.src);
          im.ref = key;
          delete im.src;
        }
      }
    }
    return { core, blobs };
  }

  async function localPhotoIndex(store) {
    const index = new Map();
    for (const g of store.goals) {
      for (const step of g.subGoals || []) {
        for (const im of step.images || []) if (im.src) index.set(await shortHash(im.src), im.src);
      }
    }
    return index;
  }

  async function internalize(core, index) {
    const store = clone(core);
    for (const g of store.goals) {
      for (const step of g.subGoals || []) {
        if (!step.images) continue;
        const kept = [];
        for (const im of step.images) {
          if (!im.src && im.ref) {
            im.src = index.get(im.ref) || (await fetchBlob(im.ref));
            if (!im.src) throw new SyncError("Фото недоступно. Синхронизация отложена без потери данных.");
            hashOf.set(im.src, im.ref);
          }
          delete im.ref;
          if (im.src) kept.push(im);
        }
        step.images = kept;
      }
    }
    return store;
  }

  /* ---------- talking to GitHub ---------- */

  class SyncError extends Error {}
  class Conflict extends Error {}

  async function call(method, path, body, accept, extraHeaders) {
    if (nativeGit()) {
      // Network waits must not block the serialized local writes in app.js.
      const result=await (await apiReady).sync_git(method,path,body||null);
      if(result.error)throw new SyncError(result.error);
      return {status:result.status,ok:result.status===200,headers:{get:()=>null},
        json:async()=>result.data,text:async()=>result.data};
    }
    const endpoint=GITHUB+"/repos/"+cfg.repo+(path===null?"":"/contents/"+path);
    let res;
    try {
      res = await fetch(endpoint, {
        redirect:"error",
        method,
        headers: {
          Authorization: `Bearer ${cfg.token}`,
          Accept: accept || "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28",
          ...(body ? { "Content-Type": "application/json" } : {}),
          ...(extraHeaders || {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        cache: "no-store",
      });
    } catch (e) {
      throw new SyncError("Нет связи с интернетом");
    }
    if (res.status === 401) throw new SyncError("Токен не подошёл. Создай новый и подключи заново.");
    if (res.status === 403) {
      const left = res.headers.get("x-ratelimit-remaining");
      throw new SyncError(left === "0" ? "GitHub просит подождать (слишком много запросов)." : "Нет доступа: у токена должно быть право Contents → Read and write.");
    }
    return res;
  }

  async function verifyPrivate(){
    if(nativeGit())return;
    if(!/^[\w.-]+\/[\w.-]+$/.test(cfg.repo)) throw new SyncError("Проверьте название репозитория.");
    const result=await call("GET",null);
    if(!result.ok)throw new SyncError("Нет доступа к приватному репозиторию. Проверьте его имя и токен.");
    const info=await result.json();
    if(info.private!==true || info.full_name?.toLowerCase()!==cfg.repo.toLowerCase())
      throw new SyncError("Синхронизация разрешена только с приватным репозиторием.");
    if(info.permissions?.push===false)throw new SyncError("Нет доступа на запись.");
  }

  async function fetchBlob(ref) {
    const res = await call("GET", `blobs/${ref}.txt`, null, "application/vnd.github.raw+json");
    return res.ok ? await res.text() : "";
  }

  async function getCore() {
    const res = await call("GET", coreFile(), null, null, remoteCache && remoteCache.etag ? { "If-None-Match": remoteCache.etag } : null);
    if (res.status === 304 && remoteCache) return remoteCache;
    if (res.status === 404) return null;
    if (!res.ok) throw new SyncError(`GitHub ответил ошибкой ${res.status}`);
    const json = await res.json();
    let text;
    if (json.content) text = b64ToUtf8(json.content);
    else {
      const raw = await call("GET", coreFile(), null, "application/vnd.github.raw+json");
      text = await raw.text();
    }
    remoteCache = { etag: res.headers.get("etag") || "", sha: json.sha, core: JSON.parse(text) };
    return remoteCache;
  }

  async function listBlobs() {
    const res = await call("GET", "blobs");
    if (res.status === 404) return new Set();
    if (!res.ok) throw new SyncError(`GitHub ответил ошибкой ${res.status}`);
    return new Set((await res.json()).map((f) => f.name.replace(/\.txt$/, "")));
  }

  async function putFile(path, text, sha, message) {
    const res = await call("PUT", path, { message, content: utf8ToB64(text), ...(sha ? { sha } : {}) });
    if (res.status === 409 || res.status === 422) throw new Conflict(path);
    if (!res.ok) throw new SyncError(`Не удалось записать в GitHub (ошибка ${res.status})`);
    return (await res.json()).content.sha;
  }

  // the ids of files attached to study tasks (their bytes are stored like photos, by id)
  const taskFileIds = (store) =>
    [...new Set((store.subjects || []).flatMap((s) => (s.tasks || []).flatMap((t) => (t.files || []).map((f) => f.id))))];

  // a file attached on another device is fetched when it is opened, not on every sync
  async function fetchFile(id) {
    if (!connected()) return "";
    try {
      const res = await call("GET", `blobs/${id}.txt`, null, "application/vnd.github.raw+json");
      return res.ok ? await res.text() : "";
    } catch (e) {
      return "";
    }
  }

  async function push(store, sha) {
    await verifyPrivate();
    const { core, blobs } = await externalize(store);
    if(newSpace() !== (core.workspace==="start-v1"))throw new SyncError("Пространство изменилось. Откройте приложение заново.");
    const fileIds = taskFileIds(store);
    if (blobs.size || fileIds.length) {
      const have = await listBlobs();
      for (const [key, src] of blobs) {
        if (have.has(key)) continue;
        try {
          await putFile(`blobs/${key}.txt`, src, null, "photo");
        } catch (e) {
          if (!(e instanceof Conflict)) throw e; // already there: fine
        }
      }
      for (const id of fileIds) {
        if (have.has(id)) continue;
        const text = await api.get_file(id); // empty when this device never had the bytes
        if (!text) continue;
        try {
          await putFile(`blobs/${id}.txt`, text, null, "file");
        } catch (e) {
          if (!(e instanceof Conflict)) throw e;
        }
      }
    }
    const newSha = await putFile(coreFile(), JSON.stringify(core), sha, "sync " + new Date().toISOString());
    remoteCache = null; // our own write changed the file; re-read next time
    return newSha;
  }

  /* ---------- one round of syncing ---------- */

  function busy() {
    const a = document.activeElement;
    const typing = a && (a.tagName === "INPUT" || a.tagName === "TEXTAREA") && !a.classList.contains("sync-token");
    const roadMoving = (typeof drag !== "undefined" && drag) || (typeof scrollAnim !== "undefined" && scrollAnim) || (typeof cameraFollowing !== "undefined" && cameraFollowing);
    return (typeof card !== "undefined" && card) || typing || roadMoving || Board.busy() || !!document.querySelector("dialog[open]");
  }

  async function applyImport(merged) {
    const view = await api.import_store(merged);
    lastData = view;
    render(view, { scrollToCurrent: false });
    if (document.getElementById("goalsView").classList.contains("open")) renderGoals();
  }

  async function round() {
    const remote = await getCore();
    if(remote && newSpace() !== (remote.core?.workspace==="start-v1"))
      throw new SyncError("Данные другого пространства. Синхронизация остановлена.");
    const local = await api.export_store();
    const isFresh = !!local.fresh;

    if (!remote) {
      // nothing in the cloud yet: the first device to connect puts its data there
      if (cfg.baseSha) throw new SyncError("Облачный файл не найден. Автоматическая замена отключена.");
      if (isFresh && !newSpace()) throw new SyncError("В облаке пока пусто, а здесь только пример. Сначала подключи устройство со своими целями.");
      const sha = await push(local, null);
      cfg = { ...cfg, baseSha: sha };
      lastFp = fingerprint(local);
      return;
    }

    if (remote.sha === cfg.baseSha && fingerprint(local) === lastFp) return; // nothing new on either side

    const remoteStore = await internalize(remote.core, await localPhotoIndex(local));
    let merged;
    if (isFresh) {
      merged = remoteStore; // the phone's demo goal is not data: take the real thing as it is
    } else if (!newSpace() && !cfg.baseSha && typeof confirmDialog === "function" && LOCAL_MODE && !PREVIEW) {
      const ok = await confirmDialog({
        title: "Заменить цели на телефоне?",
        text: "На телефоне уже есть свои цели. Если подключить синхронизацию, они заменятся данными с компьютера (копия останется на телефоне).",
        yes: "Заменить",
        no: "Отмена",
      });
      if (!ok) throw new SyncError("Подключение отменено");
      merged = remoteStore;
    } else {
      merged = mergeStores(local, remoteStore);
    }

    // Changes from the other device wait while the user is in the middle of editing;
    // pushing our own side never has to wait.

    if (fingerprint(await api.export_store()) !== fingerprint(local)) {
      schedule(1500);
      return false;
    }
    if (fingerprint(merged) !== fingerprint(local)) {
      if (busy()) {schedule(1800);return false;}
      await applyImport(merged);
    }

    let sha = remote.sha;
    if (fingerprint(merged) !== fingerprint(remoteStore)) sha = await push(merged, remote.sha);
    cfg = { ...cfg, baseSha: sha };
    // measured after the import: the store may have tidied the data on its way in
    lastFp = fingerprint(merged);
  }

  async function syncNow() {
    if (!connected()) return;
    if (running) {
      again = true;
      return;
    }
    running = true;
    state.syncing = true;
    refreshUi();
    try {
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          if(await round()===false)break;
          state.error = "";
          state.at = Date.now();
          cfg = { ...cfg, lastSyncAt: state.at };
          await api.set_sync_config(cfg);
          break;
        } catch (e) {
          if (e instanceof Conflict && attempt < 2) {
            remoteCache = null; // someone wrote in between: read again and merge again
            continue;
          }
          throw e;
        }
      }
    } catch (e) {
      state.error = e instanceof SyncError ? e.message : "Не получилось синхронизировать: " + (e.message || e);
    } finally {
      running = false;
      state.syncing = false;
      refreshUi();
      if (again) {
        again = false;
        schedule(500);
      } else if (state.error && connected() && !/Токен|Нет доступа/.test(state.error)) {
        // a dropped connection should heal by itself, not wait for the next poll or a tap
        retryMs = Math.min(retryMs * 2, 120000);
        schedule(retryMs);
      } else if (!state.error) {
        retryMs = 7500;
      }
    }
  }

  function schedule(ms) {
    clearTimeout(debounce);
    debounce = setTimeout(syncNow, ms);
  }

  /* ---------- the "Синхронизация" button in "Мои цели" ---------- */

  const hhmm = (ms) => new Date(ms).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });

  function controlHtml() {
    if (typeof Auth !== "undefined" && Auth.enabled()) return ""; // accounts replace the GitHub link
    const on = connected();
    let body;
    if (!on) {
      body = `
        <div class="remind-row"><span>Связать телефон и компьютер</span></div>
        <p class="remind-note">Цели хранятся в твоём приватном репозитории GitHub и подтягиваются на оба устройства. Вставь токен доступа — один раз на каждом устройстве.</p>
        ${newSpace() && LOCAL_MODE && localStorage.getItem("roadtogoal_sync") ? '<button type="button" class="sync-go" data-act="sync-use">Использовать подключение этого устройства</button><p class="remind-note">Только доступ к GitHub. Старые записи останутся отдельно.</p>' : ""}
        <input type="text" class="sync-repo" placeholder="Репозиторий: ваш-логин/roadtogoal-data" autocomplete="off" autocapitalize="off" spellcheck="false" />
        <input type="password" class="sync-token" placeholder="github_pat_…" autocomplete="off" autocapitalize="off" spellcheck="false" />
        <button type="button" class="sync-go" data-act="sync-connect">Подключить</button>
        <p class="remind-error sync-msg" hidden></p>`;
    } else {
      const line = state.syncing
        ? "Синхронизирую…"
        : state.error
        ? `<span class="sync-err">${esc(state.error)}</span>`
        : state.at || cfg.lastSyncAt
        ? `Синхронизировано в ${hhmm(state.at || cfg.lastSyncAt)}`
        : "Подключено";
      body = `
        <div class="remind-row"><span>${line}</span></div>
        <div class="sync-actions">
          <button type="button" data-act="sync-now">Синхронизировать сейчас</button>
          <button type="button" class="sync-off" data-act="sync-off">Отключить</button>
        </div>`;
    }
    return `
      <div class="remind-wrap sync-wrap">
        <button type="button" class="remind-btn${on && !state.error ? " on" : ""}" data-act="sync-open" title="Синхронизация между телефоном и компьютером">
          <svg viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
            <path d="M4 10a6 6 0 0 1 10.2-4.3L16 7.5M16 10a6 6 0 0 1-10.2 4.3L4 12.5"/><path d="M16 4v3.5h-3.5M4 16v-3.5h3.5"/>
          </svg>
          Синхронизация${on && state.error ? " ⚠" : ""}
        </button>
        <div class="remind-pop">${body}</div>
      </div>`;
  }

  function statusText() {
    if (!connected())return "Подключить синхронизацию";
    if(state.syncing)return "Синхронизация…";
    if(state.error)return "Проверить синхронизацию";
    return state.at ? "Синхронизировано в "+hhmm(state.at) : "Ожидание синхронизации";
  }
  function refreshUi() {
    document.querySelectorAll("[data-sync-state]").forEach(el=>el.textContent=statusText());
    const wrap = document.querySelector(".sync-wrap");
    if (!wrap) return;
    const open = wrap.classList.contains("open");
    const keep = wrap.querySelector(".sync-token") ? wrap.querySelector(".sync-token").value : "";
    const keepRepo = wrap.querySelector(".sync-repo") ? wrap.querySelector(".sync-repo").value : "";
    wrap.outerHTML = controlHtml();
    const fresh = document.querySelector(".sync-wrap");
    if (open) fresh.classList.add("open");
    if (keep && fresh.querySelector(".sync-token")) fresh.querySelector(".sync-token").value = keep;
    if (keepRepo && fresh.querySelector(".sync-repo")) fresh.querySelector(".sync-repo").value = keepRepo;
  }

  function showMsg(text) {
    const m = document.querySelector(".sync-wrap .sync-msg");
    if (!m) return;
    m.textContent = text;
    m.hidden = !text;
  }

  async function connect() {
    const input = document.querySelector(".sync-wrap .sync-token");
    const token = input ? input.value.trim() : "";
    const repoInput = document.querySelector(".sync-wrap .sync-repo");
    const repo = repoInput ? repoInput.value.trim().replace(/^https?:\/\/github\.com\//, "").replace(/\.git$/, "") : "";
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) return showMsg("Укажи репозиторий в виде «логин/название».");
    if (!token) return showMsg("Вставь токен.");
    cfg = { token, repo, baseSha: "", lastSyncAt: 0 };
    showMsg("");
    remoteCache = null;
    lastFp = "";
    state.error = "";
    // check the token before saving it: the repo's folder listing needs read access
    try {
      await verifyPrivate();
    } catch (e) {
      cfg = {};
      return showMsg(e instanceof SyncError ? e.message : "Не получилось проверить токен.");
    }
    await api.set_sync_config(cfg);
    refreshUi();
    await syncNow();
    if (!state.error) bindTriggers();
    if (state.error) {
      // a failed first round (e.g. "connect the computer first") must not leave a half-connected state
      const msg = state.error;
      cfg = {};
      await api.set_sync_config(null);
      state.error = "";
      refreshUi();
      showMsg(msg);
    }
  }

  async function disconnect() {
    if (running) return showMsg("Дождитесь окончания синхронизации.");
    if (!confirm("Отключить синхронизацию на этом устройстве? Записи сохранятся.")) return;
    cfg = {};
    remoteCache = null;
    lastFp = "";
    state.error = "";
    await api.set_sync_config(null);
    refreshUi();
  }

  document.addEventListener("click", (e) => {
    if(e.target.closest("[data-start-sync]")){
      settingsFrom=goalsSection;
      settingsTab="sync";
      openGoals("settings");
      document.querySelector(".sync-wrap")?.classList.add("open");
      return;
    }
    const el = e.target.closest("[data-act^='sync-']");
    if (!el) return;
    const act = el.dataset.act;
    if (act === "sync-open") el.closest(".remind-wrap").classList.toggle("open");
    else if (act === "sync-use" && newSpace() && LOCAL_MODE) {
      const previous=JSON.parse(localStorage.getItem("roadtogoal_sync")||"{}");
      document.querySelector(".sync-token").value=previous.token||"";
      document.querySelector(".sync-repo").value=previous.repo||"";
      connect();
    }
    else if (act === "sync-connect") connect();
    else if (act === "sync-now") syncNow();
    else if (act === "sync-off") disconnect();
  });

  /* ---------- when to sync ---------- */

  function touch() {
    if (connected()) schedule(DEBOUNCE_MS);
  }

  let bound = false;
  function bindTriggers() {
    if (bound) return;
    bound = true;
    setInterval(() => connected() && document.visibilityState === "visible" && syncNow(), POLL_MS);
    document.addEventListener("visibilitychange", () => {
      if (!connected()) return;
      if (document.visibilityState === "visible") schedule(500);
      else syncNow(); // best effort before the phone puts the app to sleep
    });
    window.addEventListener("focus", () => connected() && schedule(500));
    window.addEventListener("online", () => connected() && schedule(250));
  }

  async function start() {
    if (PREVIEW) return;
    cfg = (await api.get_sync_config()) || {};
    refreshUi();
    if (!connected()) return;
    state.at = cfg.lastSyncAt || 0;
    bindTriggers();
    schedule(1500);
  }

  // opens the connection window by itself, for a phone that has nothing of its own yet
  function openSetup() {
    if (connected()) return;
    setTimeout(() => {
      const wrap = document.querySelector(".sync-wrap");
      if (wrap) wrap.classList.add("open");
    }, 350);
  }

  return { statusText, start, touch, syncNow, openSetup, controlHtml, mergeStores, fingerprint, fetchFile };
})();
