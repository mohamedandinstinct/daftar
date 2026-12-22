import pathlib

p = pathlib.Path('notes.html')
t = p.read_text(encoding='utf-8')

# 1) markup: search bar قبل قسم العدّاد
anchor = """  <div class="section">
    <span id="count">No notes</span>"""
assert anchor in t
search_markup = """  <div class="searchwrap">
    <input id="q" type="search" placeholder="Search…" aria-label="Search notes" autocomplete="off" enterkeyhint="search">
    <button id="qClear" class="qclear" type="button" hidden>Clear</button>
  </div>

"""
t = t.replace(anchor, search_markup + anchor, 1)

# 2) CSS
css_anchor = "  .empty{text-align:center;"
assert css_anchor in t
css = """  .searchwrap{display:flex;gap:8px;margin:14px 0 2px}
  .searchwrap input{flex:1 1 auto;min-width:0;min-height:44px;border-radius:12px;border:1px solid rgba(226,190,96,.2);
    background:#141210;color:var(--ink);padding:0 12px;font:inherit;font-size:15px;-webkit-appearance:none}
  .searchwrap input::placeholder{color:#8d8271}
  .searchwrap input::-webkit-search-cancel-button{-webkit-appearance:none}
  .qclear{flex:0 0 auto;min-height:44px;padding:0 14px;border-radius:12px;background:rgba(212,175,55,.14);
    color:#f0dfae;border:1px solid rgba(212,175,55,.36);font:inherit;font-size:13px;font-weight:700}
  mark{background:rgba(212,175,55,.34);color:#fff8e6;border-radius:4px;padding:0 1px}
  .nores{display:block;text-align:center;color:var(--muted);font-size:14px;line-height:1.8;padding:26px 12px}
  .nores b{display:block;color:var(--ink);font-size:15px;margin-bottom:4px}
  .nores button{margin-top:10px;min-height:44px;padding:0 16px;border-radius:12px;background:rgba(212,175,55,.14);
    color:#f0dfae;border:1px solid rgba(212,175,55,.36);font:inherit;font-size:13px;font-weight:700}
"""
t = t.replace(css_anchor, css + css_anchor, 1)

# 3) landscape
land_anchor = "  @media (orientation: landscape) and (max-height: 620px){"
if land_anchor not in t:
    t = t.replace("  .empty{text-align:center;", """  @media (orientation: landscape) and (max-height: 620px){
    header{padding:8px 16px 4px}
    main{padding:4px 14px calc(20px + env(safe-area-inset-bottom))}
    textarea{min-height:56px}
    .composer{padding:10px 12px}
  }

  .empty{text-align:center;""", 1)

# 4) render: فلترة + تظليل
old_head = """  function render(){
    var notes = load();
    list.innerHTML = '';
    notes.forEach(function(n){"""
new_head = """  var query = '';
  function norm(s){ return String(s || '').toLowerCase(); }
  function appendHL(parent, text, q){
    if (!q) { parent.textContent = text; return; }
    var lower = norm(text), i = 0, idx;
    while ((idx = lower.indexOf(q, i)) >= 0) {
      if (idx > i) parent.appendChild(document.createTextNode(text.slice(i, idx)));
      var m = document.createElement('mark');
      m.textContent = text.slice(idx, idx + q.length);
      parent.appendChild(m);
      i = idx + q.length;
    }
    if (i < text.length) parent.appendChild(document.createTextNode(text.slice(i)));
  }

  function render(){
    var all = load();
    var q = norm(query).trim();
    var notes = q ? all.filter(function(n){ return norm(n.text).indexOf(q) >= 0; }) : all;
    list.innerHTML = '';
    notes.forEach(function(n){"""
assert old_head in t
t = t.replace(old_head, new_head, 1)

old_text = """      if (n.text) {
        var t = document.createElement('div');
        t.className = 'note-text';
        t.textContent = n.text;
        body.appendChild(t);
      }"""
new_text = """      if (n.text) {
        var t = document.createElement('div');
        t.className = 'note-text';
        appendHL(t, n.text, q);
        body.appendChild(t);
      }"""
assert old_text in t
t = t.replace(old_text, new_text, 1)

old_tail = """    var n = notes.length;
    count.textContent = n === 0 ? 'No notes' : (n === 1 ? '1 note' : n + ' notes');
    empty.style.display = n ? 'none' : 'block';"""
new_tail = """    var n = notes.length;
    if (q) {
      count.textContent = n + ' of ' + all.length + (all.length === 1 ? ' note' : ' notes');
    } else {
      count.textContent = n === 0 ? 'No notes' : (n === 1 ? '1 note' : n + ' notes');
    }
    empty.style.display = n ? 'none' : 'block';
    if (!n && q) {
      empty.innerHTML = '';
      var box = document.createElement('div');
      box.className = 'nores';
      var b = document.createElement('b');
      b.textContent = 'No notes match "' + query.trim() + '"';
      var hint = document.createElement('span');
      hint.textContent = 'Try another word, or clear the search.';
      var clr = document.createElement('button');
      clr.type = 'button';
      clr.textContent = 'Clear search';
      clr.addEventListener('click', function(){ setQuery(''); });
      box.appendChild(b); box.appendChild(hint); box.appendChild(clr);
      empty.appendChild(box);
      empty.style.display = 'block';
    }"""
assert old_tail in t
t = t.replace(old_tail, new_tail, 1)

# 5) البحث: ربط + setQuery
anchor2 = "  renderPending();\n  syncAdd();"
assert anchor2 in t
wiring = """  /* ---------- البحث ---------- */
  var qEl = document.getElementById('q');
  var qClear = document.getElementById('qClear');
  function setQuery(v){
    query = String(v || '');
    if (qEl.value !== query) qEl.value = query;
    qClear.hidden = !query;
    render();
  }
  var qTimer = null;
  qEl.addEventListener('input', function(){
    if (qTimer) clearTimeout(qTimer);
    var v = qEl.value;
    qTimer = setTimeout(function(){ setQuery(v); }, 40);   // فوري عمليًا، وبيخفف الرسم مع ملاحظات كتير
  });
  qEl.addEventListener('keydown', function(e){ if (e.key === 'Escape') setQuery(''); });
  qClear.addEventListener('click', function(){ setQuery(''); qEl.focus(); });
  try {
    var pre = new URLSearchParams(location.search).get('q');
    if (pre) setQuery(pre);
  } catch(e){}

  renderPending();
  syncAdd();"""
t = t.replace(anchor2, wiring, 1)

p.write_text(t, encoding='utf-8')
print('notes patched')
