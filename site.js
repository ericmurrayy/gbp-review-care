/* Trade Teardown service sites: motion + interactive demos. No tracking, no dependencies. */
(function () {
  document.documentElement.classList.add('js');
  var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* Scroll reveal */
  var auto = document.querySelectorAll('.section-head, .card, .steps li, .price-card, .side-card, .faq details, .cta-band, .ind, .qlist li, .tool, .split > *, .try-grid > *, .report, .compare');
  auto.forEach(function (el, i) {
    if (!el.hasAttribute('data-reveal')) { el.setAttribute('data-reveal', ''); }
    var sib = el.parentElement ? Array.prototype.indexOf.call(el.parentElement.children, el) : 0;
    el.style.setProperty('--d', Math.min(sib, 6) * 0.07 + 's');
  });
  if ('IntersectionObserver' in window && !reduce) {
    var io = new IntersectionObserver(function (es) {
      es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
    document.querySelectorAll('[data-reveal]').forEach(function (el) { io.observe(el); });
  } else {
    document.querySelectorAll('[data-reveal]').forEach(function (el) { el.classList.add('in'); });
  }

  /* Sticky mobile CTA appears after the hero */
  var sticky = document.querySelector('.sticky-cta'), hero = document.querySelector('.hero, .page-hero');
  if (sticky && hero && 'IntersectionObserver' in window) {
    new IntersectionObserver(function (es) {
      es.forEach(function (e) { sticky.classList.toggle('show', !e.isIntersecting); });
    }).observe(hero);
  }

  /* Close mobile menu after tapping a link */
  document.querySelectorAll('.mnav .panel a').forEach(function (a) {
    a.addEventListener('click', function () { var d = a.closest('details'); if (d) d.open = false; });
  });

  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function money(n) { return '$' + Math.round(n).toLocaleString('en-US'); }

  /* Range slider fill */
  function fill(r) { var p = (r.value - r.min) / (r.max - r.min) * 100; r.style.setProperty('--p', p + '%'); }
  document.querySelectorAll('input[type=range]').forEach(function (r) { fill(r); r.addEventListener('input', function () { fill(r); }); });

  /* Animated number */
  function tween(el, to, fmt) {
    var from = parseFloat(el.getAttribute('data-v') || '0'); el.setAttribute('data-v', to);
    if (reduce) { el.textContent = fmt(to); return; }
    var t0 = null, dur = 450;
    function step(t) { if (!t0) t0 = t; var k = Math.min(1, (t - t0) / dur); k = 1 - Math.pow(1 - k, 3); el.textContent = fmt(from + (to - from) * k); if (k < 1) requestAnimationFrame(step); }
    requestAnimationFrame(step);
  }

  /* ===== Live chat demo (AI receptionist) ===== */
  var log = $('demo-log');
  if (log) {
    var input = $('demo-text'), form = $('demo-form'), chips = $('demo-chips');
    var state = { mode: null, lead: {} };
    var KB = [
      { k: ['human', 'real person', 'robot', 'are you ai', 'bot', 'are you a person'], a: "I'm an AI assistant for Example Plumbing & Heating, not a person. I can answer questions about our services, area and hours, or pass your details to the owner for a callback." },
      { k: ['emergency', 'burst', 'flood', 'flooding', 'gas', 'no heat', 'urgent', 'asap'], a: "If water is spreading, shut off your main water valve. If you smell gas, leave the house and call your gas company's emergency line from outside. For our emergency service, call (555) 010-0199 now. I can't dispatch anyone from this chat.", chips: ['Request a callback', 'What areas do you cover?'] },
      { k: ['area', 'town', 'serve', 'cover', 'near', 'come to', 'lowell', 'chelmsford', 'zip', 'location', 'where'], a: "We cover Lowell, Chelmsford, Billerica, Tewksbury, Dracut, Westford and Tyngsborough. Not sure if you're in range? Leave your details and the owner will confirm.", chips: ['Request a callback', 'What are your hours?'] },
      { k: ['hour', 'open', 'close', 'weekend', 'saturday', 'sunday', 'today', 'tonight'], a: "Office hours are Monday to Friday 7 AM to 6 PM and Saturday 8 AM to noon. Emergency service is available 24/7 at (555) 010-0199.", chips: ['Request a callback', 'Do you charge for estimates?'] },
      { k: ['price', 'cost', 'charge', 'how much', 'estimate', 'quote', 'fee', 'expensive'], a: "There's an $89 diagnostic fee, which is waived if you go ahead with the repair. Free estimates on water heater and boiler replacements. Exact repair prices depend on the job, so the owner quotes those in person.", chips: ['Request a callback', 'Do you fix water heaters?'] },
      { k: ['water heater', 'hot water', 'tank', 'tankless'], a: "Yes, we repair and replace tank and tankless water heaters (gas and electric). Want the owner to call you about it?", chips: ['Request a callback', 'Do you charge for estimates?'] },
      { k: ['drain', 'clog', 'toilet', 'sewer', 'backup', 'sink'], a: "Yes, we clear clogged drains, toilets and main sewer lines, and we do camera inspections. Should I pass your details on for a callback?", chips: ['Request a callback', 'Is this an emergency?'] },
      { k: ['furnace', 'boiler', 'heat', 'heating', 'radiator'], a: "Yes, we service and replace gas boilers and furnaces. Most installs include a free in-home estimate. Want a callback?", chips: ['Request a callback', 'What are your hours?'] },
      { k: ['leak', 'drip', 'pipe', 'faucet'], a: "We fix leaks, burst pipes, faucets and fixtures. If water is actively spreading, shut off the main valve and call (555) 010-0199. Otherwise I can set up a callback.", chips: ['Request a callback', 'What areas do you cover?'] },
      { k: ['ac', 'air condition', 'cooling', 'heat pump', 'mini split', 'roof', 'electric', 'solar'], a: "That's not a service Example Plumbing & Heating offers. The owner may be able to recommend someone. Want me to pass your question on?", chips: ['Request a callback', 'What do you fix?'] },
      { k: ['service', 'what do you', 'what do you fix', 'offer', 'do you do'], a: "We handle plumbing repairs, leaks, drains and sewer lines, water heaters, and gas boilers and furnaces. What do you need help with?", chips: ['Water heater', 'Clogged drain', 'Request a callback'] },
      { k: ['book', 'appointment', 'schedule', 'call me', 'callback', 'call back', 'contact', 'request'], lead: true },
      { k: ['hi', 'hello', 'hey', 'good morning', 'good evening'], a: "Hi! Ask me about services, service area, hours or pricing, or I can take your details for a callback." },
      { k: ['thank', 'thanks', 'great', 'perfect'], a: "You're welcome! Anything else I can help with?" }
    ];
    var STEPS = [
      ['name', "Sure. What's your first name?"],
      ['phone', "Thanks {name}. What's the best number to reach you?"],
      ['job', 'What do you need help with?'],
      ['urgency', 'How urgent is it?', ['Emergency', 'Within a day or two', 'This week', 'Just getting a quote']],
      ['town', 'Last one: which town are you in?']
    ];
    function bubble(html, who) {
      var d = document.createElement('div'); d.className = 'msg ' + (who || 'bot'); d.innerHTML = html; log.appendChild(d); log.scrollTop = log.scrollHeight; return d;
    }
    function setChips(list) {
      chips.innerHTML = '';
      (list || []).forEach(function (c) {
        var b = document.createElement('button'); b.type = 'button'; b.className = 'chip'; b.textContent = c;
        b.addEventListener('click', function () { send(c); }); chips.appendChild(b);
      });
    }
    function botSay(text, list, cb) {
      var t = bubble('<i></i><i></i><i></i>', 'bot typing');
      setChips([]);
      setTimeout(function () { t.remove(); bubble(esc(text).replace(/\n/g, '<br>')); setChips(list); if (cb) cb(); }, reduce ? 50 : 650 + Math.min(900, text.length * 8));
    }
    function askStep(i) {
      state.step = i; var s = STEPS[i];
      botSay(s[1].replace('{name}', state.lead.name || ''), s[2] || []);
    }
    function finishLead() {
      var L = state.lead; state.mode = null;
      botSay("Got it, " + L.name + ". I've sent your details to the owner, who will call you back. For anything urgent before then, call (555) 010-0199.", ['Start over'], function () {
        var now = new Date();
        var card = document.createElement('div'); card.className = 'lead-mail';
        card.innerHTML = '<div class="mh"><span>To: owner inbox</span><span>' + now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) + '</span></div>' +
          '<b>New callback request</b><dl>' +
          '<dt>Name</dt><dd>' + esc(L.name) + '</dd><dt>Phone</dt><dd>' + esc(L.phone) + '</dd><dt>Job</dt><dd>' + esc(L.job) + '</dd><dt>Urgency</dt><dd>' + esc(L.urgency) + '</dd><dt>Town</dt><dd>' + esc(L.town) + '</dd></dl>';
        log.appendChild(document.createElement('div')).className = 'sys';
        log.lastChild.textContent = 'This is what the owner receives:';
        log.appendChild(card); log.scrollTop = log.scrollHeight;
      });
    }
    function answer(q) {
      var t = q.toLowerCase();
      if (t === 'start over') { log.innerHTML = ''; state = { mode: null, lead: {} }; greet(); return; }
      if (state.mode === 'lead') {
        var key = STEPS[state.step][0];
        if (key === 'phone' && (t.replace(/\D/g, '').length < 7)) { botSay("That doesn't look like a full phone number. Could you double-check it? (In this demo, any made-up number works.)"); return; }
        state.lead[key] = q.trim().slice(0, 80);
        if (state.step + 1 < STEPS.length) askStep(state.step + 1); else finishLead();
        return;
      }
      for (var i = 0; i < KB.length; i++) {
        for (var j = 0; j < KB[i].k.length; j++) {
          var kw = KB[i].k[j];
          var hit = kw.length <= 3 ? new RegExp('\\b' + kw + '\\b').test(t) : t.indexOf(kw) > -1;
          if (hit) {
            if (KB[i].lead) { state.mode = 'lead'; state.lead = {}; askStep(0); return; }
            botSay(KB[i].a, KB[i].chips || ['Request a callback']); return;
          }
        }
      }
      botSay("I don't have an approved answer for that, so I won't guess. I can pass your question to the owner with a callback request.", ['Request a callback', 'What do you fix?']);
    }
    function send(text) {
      text = (text || '').trim(); if (!text) return;
      if (!started) { started = true; }
      bubble(esc(text), 'me'); input.value = ''; answer(text);
    }
    form.addEventListener('submit', function (e) { e.preventDefault(); send(input.value); });
    function greet() {
      var s = document.createElement('div'); s.className = 'sys'; s.textContent = 'Live demo · fictional business'; log.appendChild(s);
      botSay("Hi! I'm the AI assistant for Example Plumbing & Heating. I can answer questions about our services, area, hours and pricing, or take your details for a callback.", ['Do you cover Lowell?', 'Is this an emergency?', 'How much is a visit?', 'Request a callback']);
    }
    var started = false;
    function start() { if (!started) { started = true; greet(); } }
    input.addEventListener('focus', start);
    setTimeout(function () { var r = log.getBoundingClientRect(); if (r.top < innerHeight) start(); }, 1200);
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (es, o) { if (es[0].isIntersecting) { start(); o.disconnect(); } }, { threshold: 0.3 }).observe(log);
    } else start();
  }

  /* ===== Missed-lead calculator ===== */
  var calc = $('calc');
  if (calc) {
    var ids = ['c-visits', 'c-leave', 'c-close', 'c-job'];
    function run() {
      var v = +$('c-visits').value, leave = +$('c-leave').value, close = +$('c-close').value, job = +$('c-job').value;
      $('o-visits').textContent = v.toLocaleString('en-US');
      $('o-leave').textContent = leave + '%';
      $('o-close').textContent = close + '%';
      $('o-job').textContent = money(job);
      var leads = v * leave / 100, jobs = leads * close / 100, rev = jobs * job;
      tween($('r-rev'), rev, money);
      $('r-leads').textContent = leads.toFixed(1);
      $('r-jobs').textContent = jobs.toFixed(1);
      var be = 299 / (job * close / 100 || 1);
      $('r-be').textContent = be < 1 ? 'less than 1 extra callback request' : Math.ceil(be) + ' extra callback request' + (Math.ceil(be) === 1 ? '' : 's');
    }
    ids.forEach(function (id) { $(id).addEventListener('input', run); }); run();
  }

  /* ===== Review reply generator ===== */
  var gen = $('gen');
  if (gen) {
    var stars = 5, tone = 'warm';
    var sp = $('g-stars');
    for (var s = 1; s <= 5; s++) {
      (function (n) {
        var b = document.createElement('button'); b.type = 'button'; b.innerHTML = '&#9733;'; b.setAttribute('aria-label', n + ' star' + (n > 1 ? 's' : ''));
        b.addEventListener('click', function () { stars = n; paint(); build(); }); sp.appendChild(b);
      })(s);
    }
    function paint() { Array.prototype.forEach.call(sp.children, function (b, i) { b.classList.toggle('on', i < stars); b.setAttribute('aria-pressed', i < stars); }); }
    document.querySelectorAll('#g-tone button').forEach(function (b) {
      b.addEventListener('click', function () { tone = b.dataset.t; document.querySelectorAll('#g-tone button').forEach(function (x) { x.classList.toggle('on', x === b); }); build(); });
    });
    var TOPICS = [
      ['late', /(late|wait|waited|delay|didn.?t show|no.?show|never showed)/, { pos: 'showing up right on time', neg: 'the delay', fix: 'We should have kept you updated on timing, and we have reviewed how we communicate arrival times.' }],
      ['price', /(price|cost|expensive|charge|bill|invoice|overcharg|quote)/, { pos: 'the fair, upfront pricing', neg: 'the cost', fix: 'We always want pricing to be clear before work starts, and we would be glad to walk you through the invoice line by line.' }],
      ['rude', /(rude|attitude|unprofessional|disrespect)/, { pos: 'the friendly service', neg: 'how you were treated', fix: 'That is not the standard we hold our team to, and we are addressing it directly.' }],
      ['quality', /(broke|again|still|didn.?t fix|not fixed|came back|poor work|sloppy)/, { pos: 'the quality of the work', neg: 'the repair not holding up', fix: 'We stand behind our work and want to come back and make it right.' }],
      ['clean', /(clean|tidy|mess)/, { pos: 'leaving everything clean', neg: 'the mess left behind', fix: 'Our team is expected to leave every home as clean as they found it.' }],
      ['fast', /(fast|quick|same.?day|right away|promptly)/, { pos: 'how quickly we got there', neg: 'the response time', fix: 'We are working to respond faster.' }],
      ['friendly', /(friendly|nice|kind|polite|helpful|explained|professional)/, { pos: 'the friendly, helpful service', neg: '', fix: '' }],
      ['communication', /(call back|callback|respond|communicat|answer|ignored)/, { pos: 'staying in touch', neg: 'the lack of communication', fix: 'Every customer deserves a prompt reply, and we have tightened up how we follow up.' }]
    ];
    function build() {
      var name = ($('g-name').value.trim().split(/\s+/)[0] || 'there').slice(0, 30);
      var biz = ($('g-biz').value.trim() || 'our team').slice(0, 60);
      var text = $('g-text').value.toLowerCase();
      var found = TOPICS.filter(function (t) { return t[1].test(text); }).map(function (t) { return t[2]; });
      var r;
      var hi = name === 'there' ? 'Hi there' : 'Hi ' + name;
      if (stars >= 4) {
        var praise = found.length ? found.slice(0, 2).map(function (f) { return f.pos; }).join(' and ') : '';
        var team = biz === 'our team' ? 'our whole team' : 'the whole team at ' + biz;
        var opts = {
          warm: [hi + ', thank you so much for taking the time to share this! ' + (praise ? 'We really appreciate you mentioning ' + praise + '. ' : 'Your kind words made our day. ') + 'It means a lot to ' + team + ', and we are always here if you need anything else.'],
          pro: ['Thank you for your review' + (name === 'there' ? '' : ', ' + name) + '. ' + (praise ? 'We are glad to hear about ' + praise + '. ' : 'We are glad the visit went well. ') + 'We appreciate your business and look forward to helping you again. ' + capital(biz)],
          short: ['Thanks' + (name === 'there' ? '' : ', ' + name) + '! ' + (praise ? 'Glad to hear about ' + praise + '. ' : 'We appreciate it. ') + 'See you next time. ' + capital(biz)]
        };
        r = opts[tone][0];
      } else if (stars === 3) {
        var mix = found.filter(function (f) { return f.neg; });
        r = hi + ', thank you for the honest feedback. ' + (mix.length ? 'We are sorry ' + mix[0].neg + ' fell short. ' + mix[0].fix + ' ' : 'We are glad parts of the visit went well, and we want the whole experience to earn five stars. ') + (tone === 'short' ? 'Please reach out so we can make it right. ' : 'If you are open to it, please call us so we can hear more and make it right. ') + capital(biz);
      } else {
        var neg = found.filter(function (f) { return f.neg; });
        var what = neg.length ? neg.slice(0, 2).map(function (f) { return f.neg; }).join(' and ') : 'your experience';
        var fixes = neg.slice(0, 2).map(function (f) { return f.fix; }).join(' ');
        if (tone === 'short') r = hi + ', we are sorry about ' + what + '. This is not the experience we want for anyone. Please call us so we can make it right. ' + capital(biz);
        else r = hi + ', thank you for letting us know, and we are sorry about ' + what + '. ' + (fixes ? fixes + ' ' : 'This is not the experience we want any customer to have. ') + 'We would like the chance to make this right, so please call us directly at your convenience and ask for the owner. ' + capital(biz);
      }
      $('g-out').innerHTML = '<b>' + (stars <= 3 ? 'Draft response' : 'Suggested response') + '</b>' + esc(r);
      $('g-flag').innerHTML = stars <= 3
        ? '<span class="badge wait">With GBP Review Care, this draft waits for your approval</span>'
        : '<span class="badge wait">Check for sensitive details and obtain approval when needed</span>';
    }
    function capital(b) { return b === 'our team' ? '' : '— ' + b; }
    ['g-name', 'g-biz', 'g-text'].forEach(function (id) { $(id).addEventListener('input', build); });
    var copyButton = $('g-copy'), replyOutput = $('g-out');
    var copyStatus = document.createElement('div'), copyTimer;
    copyStatus.setAttribute('role', 'status');
    replyOutput.after(copyStatus);
    copyButton.addEventListener('click', function () {
      var t = replyOutput.innerText.replace(/^(Draft|Suggested) response\s*/, '');
      clearTimeout(copyTimer);
      copyButton.textContent = 'Copy reply';
      copyStatus.textContent = '';
      function manualCopy() {
        if (replyOutput.innerText.replace(/^(Draft|Suggested) response\s*/, '') === t) {
          var selection = window.getSelection(), range = document.createRange();
          if (selection) {
            range.selectNodeContents(replyOutput);
            range.setStartAfter(replyOutput.firstElementChild);
            selection.removeAllRanges();
            selection.addRange(range);
          }
        }
        copyStatus.textContent = 'Automatic copy unavailable. Copy the reply text manually.';
      }
      if (!navigator.clipboard || !navigator.clipboard.writeText) { manualCopy(); return; }
      navigator.clipboard.writeText(t).then(function () {
        copyButton.textContent = 'Copied';
        copyStatus.textContent = 'Reply copied.';
        copyTimer = setTimeout(function () { copyButton.textContent = 'Copy reply'; copyStatus.textContent = ''; }, 1600);
      }, manualCopy);
    });
    $('g-sample').addEventListener('click', function () {
      var samples = [
        [2, 'Dan', 'Tech showed up two hours late and nobody called. The price was also way more than the quote.'],
        [5, 'Maria', 'Fast, same-day service. Friendly tech who explained everything and left the place clean.'],
        [1, 'Chris', 'Called three times, nobody ever called back. Rude when I finally got through.'],
        [4, 'Priya', 'Good work and fair price, just took a while to get on the schedule.']
      ];
      var x = samples[Math.floor(Math.random() * samples.length)];
      stars = x[0]; $('g-name').value = x[1]; $('g-text').value = x[2]; paint(); build();
    });
    paint(); build();
  }

  /* ===== Review response checker ===== */
  var chk = $('check');
  if (chk) {
    function grade() {
      var total = +$('k-total').value, replied = Math.min(+$('k-replied').value, total), days = +$('k-days').value, neg = +$('k-neg').value;
      $('o-total').textContent = total; $('o-replied').textContent = replied; $('o-days').textContent = days === 0 ? 'None' : days + ' days'; $('o-neg').textContent = neg;
      var rr = total ? replied / total : 0;
      var score = rr * 60 + (days === 0 ? 25 : days <= 2 ? 22 : days <= 7 ? 14 : days <= 30 ? 6 : 0) + (neg === 0 ? 15 : 0);
      score = Math.round(Math.max(0, Math.min(100, score)));
      var g = score >= 90 ? 'A' : score >= 75 ? 'B' : score >= 60 ? 'C' : score >= 40 ? 'D' : 'F';
      var col = { A: '#16a34a', B: '#65a30d', C: '#d97706', D: '#ea580c', F: '#dc2626' }[g];
      var ge = $('r-grade'); ge.textContent = g; ge.style.background = col;
      tween($('r-score'), score, function (n) { return Math.round(n) + '/100'; });
      $('r-rate').textContent = Math.round(rr * 100) + '%';
      $('r-bar').style.width = Math.round(rr * 100) + '%';
      var tips = [];
      if (neg > 0) tips.push('Reply to your ' + neg + ' unanswered negative review' + (neg > 1 ? 's' : '') + ' first. Those are the ones prospects read most closely.');
      if (rr < 0.9) tips.push('Work back through older reviews: ' + (total - replied) + ' still have no reply.');
      if (days > 2) tips.push('Aim to answer new reviews within two business days.');
      if (!tips.length) tips.push('Great work. Keep replies personal and keep your hours current.');
      $('r-tips').innerHTML = tips.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('');
    }
    ['k-total', 'k-replied', 'k-days', 'k-neg'].forEach(function (id) { $(id).addEventListener('input', function () { if (id === 'k-total') { $('k-replied').max = $('k-total').value; fill($('k-replied')); } grade(); }); });
    grade();
  }
})();
