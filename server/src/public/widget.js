/* Lumen website chat widget (phase X). Paste on your site:
 *   <script src="https://YOUR-LUMEN-API/widget.js" data-key="wk_..." async></script>
 * A chat button appears in the corner. Everything is drawn inside a Shadow DOM (the site's styles
 * are untouched) and every message is shown as plain text (nothing from a reply runs as HTML).
 * The conversation stays in this browser tab only (sessionStorage).
 * data-position="left" puts it in the bottom-left corner (if something already sits bottom-right). */
(function () {
  var script = document.currentScript;
  var key = script && script.getAttribute('data-key');
  if (!key || window.__lumenWidget) return;
  window.__lumenWidget = true;
  var api = new URL(script.src).origin;
  var store = 'lumen-widget:' + key;
  var side = script.getAttribute('data-position') === 'left' ? 'left' : 'right';

  function start() {
    fetch(api + '/api/widget/' + encodeURIComponent(key) + '/config')
      .then(function (r) { return r.ok ? r.json() : Promise.reject(r); })
      .then(build)
      .catch(function () { /* not set up for this site: show nothing */ });
  }

  function build(cfg) {
    var host = document.createElement('div');
    host.setAttribute('data-lumen-widget', '');
    document.body.appendChild(host);
    var root = host.attachShadow({ mode: 'open' });
    var c = cfg.color || '#f59e0b';
    root.innerHTML = '<style>'
      + ':host{all:initial}*{box-sizing:border-box;font-family:system-ui,-apple-system,"Segoe UI",Roboto,"Noto Sans Bengali","Noto Sans Devanagari",sans-serif}'
      + '.btn{position:fixed;' + side + ':20px;bottom:20px;width:56px;height:56px;border-radius:50%;border:0;background:' + c + ';color:#111;font-size:26px;cursor:pointer;box-shadow:0 4px 16px rgba(0,0,0,.25);z-index:2147483646}'
      + '.panel{position:fixed;' + side + ':20px;bottom:88px;width:min(360px,calc(100vw - 40px));height:min(520px,calc(100vh - 120px));background:#fff;color:#1c1917;border-radius:16px;box-shadow:0 8px 32px rgba(0,0,0,.25);display:none;flex-direction:column;overflow:hidden;z-index:2147483647}'
      + '.panel.open{display:flex}.head{background:' + c + ';color:#111;padding:12px 14px;font-weight:600;display:flex;align-items:center;gap:8px}.head button{margin-left:auto;background:none;border:0;font-size:18px;cursor:pointer}'
      + '.log{flex:1;overflow-y:auto;padding:12px;display:flex;flex-direction:column;gap:8px;font-size:14px;line-height:1.45}'
      + '.m{max-width:85%;padding:8px 11px;border-radius:14px;white-space:pre-wrap;word-wrap:break-word}.u{align-self:flex-end;background:#f5f5f4}.a{align-self:flex-start;background:#fef3c7}'
      + '.src{font-size:11px;color:#78716c;margin-top:4px}.err{align-self:center;color:#b91c1c;font-size:12px;text-align:center}'
      + 'form{display:flex;gap:6px;padding:10px;border-top:1px solid #e7e5e4}input{flex:1;border:1px solid #d6d3d1;border-radius:10px;padding:9px 10px;font-size:14px}'
      + 'form button{border:0;border-radius:10px;padding:0 14px;background:' + c + ';font-weight:600;cursor:pointer}form button:disabled{opacity:.5}'
      + '.foot{font-size:10px;color:#a8a29e;text-align:center;padding:0 0 6px}'
      + '</style>'
      + '<button class="btn" type="button" aria-label="Open chat"></button>'
      + '<div class="panel" role="dialog" aria-label=""><div class="head"><span class="title"></span><button type="button" aria-label="Close chat">✕</button></div>'
      + '<div class="log" aria-live="polite"></div>'
      + '<form><input aria-label="Your question" maxlength="2000" placeholder="Type your question…"><button type="submit">Send</button></form>'
      + '<div class="foot">AI answers can be wrong. Powered by Lumen</div></div>';
    var btn = root.querySelector('.btn');
    var panel = root.querySelector('.panel');
    var log = root.querySelector('.log');
    var form = root.querySelector('form');
    var input = root.querySelector('input');
    var send = root.querySelector('form button');
    btn.textContent = cfg.emoji || '💬';
    panel.setAttribute('aria-label', cfg.name);
    root.querySelector('.title').textContent = (cfg.emoji || '💬') + ' ' + cfg.name;
    var messages = [];
    try { messages = JSON.parse(sessionStorage.getItem(store) || '[]'); } catch (e) { messages = []; }

    function bubble(role, text, sources) {
      var d = document.createElement('div');
      d.className = 'm ' + (role === 'user' ? 'u' : 'a');
      d.textContent = String(text).replace(/\*\*(.+?)\*\*/g, '$1').replace(/^#+\s*/gm, '');
      if (sources && sources.length) {
        var s = document.createElement('div');
        s.className = 'src';
        s.textContent = 'From: ' + sources.map(function (x) { return x.name + (x.page ? ' (p. ' + x.page + ')' : ''); }).join(', ');
        d.appendChild(s);
      }
      log.appendChild(d);
      log.scrollTop = log.scrollHeight;
      return d;
    }
    function render() {
      log.textContent = '';
      bubble('assistant', cfg.greeting);
      messages.forEach(function (m) { bubble(m.role, m.text, m.sources); });
    }
    function save() { try { sessionStorage.setItem(store, JSON.stringify(messages.slice(-30))); } catch (e) { /* private mode */ } }

    btn.addEventListener('click', function () { panel.classList.toggle('open'); if (panel.classList.contains('open')) { render(); input.focus(); } });
    root.querySelector('.head button').addEventListener('click', function () { panel.classList.remove('open'); btn.focus(); });
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var text = input.value.trim();
      if (!text || send.disabled) return;
      input.value = '';
      messages.push({ role: 'user', text: text });
      bubble('user', text);
      var wait = bubble('assistant', '…');
      send.disabled = true;
      fetch(api + '/api/widget/' + encodeURIComponent(key) + '/chat', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: messages.slice(-12).map(function (m) { return { role: m.role, text: m.text }; }) }),
      }).then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
        .then(function (res) {
          wait.remove();
          if (!res.ok) {
            messages.pop();
            var er = document.createElement('div');
            er.className = 'err';
            er.textContent = (res.j && res.j.error && res.j.error.message) || 'Something went wrong. Try again.';
            log.appendChild(er);
            return;
          }
          messages.push({ role: 'assistant', text: res.j.reply, sources: res.j.sources });
          bubble('assistant', res.j.reply, res.j.sources);
          save();
        })
        .catch(function () { wait.remove(); messages.pop(); var er = document.createElement('div'); er.className = 'err'; er.textContent = 'Could not reach the assistant. Check your connection.'; log.appendChild(er); })
        .then(function () { send.disabled = false; input.focus(); });
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
