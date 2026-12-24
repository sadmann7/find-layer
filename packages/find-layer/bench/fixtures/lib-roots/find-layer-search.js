// src/search/engine.ts
function engine(post) {
  const CHUNK = 2e4;
  const MAX_CHARS = 8 * 1024 * 1024;
  let chunks = [];
  let total = 0;
  let revision = 0;
  let cacheKey = "";
  let counts = [];
  const paused = /* @__PURE__ */ new Set();
  function makeChunk(part) {
    const starts = new Int32Array(part.length);
    let at2 = 0;
    for (let i = 0; i < part.length; i++) {
      starts[i] = at2;
      at2 += part[i].length + 1;
    }
    return {
      text: part.join("\n"),
      lower: void 0,
      starts,
      rows: part.length
    };
  }
  function makeChunks(lines, size = CHUNK) {
    const parts = [];
    function split(start, end) {
      let chars = end - start - 1;
      for (let i = start; i < end; i++) {
        chars += lines[i].length;
        if (chars > MAX_CHARS && end - start > 1) {
          const mid = start + Math.floor((end - start) / 2);
          split(start, mid);
          split(mid, end);
          return;
        }
      }
      parts.push(makeChunk(lines.slice(start, end)));
    }
    for (let i = 0; i < lines.length; i += size)
      split(i, Math.min(i + size, lines.length));
    return parts;
  }
  function splice(start, removed, added) {
    let first = 0;
    while (first < chunks.length && start >= chunks[first].rows)
      start -= chunks[first++].rows;
    const append = first === chunks.length;
    if (append && first && chunks[first - 1].rows < CHUNK)
      start = chunks[--first].rows;
    let last = first;
    let end = start + removed;
    while (last < chunks.length && end > chunks[last].rows)
      end -= chunks[last++].rows;
    const left = chunks[first]?.text.split("\n") ?? [];
    const right = last === first ? left : chunks[last]?.text.split("\n") ?? [];
    const lines = left.slice(0, start).concat(added, right.slice(end));
    const count2 = Math.max(1, Math.ceil(lines.length / CHUNK));
    const size = append ? CHUNK : Math.ceil(lines.length / count2);
    chunks = chunks.slice(0, first).concat(makeChunks(lines, size), chunks.slice(last + 1));
    total += added.length - removed;
    cacheKey = "";
  }
  function fold(text) {
    const lower = text.toLowerCase();
    if (lower.length === text.length) return lower;
    let out = "";
    let offset = 0;
    for (const c of text) {
      const size = c.toLowerCase().length;
      out += size === c.length ? lower.slice(offset, offset + size) : c;
      offset += size;
    }
    return out;
  }
  function hay(chunk, matchCase) {
    if (matchCase) return chunk.text;
    if (chunk.lower === void 0) chunk.lower = fold(chunk.text);
    return chunk.lower;
  }
  function countIn(chunk, needle, matchCase) {
    if (!needle) return 0;
    const text = hay(chunk, matchCase);
    let n = 0;
    for (let k = text.indexOf(needle); k >= 0; k = text.indexOf(needle, k + needle.length))
      n++;
    return n;
  }
  function needleOf(query, matchCase) {
    if (/[\n\t]/.test(query)) return "";
    return matchCase ? query : fold(query);
  }
  function locate(chunk, first, offset, length) {
    const starts = chunk.starts;
    let lo = 0;
    let hi = chunk.rows - 1;
    while (lo < hi) {
      const mid = lo + hi + 1 >> 1;
      if (starts[mid] <= offset) lo = mid;
      else hi = mid - 1;
    }
    const rowStart = starts[lo];
    let cell = 0;
    let cellStart = rowStart;
    for (let k = rowStart; k < offset; k++) {
      if (chunk.text.charCodeAt(k) === 9) {
        cell++;
        cellStart = k + 1;
      }
    }
    return {
      row: first + lo,
      cell,
      start: offset - cellStart,
      end: offset - cellStart + length,
      revision
    };
  }
  async function count(id, query, matchCase) {
    const needle = needleOf(query, matchCase);
    const key = needle + "\0" + matchCase;
    if (!needle) {
      post({ id, type: "done", count: 0, scanned: total, total, revision });
      return;
    }
    if (key === cacheKey) {
      post({
        id,
        type: "done",
        count: counts.reduce((a, b) => a + b, 0),
        scanned: total,
        total,
        revision
      });
      return;
    }
    const snapshot = chunks;
    const version = revision;
    const rows = total;
    let next = [];
    let found = 0;
    let scanned = 0;
    let last = Date.now();
    for (const chunk of snapshot) {
      const n = countIn(chunk, needle, matchCase);
      scanned += chunk.rows;
      next.push(n);
      found += n;
      if (Date.now() - last > 16) {
        paused.add(id);
        post({
          id,
          type: "progress",
          count: found,
          scanned,
          total: rows,
          revision: version
        });
        await new Promise((r) => setTimeout(r, 0));
        if (!paused.delete(id)) return;
        last = Date.now();
      }
    }
    if (snapshot !== chunks) {
      const known = new Map(snapshot.map((chunk, i) => [chunk, next[i]]));
      next = chunks.map(
        (chunk) => known.get(chunk) ?? countIn(chunk, needle, matchCase)
      );
      found = next.reduce((a, b) => a + b, 0);
    }
    counts = next;
    cacheKey = key;
    post({ id, type: "done", count: found, scanned: total, total, revision });
  }
  function ensureCounts(query, matchCase) {
    const needle = needleOf(query, matchCase);
    const key = needle + "\0" + matchCase;
    if (key !== cacheKey) {
      counts = chunks.map((chunk) => countIn(chunk, needle, matchCase));
      cacheKey = key;
    }
    return needle;
  }
  function at(id, query, matchCase, n) {
    const needle = ensureCounts(query, matchCase);
    let c = 0;
    let first = 0;
    while (c < chunks.length && n >= counts[c]) {
      first += chunks[c].rows;
      n -= counts[c++];
    }
    if (c >= chunks.length || !needle) return post({ id, type: "match" });
    const text = hay(chunks[c], matchCase);
    let k = text.indexOf(needle);
    for (; n > 0 && k >= 0; n--) k = text.indexOf(needle, k + needle.length);
    if (k < 0) return post({ id, type: "match" });
    post({ id, type: "match", ...locate(chunks[c], first, k, needle.length) });
  }
  function atRow(id, query, matchCase, row) {
    const needle = ensureCounts(query, matchCase);
    let index = 0;
    row = Math.max(0, row);
    let c = 0;
    while (c < chunks.length && row >= chunks[c].rows) {
      row -= chunks[c].rows;
      index += counts[c++];
    }
    if (c < chunks.length && needle) {
      const chunk = chunks[c];
      const from = chunk.starts[row];
      const text = hay(chunk, matchCase);
      for (let k = text.indexOf(needle); k >= 0 && k < from; k = text.indexOf(needle, k + needle.length))
        index++;
    }
    post({ id, type: "index", index, revision });
  }
  return function receive(msg) {
    switch (msg.type) {
      case "load":
        revision = msg.revision ?? revision + 1;
        chunks = makeChunks(msg.lines ?? []);
        total = msg.lines?.length ?? 0;
        cacheKey = "";
        break;
      case "splice":
        revision = msg.revision ?? revision + 1;
        splice(msg.start ?? 0, msg.removed ?? 0, msg.lines ?? []);
        break;
      case "count":
        void count(msg.id, msg.query ?? "", !!msg.matchCase);
        break;
      case "at":
        at(msg.id, msg.query ?? "", !!msg.matchCase, msg.n ?? 0);
        break;
      case "atRow":
        atRow(msg.id, msg.query ?? "", !!msg.matchCase, msg.row ?? 0);
        break;
      case "cancel":
        paused.delete(msg.id);
        break;
    }
  };
}

