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

  /* Range slider fill */
  function fill(r) { var p = (r.value - r.min) / (r.max - r.min) * 100; r.style.setProperty('--p', p + '%'); }
  document.querySelectorAll('input[type=range]').forEach(function (r) { fill(r); r.addEventListener('input', function () { fill(r); }); });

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
    var toneButtons = document.querySelectorAll('#g-tone button');
    function paint() {
      Array.prototype.forEach.call(sp.children, function (b, i) {
        b.classList.toggle('on', i < stars);
        b.setAttribute('aria-pressed', i + 1 === stars);
      });
      toneButtons.forEach(function (b) {
        var selected = b.dataset.t === tone;
        b.classList.toggle('on', selected);
        b.setAttribute('aria-pressed', selected);
      });
    }
    toneButtons.forEach(function (b) {
      b.addEventListener('click', function () { tone = b.dataset.t; paint(); build(); });
    });
    function build() {
      var name = ($('g-name').value.trim().split(/\s+/)[0] || '').slice(0, 30);
      var biz = ($('g-biz').value.trim() || 'our team').slice(0, 60);
      var hi = name ? 'Hi ' + name + ', ' : '';
      var r;
      if (stars <= 3) {
        r = hi + (tone === 'short' ? 'thank you for the feedback. We appreciate you letting us know.'
          : tone === 'pro' ? 'thank you for sharing your feedback. We appreciate hearing about your experience.'
            : 'thank you for taking the time to tell us about your experience. We appreciate hearing from you.');
      } else {
        r = hi + (tone === 'short' ? 'thanks for taking the time to leave a review.'
          : tone === 'pro' ? 'thank you for sharing your feedback. We appreciate your taking the time to write.'
            : 'thank you for taking the time to share your experience with us. We appreciate hearing from you.');
      }
      r = r.charAt(0).toUpperCase() + r.slice(1);
      $('g-out').innerHTML = '<b>Draft response</b>' + esc((r + ' ' + capital(biz)).trim());
      $('g-flag').textContent = 'Before posting: check facts, leave out private details, and obtain approval for sensitive or negative replies at any rating.';
    }
    function capital(b) { return b === 'our team' ? '' : '— ' + b; }
    ['g-name', 'g-biz'].forEach(function (id) { $(id).addEventListener('input', build); });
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
    document.documentElement.classList.add('gen-ready');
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
      $('r-score').textContent = score + '/100';
      $('r-rate').textContent = Math.round(rr * 100) + '%';
      $('r-bar').style.width = Math.round(rr * 100) + '%';
      var tips = [];
      if (neg > 0) tips.push('Review low-rated or sensitive feedback first. Check the facts before choosing a public reply or private follow-up, and leave out private details.');
      if (rr < 0.9) tips.push('Check older reviews for unresolved issues or a chance to give a useful answer. Not every review needs a public thank-you.');
      if (days > 2) tips.push('Set a review-checking routine your team can keep. Investigate and reply when it would be helpful.');
      if (!tips.length) tips.push('Keep checking new feedback and make replies specific and helpful when you choose to respond.');
      $('r-tips').innerHTML = tips.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('');
    }
    ['k-total', 'k-replied', 'k-days', 'k-neg'].forEach(function (id) { $(id).addEventListener('input', function () { if (id === 'k-total') { $('k-replied').max = $('k-total').value; fill($('k-replied')); } grade(); }); });
    grade();
  }
})();
