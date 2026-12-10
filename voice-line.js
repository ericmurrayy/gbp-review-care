/* Lauren AI assistant: hands a callback request the visitor agreed to over to the
   same FormSubmit inbox as the contact form (hidden form posted into a hidden iframe,
   so the conversation keeps going). The assistant only calls this after a clear yes. */
(function () {
  // Paused: served HTML must not initialize or fetch the voice assistant.
  var VOICE_ON = false;

  var ALIAS = 'e7f1c9f251ae96aecbb64f4760bb6290';
  function send(p) {
    var name = 'vl-frame-' + Date.now();
    var f = document.createElement('iframe'); f.name = name; f.title = 'callback request'; f.hidden = true; f.style.display = 'none';
    document.body.appendChild(f);
    var form = document.createElement('form');
    form.method = 'POST'; form.action = 'https://formsubmit.co/' + ALIAS; form.target = name; form.style.display = 'none';
    var data = {
      _subject: 'New callback request from the AI voice assistant',
      _captcha: 'false', _template: 'table',
      source: 'Lauren AI assistant on ' + location.host + location.pathname,
      name: p.name || '', business: p.business || '', trade: p.trade || '', phone: p.phone || '',
      best_time: p.best_time || '', email: p.email || '', interest: p.interest || '', notes: p.notes || '',
      callback_consent: p.callback_consent === 'yes' ? 'yes - agreed in conversation' : 'NOT GIVEN - do not call'
    };
    Object.keys(data).forEach(function (k) {
      var i = document.createElement('input'); i.type = 'hidden'; i.name = k; i.value = String(data[k]).slice(0, 1000); form.appendChild(i);
    });
    document.body.appendChild(form); form.submit();
    setTimeout(function () { form.remove(); f.remove(); }, 60000);
  }
  function attachCallbackTool(e) {
    e.detail.config.clientTools = Object.assign(e.detail.config.clientTools || {}, {
      save_callback_request: function (p) {
        if (!p || p.callback_consent !== 'yes' || !p.phone) return 'Not saved: a phone number and a clear yes to the callback are required.';
        try { send(p); return "I tried to send your callback request, but I can't confirm it was received."; } catch (err) { return 'Not saved: ' + err; }
      }
    });
  }
  if (VOICE_ON) {
    document.addEventListener('elevenlabs-convai:call', attachCallbackTool);

    var clearance = document.createElement('style');
    clearance.textContent = '@media (max-width:760px){.sticky-cta.show,.sticky-cta:focus{right:84px}}';
    document.head.appendChild(clearance);

    var widget = document.createElement('elevenlabs-convai');
    widget.setAttribute('agent-id', 'agent_0001m9dec6c2fbb9p34qcwrhm9e6');
    widget.setAttribute('dynamic-variables', '{"site": "OneMode Review Care site"}');
    document.body.appendChild(widget);

    var embed = document.createElement('script');
    embed.async = true;
    embed.src = 'https://unpkg.com/@elevenlabs/convai-widget-embed@0.31.1';
    document.body.appendChild(embed);
  }
  // Contact form only: require a callback number without rewriting what was typed.
  document.addEventListener('DOMContentLoaded', function () {
    var form = document.getElementById('intake');
    if (!form) return;
    var box = form.elements.callback_consent, phone = form.elements.phone;
    var status = document.getElementById('contact-phone-status'), error = document.getElementById('contact-phone-error');
    if (!box || !phone) return;
    // NANP area and exchange codes start with 2–9; keep existing US formatting options.
    var pattern = ' *(?:\\+?1[ .\\-]?)?(?:\\([2-9][0-9]{2}\\)|[2-9][0-9]{2})[ .\\-]?[2-9][0-9]{2}[ .\\-]?[0-9]{4}(?: *(?:[xX]|[eE][xX][tT]\\.?|#) *[0-9]+)? *';
    function showError() {
      if (phone.validity.valid) {
        phone.removeAttribute('aria-invalid');
        error.hidden = true;
        error.textContent = '';
      } else {
        error.textContent = phone.validity.valueMissing
          ? 'Enter your phone number to request a callback.'
          : 'Enter a 10-digit US phone number, like (508) 555-0142.';
        error.hidden = false;
        phone.setAttribute('aria-invalid', 'true');
      }
    }
    function sync() {
      phone.required = box.checked;
      if (status) status.textContent = box.checked ? '(required for callback)' : '(optional)';
      if (box.checked) phone.pattern = pattern;
      else phone.removeAttribute('pattern');
      if (error && !error.hidden) showError();
    }
    if (error) {
      phone.addEventListener('invalid', showError);
      phone.addEventListener('input', function () { if (!error.hidden) showError(); });
    }
    box.addEventListener('change', sync);
    window.addEventListener('pageshow', sync);
    sync();
  });
})();