// src/search/worker-source.ts
var workerSource = '"use strict";(()=>{function A(h){let s=[],g=0,d=0,w="",m=[],k=new Set;function K(n){let e=new Int32Array(n.length),i=0;for(let t=0;t<n.length;t++)e[t]=i,i+=n[t].length+1;return{text:n.join(`\n`),lower:void 0,starts:e,rows:n.length}}function M(n,e=2e4){let i=[];function t(o,r){let l=r-o-1;for(let a=o;a<r;a++)if(l+=n[a].length,l>8388608&&r-o>1){let c=o+Math.floor((r-o)/2);t(o,c),t(c,r);return}i.push(K(n.slice(o,r)))}for(let o=0;o<n.length;o+=e)t(o,Math.min(o+e,n.length));return i}function N(n,e,i){let t=0;for(;t<s.length&&n>=s[t].rows;)n-=s[t++].rows;let o=t===s.length;o&&t&&s[t-1].rows<2e4&&(n=s[--t].rows);let r=t,l=n+e;for(;r<s.length&&l>s[r].rows;)l-=s[r++].rows;let a=s[t]?.text.split(`\n`)??[],c=r===t?a:s[r]?.text.split(`\n`)??[],f=a.slice(0,n).concat(i,c.slice(l)),u=Math.max(1,Math.ceil(f.length/2e4)),x=o?2e4:Math.ceil(f.length/u);s=s.slice(0,t).concat(M(f,x),s.slice(r+1)),g+=i.length-e,w=""}function E(n){let e=n.toLowerCase();if(e.length===n.length)return e;let i="",t=0;for(let o of n){let r=o.toLowerCase().length;i+=r===o.length?e.slice(t,t+r):o,t+=r}return i}function v(n,e){return e?n.text:(n.lower===void 0&&(n.lower=E(n.text)),n.lower)}function C(n,e,i){if(!e)return 0;let t=v(n,i),o=0;for(let r=t.indexOf(e);r>=0;r=t.indexOf(e,r+e.length))o++;return o}function O(n,e){return/[\\n\\t]/.test(n)?"":e?n:E(n)}function S(n,e,i,t){let o=n.starts,r=0,l=n.rows-1;for(;r<l;){let u=r+l+1>>1;o[u]<=i?r=u:l=u-1}let a=o[r],c=0,f=a;for(let u=a;u<i;u++)n.text.charCodeAt(u)===9&&(c++,f=u+1);return{row:e+r,cell:c,start:i-f,end:i-f+t,revision:d}}async function U(n,e,i){let t=O(e,i),o=t+"\\0"+i;if(!t){h({id:n,type:"done",count:0,scanned:g,total:g,revision:d});return}if(o===w){h({id:n,type:"done",count:m.reduce((p,b)=>p+b,0),scanned:g,total:g,revision:d});return}let r=s,l=d,a=g,c=[],f=0,u=0,x=Date.now();for(let p of r){let b=C(p,t,i);if(u+=p.rows,c.push(b),f+=b,Date.now()-x>16){if(k.add(n),h({id:n,type:"progress",count:f,scanned:u,total:a,revision:l}),await new Promise(y=>setTimeout(y,0)),!k.delete(n))return;x=Date.now()}}if(r!==s){let p=new Map(r.map((b,y)=>[b,c[y]]));c=s.map(b=>p.get(b)??C(b,t,i)),f=c.reduce((b,y)=>b+y,0)}m=c,w=o,h({id:n,type:"done",count:f,scanned:g,total:g,revision:d})}function R(n,e){let i=O(n,e),t=i+"\\0"+e;return t!==w&&(m=s.map(o=>C(o,i,e)),w=t),i}function L(n,e,i,t){let o=R(e,i),r=0,l=0;for(;r<s.length&&t>=m[r];)l+=s[r].rows,t-=m[r++];if(r>=s.length||!o)return h({id:n,type:"match"});let a=v(s[r],i),c=a.indexOf(o);for(;t>0&&c>=0;t--)c=a.indexOf(o,c+o.length);if(c<0)return h({id:n,type:"match"});h({id:n,type:"match",...S(s[r],l,c,o.length)})}function D(n,e,i,t){let o=R(e,i),r=0;t=Math.max(0,t);let l=0;for(;l<s.length&&t>=s[l].rows;)t-=s[l].rows,r+=m[l++];if(l<s.length&&o){let a=s[l],c=a.starts[t],f=v(a,i);for(let u=f.indexOf(o);u>=0&&u<c;u=f.indexOf(o,u+o.length))r++}h({id:n,type:"index",index:r,revision:d})}return function(e){switch(e.type){case"load":d=e.revision??d+1,s=M(e.lines??[]),g=e.lines?.length??0,w="";break;case"splice":d=e.revision??d+1,N(e.start??0,e.removed??0,e.lines??[]);break;case"count":U(e.id,e.query??"",!!e.matchCase);break;case"at":L(e.id,e.query??"",!!e.matchCase,e.n??0);break;case"atRow":D(e.id,e.query??"",!!e.matchCase,e.row??0);break;case"cancel":k.delete(e.id);break}}}var H=globalThis,I=A(h=>H.postMessage(h));H.addEventListener("message",h=>I(h.data));})();\n';

