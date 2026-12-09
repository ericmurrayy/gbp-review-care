/* Lauren AI assistant: hands a callback request the visitor agreed to over to the
   same FormSubmit inbox as the contact form (hidden form posted into a hidden iframe,
   so the conversation keeps going). The assistant only calls this after a clear yes. */
(function () {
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
  document.addEventListener('elevenlabs-convai:call', function (e) {
    e.detail.config.clientTools = Object.assign(e.detail.config.clientTools || {}, {
      save_callback_request: function (p) {
        if (!p || p.callback_consent !== 'yes' || !p.phone) return 'Not saved: a phone number and a clear yes to the callback are required.';
        try { send(p); return 'Sent to Eric\'s inbox. A copy is also kept in this conversation record.'; } catch (err) { return 'Not saved: ' + err; }
      }
    });
  });
  // Contact form: a ticked callback box needs a phone number.
  document.addEventListener('DOMContentLoaded', function () {
    var box = document.querySelector('input[name="callback_consent"]'), phone = document.getElementById('contact-phone');
    if (!box || !phone) return;
    var sync = function () { phone.required = box.checked; };
    box.addEventListener('change', sync); sync();
  });
})();
