/* Split Sheet Studio, royalty split calculator for the Spotify pay per stream post.
   Serve from the same origin at /assets/streamshare-split-calculator.js,
   because the site CSP only allows 'self' scripts. No inline code, no network calls, no storage.
   Without JavaScript the controls stay hidden and the static worked example table shows. */
(function () {
  var root = document.querySelector('[data-split-calculator]');
  if (!root) return;
  var controls = root.querySelector('#calc-controls');
  var amount = root.querySelector('#calc-amount');
  var streams = root.querySelector('#calc-streams');
  var rate = root.querySelector('#calc-rate');
  var rows = root.querySelector('#calc-rows');
  var add = root.querySelector('#calc-add');
  var out = root.querySelector('#calc-output');
  if (!controls || !amount || !rows || !add || !out) return;
  controls.hidden = false;
  function money(n) { return '$' + (Math.round(n * 100) / 100).toFixed(2); }
  function clean(t) { return String(t).replace(/[<>&"']/g, ''); }
  function row(name, pct) {
    var div = document.createElement('div');
    div.className = 'calc-row';
    var l1 = document.createElement('label'); l1.textContent = 'Name ';
    var n = document.createElement('input'); n.type = 'text'; n.className = 'calc-name'; n.value = name; l1.appendChild(n);
    var l2 = document.createElement('label'); l2.textContent = 'Share % ';
    var p = document.createElement('input'); p.type = 'number'; p.className = 'calc-pct'; p.min = '0'; p.max = '100'; p.step = '0.01'; p.value = pct; l2.appendChild(p);
    var b = document.createElement('button'); b.type = 'button'; b.className = 'calc-remove'; b.textContent = 'Remove';
    b.setAttribute('aria-label', 'Remove this person');
    b.addEventListener('click', function () { div.remove(); update(); });
    div.appendChild(l1); div.appendChild(l2); div.appendChild(b);
    div.addEventListener('input', update);
    rows.appendChild(div);
  }
  function fromStreams() {
    if (!streams || !rate) return;
    var s = parseFloat(streams.value), r = parseFloat(rate.value);
    if (s > 0 && r >= 0) { amount.value = (Math.round(s * r * 100) / 100).toFixed(2); }
    update();
  }
  function el(tag, text, attrs) {
    var e = document.createElement(tag);
    if (text !== undefined && text !== null) e.textContent = text;
    if (attrs) { Object.keys(attrs).forEach(function (k) { e.setAttribute(k, attrs[k]); }); }
    return e;
  }
  function update() {
    var total = parseFloat(amount.value) || 0;
    var list = rows.querySelectorAll('.calc-row');
    var sum = 0;
    var wrap = el('div', null, { 'class': 'blog-table-wrap', role: 'region', 'aria-label': 'Payout by share', tabindex: '0' });
    var table = el('table');
    table.appendChild(el('caption', 'Payout by share of ' + money(total)));
    var headRow = el('tr');
    ['Person', 'Share', 'Amount'].forEach(function (h) { headRow.appendChild(el('th', h, { scope: 'col' })); });
    table.appendChild(el('thead')).appendChild(headRow);
    var tbody = el('tbody');
    list.forEach(function (r) {
      var nm = r.querySelector('.calc-name').value || 'Unnamed';
      var pc = parseFloat(r.querySelector('.calc-pct').value) || 0;
      sum += pc;
      var tr = el('tr');
      tr.appendChild(el('th', clean(nm), { scope: 'row' }));
      tr.appendChild(el('td', pc + '%'));
      tr.appendChild(el('td', money(total * pc / 100)));
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    wrap.appendChild(table);
    var msg = el('p');
    if (Math.abs(sum - 100) < 0.001) {
      msg.textContent = 'Shares total 100%.';
    } else {
      msg.appendChild(el('strong', 'Shares total ' + (Math.round(sum * 100) / 100) + '%, not 100%.'));
      msg.appendChild(document.createTextNode(' Fix the split before anyone registers it.'));
    }
    while (out.firstChild) { out.removeChild(out.firstChild); }
    out.appendChild(msg);
    out.appendChild(wrap);
  }
  add.addEventListener('click', function () { row('', 0); update(); });
  amount.addEventListener('input', update);
  if (streams) streams.addEventListener('input', fromStreams);
  if (rate) rate.addEventListener('input', fromStreams);
  row('Writer A', 40); row('Writer B', 40); row('Writer C', 20); update();
})();
