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

  /* Let native focus traversal continue without leaving the panel over the next link. */
  document.querySelectorAll('details.mnav').forEach(function (menu) {
    menu.addEventListener('focusout', function (event) {
      if (menu.open && event.relatedTarget && !menu.contains(event.relatedTarget)) menu.open = false;
    });
    menu.addEventListener('keydown', function (event) {
      if (!menu.open || event.key !== 'Escape') return;
      event.preventDefault();
      // Move focus before closing so the focused link is not hidden first.
      menu.querySelector('summary').focus({ focusVisible: true });
      menu.open = false;
    });
  });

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
    var sp = $('g-stars'), sampleEdited = false;
    for (var s = 1; s <= 5; s++) {
      (function (n) {
        var b = document.createElement('button'); b.type = 'button'; b.setAttribute('aria-label', n + ' star' + (n > 1 ? 's' : ''));
        b.addEventListener('click', function () {
          if (stars !== n) sampleEdited = true;
          stars = n; paint(); build();
        }); sp.appendChild(b);
      })(s);
    }
    var toneButtons = document.querySelectorAll('#g-tone button');
    function paint() {
      Array.prototype.forEach.call(sp.children, function (b, i) {
        var filled = i < stars;
        b.textContent = filled ? '★' : '☆';
        b.classList.toggle('on', filled);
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
      var name = $('g-name').value.trim();
      var biz = $('g-biz').value.trim();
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
      var text = r + (biz ? ' — ' + biz : '');
      if (text !== draftText) {
        draftText = text;
        draftRevision++;
        var heading = document.createElement('b');
        heading.textContent = 'Draft response';
        replyOutput.replaceChildren(heading, text);
        resetCopyFeedback();
      }
      $('g-flag').textContent = 'Before posting: check facts, leave out private details, and obtain approval for sensitive or negative replies at any rating.';
    }
    ['g-name', 'g-biz'].forEach(function (id) { $(id).addEventListener('input', build); });
    var copyButton = $('g-copy'), replyOutput = $('g-out');
    var draftText, draftRevision = 0, copyPending = false;
    var copyStatus = document.createElement('div'), copyTimer;
    copyStatus.setAttribute('role', 'status');
    replyOutput.after(copyStatus);
    function resetCopyFeedback() {
      clearTimeout(copyTimer);
      copyButton.textContent = copyPending ? 'Copying…' : 'Copy reply';
      copyStatus.textContent = '';
    }
    copyButton.addEventListener('click', function () {
      if (copyPending) {
        copyStatus.textContent = 'A copy is in progress. Try again when Copy reply is back.';
        return;
      }
      var t = replyOutput.innerText.replace(/^(Draft|Suggested) response\s*/, '');
      var revision = draftRevision;
      resetCopyFeedback();
      function manualCopy() {
        var selection = window.getSelection(), range = document.createRange();
        if (selection) {
          range.selectNodeContents(replyOutput);
          range.setStartAfter(replyOutput.firstElementChild);
          selection.removeAllRanges();
          selection.addRange(range);
        }
        copyStatus.textContent = 'Automatic copy unavailable. Copy the reply text manually.';
      }
      if (!navigator.clipboard || !navigator.clipboard.writeText) { manualCopy(); return; }
      // An issued clipboard write cannot be cancelled by editing the draft.
      copyPending = true;
      copyButton.textContent = 'Copying…';
      function finishWrite(copied) {
        copyPending = false;
        resetCopyFeedback();
        if (revision !== draftRevision) return;
        if (!copied) { manualCopy(); return; }
        copyButton.textContent = 'Copied';
        copyStatus.textContent = 'Reply copied.';
        copyTimer = setTimeout(resetCopyFeedback, 1600);
      }
      var write;
      try { write = navigator.clipboard.writeText(t); }
      catch (err) { finishWrite(false); return; }
      write.then(function () { finishWrite(true); }, function () { finishWrite(false); });
    });
    var sampleButton = $('g-sample'), sampleConfirm = $('g-sample-confirm');
    var sampleName = $('g-name'), sampleText = $('g-text');
    var seededName = '', seededText = '';
    var sampleIndex = -1;
    [sampleName, sampleText].forEach(function (field) {
      field.addEventListener('input', function () { sampleEdited = true; });
    });
    function loadSample() {
      var samples = [
        [2, 'Dan', 'Tech showed up two hours late and nobody called. The price was also way more than the quote.'],
        [5, 'Maria', 'Fast, same-day service. Friendly tech who explained everything and left the place clean.'],
        [1, 'Chris', 'Called three times, nobody ever called back. Rude when I finally got through.'],
        [4, 'Priya', 'Good work and fair price, just took a while to get on the schedule.']
      ];
      // Start anywhere, then show every example before repeating.
      sampleIndex = sampleIndex === -1 ? Math.floor(Math.random() * samples.length) : (sampleIndex + 1) % samples.length;
      var x = samples[sampleIndex];
      stars = x[0]; sampleName.value = seededName = x[1]; sampleText.value = seededText = x[2];
      sampleEdited = false;
      paint(); build();
    }
    sampleButton.addEventListener('click', function () {
      if (!sampleEdited && sampleName.value === seededName && sampleText.value === seededText) {
        loadSample();
      } else if (sampleConfirm && typeof sampleConfirm.showModal === 'function' && !sampleConfirm.open) {
        // The browser restores focus to the invoker on Keep, Replace, and Escape.
        sampleButton.focus({ preventScroll: true });
        sampleConfirm.showModal();
      }
    });
    if (sampleConfirm) {
      $('g-sample-keep').addEventListener('click', function () { sampleConfirm.close(); });
      $('g-sample-replace').addEventListener('click', function () {
        if (!sampleConfirm.open) return;
        sampleConfirm.close();
        loadSample();
      });
    }
    paint(); build();
    document.documentElement.classList.add('gen-ready');
  }

  /* ===== Review response checker ===== */
  var chk = $('check');
  if (chk) {
    var totalInput = $('k-total'), repliedInput = $('k-replied'), daysInput = $('k-days'), negInput = $('k-neg');
    var dependentRows = [repliedInput, daysInput, negInput].map(function (r) { return r.closest('.range'); });
    var countInputs = [totalInput, repliedInput, negInput];
    var meterBar = $('r-bar'), meter = meterBar.parentElement, ge = $('r-grade'), tipList = $('r-tips');
    // Cached HTML still has sliders. Set the reply ceiling once, never from the entered total.
    if (repliedInput.type === 'range' && totalInput.type === 'range') {
      repliedInput.max = totalInput.max;
      fill(repliedInput);
    }
    var countFields = countInputs.map(function (input) {
      var suffix = input.id.slice(2), note = $('error-' + suffix);
      if (!note) {
        var hint = input.closest('.range').querySelector('small');
        if (!hint.id) hint.id = 'hint-' + suffix;
        input.setAttribute('aria-describedby', hint.id);
        note = document.createElement('strong');
        note.id = 'error-' + suffix;
        hint.appendChild(document.createTextNode(' '));
        hint.appendChild(note);
      }
      return { input: input, note: note, output: $('o-' + suffix) };
    });
    function readCount(input, errors) {
      var raw = input.value.trim();
      if (!raw) errors[input.id] = 'Enter a count.';
      else if (!/^(?:[0-9]+|[0-9]{1,3}(?:,[0-9]{3})+)$/.test(raw)) {
        errors[input.id] = 'Use a whole number like 1200 or 1,200.';
      } else {
        var count = Number(raw.replace(/,/g, ''));
        if (Number.isSafeInteger(count)) return count;
        errors[input.id] = 'This count is too large. Enter 9,007,199,254,740,991 or less.';
      }
      return null;
    }
    function showCountErrors(errors) {
      var messages = [];
      countFields.forEach(function (field) {
        var input = field.input, message = errors[input.id] || '';
        if (field.note.textContent !== message) field.note.textContent = message;
        if (field.output) field.output.textContent = input.value;
        if (message) {
          input.setAttribute('aria-invalid', 'true');
          messages.push(input.labels[0].textContent + ': ' + message);
        } else input.removeAttribute('aria-invalid');
      });
      return messages;
    }
    function clearScore() {
      ge.textContent = 'N/A'; ge.style.background = '#475569';
      $('r-score').textContent = 'N/A'; $('r-rate').textContent = 'N/A';
      meter.style.display = 'none'; meterBar.style.width = '';
    }
    function grade() {
      var errors = {}, total = readCount(totalInput, errors), noReviews = total === 0;
      var replied = noReviews ? null : readCount(repliedInput, errors);
      var unanswered = total > 0 && replied !== null ? total - replied : null;
      var allAnswered = unanswered === 0;
      // Keep the entered count for later, but no unanswered inputs apply at 100%.
      var neg = noReviews ? null : allAnswered ? 0 : readCount(negInput, errors);
      if (unanswered !== null && unanswered < 0) {
        errors[repliedInput.id] = 'Reviews with a reply cannot exceed total reviews.';
      } else if (unanswered !== null && neg !== null && neg > unanswered) {
        errors[negInput.id] = 'There ' + (unanswered === 1 ? 'is only 1 unanswered review.' : 'are only ' + unanswered + ' unanswered reviews.');
      }
      var messages = showCountErrors(errors);
      dependentRows.forEach(function (row, i) { row.hidden = noReviews || (i > 0 && allAnswered); });
      if (noReviews) {
        clearScore();
        // A tip also signals readiness to the standalone checker's HTML-only fallback.
        tipList.innerHTML = '<li>No reviews to score. With zero total reviews, the grade, score and reply rate are not applicable.</li>' +
          '<li><a id="checker-zero-checklist-link" href="guide-google-business-profile-checklist.html" style="color:inherit;text-decoration:underline">Use the weekly checklist</a> to set a routine for checking new feedback. If your profile already has reviews, update the total to continue.</li>';
        return;
      }
      var days = allAnswered ? 0 : +daysInput.value;
      var daysText = allAnswered ? 'None' :
        daysInput.hasAttribute('data-open-ended') && days === Number(daysInput.max) ? days + ' days or more' :
        days === 0 ? '0 days (less than 1 day)' : days === 1 ? '1 day' : days + ' days';
      if ($('o-days').textContent !== daysText) $('o-days').textContent = daysText;
      if (daysInput.getAttribute('aria-valuetext') !== daysText) daysInput.setAttribute('aria-valuetext', daysText);
      if (messages.length) {
        clearScore();
        messages.unshift('Correct the marked counts to see your score.');
        if (tipList.children.length === messages.length && messages.every(function (message, i) {
          return tipList.children[i].textContent === message;
        })) return;
        var feedback = document.createDocumentFragment();
        messages.forEach(function (message) {
          var item = document.createElement('li');
          item.textContent = message;
          feedback.appendChild(item);
        });
        tipList.replaceChildren(feedback);
        return;
      }
      meter.style.display = '';
      var rr = replied / total;
      var score = rr * 60 + (days === 0 ? 25 : days <= 2 ? 22 : days <= 7 ? 14 : days <= 30 ? 6 : 0) + (neg === 0 ? 15 : 0);
      // Rounding must not show a perfect score while a review is still unanswered.
      score = Math.min(allAnswered ? 100 : 99, Math.round(Math.max(0, score)));
      var g = score >= 90 ? 'A' : score >= 75 ? 'B' : score >= 60 ? 'C' : score >= 40 ? 'D' : 'F';
      var col = { A: '#16a34a', B: '#65a30d', C: '#d97706', D: '#ea580c', F: '#dc2626' }[g];
      ge.textContent = g; ge.style.background = col;
      $('r-score').textContent = score + '/100';
      var percent = rr * 100, roundedPercent = Math.round(percent);
      var roundsToEmpty = replied > 0 && roundedPercent === 0;
      var roundsToFull = !allAnswered && roundedPercent === 100;
      $('r-rate').textContent = roundsToEmpty ? '<1%' : roundsToFull ? '>99%' : roundedPercent + '%';
      // Leave enough room below 100% for CSSOM to serialize a partial meter.
      meterBar.style.width = (roundsToEmpty ? percent : roundsToFull ? Math.min(percent, 99.9999) : roundedPercent) + '%';
      var tips = [];
      if (neg > 0) tips.push('Review low-rated or sensitive feedback first. Check the facts before choosing a public reply or private follow-up, and leave out private details.');
      if (rr < 0.9) tips.push('Check older reviews for unresolved issues or a chance to give a useful answer. Not every review needs a public thank-you.');
      if (days > 2) tips.push('Set a review-checking routine your team can keep. Investigate and reply when it would be helpful.');
      if (!tips.length) tips.push('Keep checking new feedback and make replies specific and helpful when you choose to respond.');
      tipList.innerHTML = tips.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('');
    }
    [totalInput, repliedInput, daysInput, negInput].forEach(function (r) {
      r.addEventListener('input', grade);
    });
    grade();
  }
})();