// src/search/index.ts
var lineOf = (text) => (typeof text === "string" ? [text] : text).map((cell) => cell.replace(/[\t\n\r]/g, " ")).join("	");
function createLocalSource(options) {
  const { getText } = options;
  let count = options.count;
  let nextId = 1;
  let destroyed = false;
  const waiting = /* @__PURE__ */ new Map();
  const receiveReply = (reply) => waiting.get(reply.id)?.onReply(reply);
  let send;
  let worker;
  let blobUrl;
  function useMainThread() {
    const receive = engine((reply) => queueMicrotask(() => receiveReply(reply)));
    send = (msg) => receive(msg);
  }
  function stopWorker() {
    if (!worker) return;
    worker.onmessage = null;
    worker.onerror = null;
    worker.onmessageerror = null;
    worker.terminate();
    worker = void 0;
  }
  function failWorker(reason) {
    if (!worker) return;
    stopWorker();
    useMainThread();
    const error = new Error(
      `find-layer: the search worker failed (${reason}); searching on the main thread from now on`
    );
    for (const entry of [...waiting.values()]) entry.reject(error);
    if (loading) restart = true;
    else load();
  }
  if (!options.mainThread && typeof Worker !== "undefined") {
    try {
      let url = options.workerUrl;
      if (!url) {
        if (!workerSource)
          throw new Error("find-layer: built without its worker");
        blobUrl = URL.createObjectURL(
          new Blob([workerSource], { type: "text/javascript" })
        );
        url = blobUrl;
      }
      worker = new Worker(url);
      worker.onmessage = (event) => receiveReply(event.data);
      worker.onerror = (event) => {
        event.preventDefault();
        failWorker(event.message || "error");
      };
      worker.onmessageerror = () => failWorker("messageerror");
      send = (msg) => worker.postMessage(msg);
    } catch {
      worker = void 0;
      useMainThread();
    }
  } else {
    useMainThread();
  }
  const lines = (from, n) => {
    const out = new Array(n);
    for (let i = 0; i < n; i++) out[i] = lineOf(getText(from + i));
    return out;
  };
  const SLICE = 25e3;
  let loaded = 0;
  let loading = false;
  let restart = false;
  let ready = Promise.resolve();
  let failure;
  const yieldTask = () => new Promise((resolve) => setTimeout(resolve, 0));
  function load() {
    if (loading) {
      restart = true;
      return;
    }
    loading = true;
    failure = void 0;
    ready = (async () => {
      do {
        restart = false;
        loaded = Math.min(count, SLICE);
        send({ type: "load", lines: lines(0, loaded) });
        while (loaded < count && !restart) {
          await yieldTask();
          if (destroyed) return;
          if (restart || loaded >= count) break;
          const n = Math.min(SLICE, count - loaded);
          send({
            type: "splice",
            start: loaded,
            removed: 0,
            lines: lines(loaded, n)
          });
          loaded += n;
        }
      } while (restart);
      loading = false;
    })().catch((error) => {
      loading = false;
      if (destroyed) return;
      if (restart) return load();
      failure = { error };
      for (const [id, entry] of waiting) {
        send({ type: "cancel", id });
        entry.reject(error);
      }
    });
  }
  load();
  async function whenReady(run) {
    let current;
    do {
      current = ready;
      await current;
    } while (current !== ready);
    run();
  }
  function edit(start, remove, add) {
    if (restart || loading && start >= loaded) return;
    const removed = loading ? Math.min(remove, loaded - start) : remove;
    send({ type: "splice", start, removed, lines: lines(start, add) });
    loaded += add - removed;
  }
  function request(msg, signal, onReply) {
    if (destroyed)
      return Promise.reject(new DOMException("Destroyed", "AbortError"));
    if (failure && !signal.aborted) return Promise.reject(failure.error);
    const id = nextId++;
    return new Promise((resolve, reject) => {
      const finish = () => {
        waiting.delete(id);
        signal.removeEventListener("abort", abort);
      };
      const abort = () => {
        finish();
        send({ type: "cancel", id });
        reject(signal.reason ?? new DOMException("Aborted", "AbortError"));
      };
      if (signal.aborted) return abort();
      signal.addEventListener("abort", abort);
      let dataset;
      function dispatch() {
        void whenReady(() => {
          if (!waiting.has(id)) return;
          dataset = ready;
          send({ ...msg, id });
        });
      }
      waiting.set(id, {
        onReply: (reply) => {
          if (dataset !== ready) {
            if (reply.type !== "progress") dispatch();
            return;
          }
          onReply(reply, (value) => {
            finish();
            resolve(value);
          });
        },
        reject: (error) => {
          finish();
          reject(error);
        }
      });
      dispatch();
    });
  }
  return {
    count(query, opts, onProgress, signal) {
      return request(
        { type: "count", query, matchCase: opts.matchCase },
        signal,
        (reply, resolve) => {
          const p = {
            count: reply.count ?? 0,
            scanned: reply.scanned ?? 0,
            total: reply.total ?? count,
            done: reply.type === "done"
          };
          onProgress(p);
          if (p.done) resolve(p.count);
        }
      );
    },
    at(query, opts, n, signal) {
      return request(
        { type: "at", query, matchCase: opts.matchCase, n },
        signal,
        (reply, resolve) => resolve(
          reply.row === void 0 ? void 0 : {
            row: reply.row,
            cell: reply.cell,
            start: reply.start,
            end: reply.end
          }
        )
      );
    },
    indexAtRow(query, opts, row, signal) {
      return request(
        { type: "atRow", query, matchCase: opts.matchCase, row },
        signal,
        (reply, resolve) => resolve(reply.index ?? 0)
      );
    },
    update(index) {
      if (destroyed || index < 0 || index >= count) return;
      edit(index, 1, 1);
    },
    insert(index, n = 1) {
      if (destroyed) return;
      count += n;
      edit(index, 0, n);
    },
    remove(index, n = 1) {
      if (destroyed) return;
      index = Math.max(0, index);
      n = Math.min(n, count - index);
      if (n <= 0) return;
      count -= n;
      edit(index, n, 0);
    },
    reset(next) {
      if (destroyed) return;
      count = next;
      load();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      const error = new DOMException("Destroyed", "AbortError");
      for (const [id, entry] of waiting) {
        if (!worker) send({ type: "cancel", id });
        entry.reject(error);
      }
      stopWorker();
      if (blobUrl) URL.revokeObjectURL(blobUrl);
    }
  };
}
function precedes(a, b) {
  return a.cell < b.cell || a.cell === b.cell && a.start < b.start;
}
var searchOrder = /* @__PURE__ */ new WeakMap();
function isFindShortcut(e) {
  return (e.metaKey || e.ctrlKey) && !e.altKey && (e.key === "f" || e.key === "F");
}
function createAppSearch(options) {
  const { source, scrollToRow, layer, onChange, recountDelay = 300 } = options;
  const opts = { matchCase: options.matchCase };
  let controller = new AbortController();
  let navigation;
  let restoring;
  let recountTimer;
  let counting = false;
  let edited = false;
  const state = {
    query: "",
    count: 0,
    done: true,
    scanned: 0,
    total: 0,
    index: -1,
    match: void 0,
    stale: false
  };
  const emit = () => onChange?.({ ...state });
  const doc = layer?.element.ownerDocument;
  const target = doc?.defaultView ?? doc;
  const id = /* @__PURE__ */ Symbol();
  const order = (doc && searchOrder.get(doc)) ?? [];
  if (doc) searchOrder.set(doc, order);
  function forget() {
    const index = order.indexOf(id);
    if (index !== -1) order.splice(index, 1);
  }
  function handoff(event) {
    const m = state.match;
    if (!doc || !layer || !m || event.defaultPrevented || !isFindShortcut(event) || order.at(-1) !== id)
      return;
    layer.select(m.row, m.cell, m.start, m.end);
    layer.focusRow(m.row);
  }
  target?.addEventListener("keydown", handoff);
  function cancel() {
    clearTimeout(recountTimer);
    recountTimer = void 0;
    controller.abort();
    navigation = void 0;
    restoring = void 0;
    counting = false;
    edited = false;
  }
  function scheduleRecount() {
    if (counting || !edited) return;
    recountTimer ??= setTimeout(
      () => void recount().catch(() => {
      }),
      recountDelay
    );
  }
  async function runCount(signal, run) {
    counting = true;
    try {
      await run();
    } catch (error) {
      if (!signal.aborted) throw error;
    } finally {
      if (!signal.aborted) {
        counting = false;
        scheduleRecount();
      }
    }
  }
  async function find(query) {
    cancel();
    controller = new AbortController();
    const { signal } = controller;
    Object.assign(state, {
      query,
      count: 0,
      done: !query,
      scanned: 0,
      index: -1,
      match: void 0,
      stale: false
    });
    emit();
    if (!query || signal.aborted) return;
    await runCount(
      signal,
      () => source.count(
        query,
        opts,
        (p) => {
          if (signal.aborted) return;
          Object.assign(state, {
            count: p.count,
            scanned: p.scanned,
            total: p.total,
            done: p.done
          });
          emit();
        },
        signal
      )
    );
  }
  async function locate(restore, count, signal, interrupted) {
    const { query } = state;
    const before = await source.indexAtRow(query, opts, restore.row, signal);
    if (interrupted()) return;
    let index = Math.min(before, count - 1);
    let match = await source.at(query, opts, index, signal);
    if (interrupted()) return;
    if (match?.row === restore.row && index + 1 < count && precedes(match, restore)) {
      let lo = index + 1;
      let hi = await source.indexAtRow(query, opts, restore.row + 1, signal);
      if (interrupted()) return;
      while (lo < hi) {
        const mid = Math.floor((lo + hi) / 2);
        const candidate = await source.at(query, opts, mid, signal);
        if (interrupted()) return;
        if (candidate?.row !== restore.row) break;
        const distance = Math.abs(candidate.cell - restore.cell) - Math.abs(match.cell - restore.cell);
        if (distance < 0 || distance === 0 && Math.abs(candidate.start - restore.start) < Math.abs(match.start - restore.start)) {
          match = candidate;
          index = mid;
        }
        if (candidate.cell === restore.cell && candidate.start === restore.start)
          break;
        if (precedes(candidate, restore)) lo = mid + 1;
        else hi = mid;
      }
    }
    return { index, match };
  }
  function navigate(target2) {
    const { query } = state;
    const { signal } = controller;
    if (!query || !(state.count || state.stale) || signal.aborted)
      return Promise.resolve(void 0);
    const result = (navigation ?? Promise.resolve()).then(async () => {
      if (signal.aborted) return;
      try {
        let index;
        if (typeof target2 === "number") index = target2;
        else if (state.index >= 0)
          index = state.index + (target2 === "next" ? 1 : -1);
        else {
          const row = layer?.rowOfSelection();
          const forward = target2 === "next";
          const before = row === void 0 ? 0 : await source.indexAtRow(
            query,
            opts,
            row + (forward ? 1 : 0),
            signal
          );
          if (signal.aborted) return;
          index = forward ? before : before - 1;
        }
        const isCounted = index >= 0 && index < state.count;
        let match = isCounted ? await source.at(query, opts, index, signal) : void 0;
        if (signal.aborted) return;
        if (!match) {
          const count = state.stale ? await source.count(query, opts, () => {
          }, signal) : state.count;
          if (signal.aborted) return;
          state.count = count;
          if (!count) return;
          if (typeof target2 === "number")
            index = (index % count + count) % count;
          else if (index < 0 || index >= count)
            index = target2 === "next" ? 0 : count - 1;
          match = await source.at(query, opts, index, signal);
          if (signal.aborted || !match) return;
        }
        Object.assign(state, { index, match });
        restoring = void 0;
        if (doc) {
          forget();
          order.push(id);
        }
        emit();
        if (signal.aborted) return match;
        await scrollToRow(match.row);
        if (signal.aborted) return;
        if (order.at(-1) === id)
          layer?.select(match.row, match.cell, match.start, match.end);
        return match;
      } catch (error) {
        if (!signal.aborted) throw error;
      }
    });
    navigation = result.then(
      () => {
      },
      () => {
      }
    );
    return result;
  }
  function recount() {
    const { signal } = controller;
    recountTimer = void 0;
    return runCount(signal, async () => {
      const fresh = { count: 0, done: true, scanned: 0, total: 0 };
      let place;
      let pending;
      const interrupted = () => signal.aborted || pending !== navigation;
      do {
        pending = navigation;
        await pending;
        if (interrupted()) continue;
        edited = false;
        fresh.count = await source.count(
          state.query,
          opts,
          ({ scanned, total }) => Object.assign(fresh, { scanned, total }),
          signal
        );
        if (interrupted()) continue;
        restoring ??= state.match;
        place = fresh.count && restoring ? await locate(restoring, fresh.count, signal, interrupted) : { index: -1, match: void 0 };
      } while (!signal.aborted && pending !== navigation);
      if (signal.aborted) return;
      Object.assign(state, fresh, place, { stale: edited });
      if (!edited) restoring = void 0;
      emit();
    });
  }
  return {
    get state() {
      return { ...state };
    },
    find,
    search: find,
    next: () => navigate("next"),
    prev: () => navigate("prev"),
    goTo: navigate,
    invalidate() {
      if (!state.query) return;
      state.stale = true;
      edited = true;
      scheduleRecount();
      emit();
    },
    toParams() {
      const p = new URLSearchParams();
      if (state.query) p.set("find", state.query);
      if (state.index >= 0) p.set("match", String(state.index + 1));
      return p;
    },
    clear() {
      cancel();
      if (order.at(-1) === id) order.length = 0;
      else forget();
      Object.assign(state, {
        query: "",
        count: 0,
        done: true,
        scanned: 0,
        index: -1,
        match: void 0,
        stale: false
      });
      emit();
    },
    destroy() {
      cancel();
      forget();
      target?.removeEventListener("keydown", handoff);
      source.destroy?.();
    }
  };
}
function onFindHint(target, callback) {
  const key = (event) => {
    if (isFindShortcut(event)) callback("shortcut");
  };
  const reveal = () => callback("reveal");
  target.addEventListener("keydown", key, true);
  target.addEventListener("beforematch", reveal, true);
  return () => {
    target.removeEventListener("keydown", key, true);
    target.removeEventListener("beforematch", reveal, true);
  };
}
export {
  createAppSearch,
  createLocalSource,
  onFindHint
};
