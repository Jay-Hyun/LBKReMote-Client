(function () {
  'use strict';

  function detectOs() {
    var ua = navigator.userAgent || '';
    if (ua.indexOf('Windows') !== -1) return 'windows';
    if (ua.indexOf('Macintosh') !== -1) return 'mac';
    return 'other';
  }

  var consent = document.getElementById('consent');
  var start = document.getElementById('start');
  var message = document.getElementById('message');
  var panel = document.getElementById('panel');
  var code = (location.pathname.match(/^\/s\/([^/]+)/) || [])[1];

  function showPage(file) {
    return fetch('/public/' + file)
      .then(function (r) { return r.text(); })
      .then(function (html) {
        var doc = new DOMParser().parseFromString(html, 'text/html');
        var main = doc.querySelector('main');
        panel.textContent = '';
        if (main) {
          Array.prototype.forEach.call(main.children, function (el) {
            if (el.tagName !== 'H1') panel.appendChild(document.importNode(el, true));
          });
        }
      });
  }

  function showError(text) {
    message.className = 'error';
    message.textContent = text;
    start.disabled = !consent.checked;
  }

  consent.addEventListener('change', function () {
    start.disabled = !consent.checked;
  });

  start.addEventListener('click', function () {
    if (!consent.checked) return;
    start.disabled = true;
    message.className = '';
    message.textContent = '연결을 준비하고 있습니다...';
    fetch('/api/sessions/' + encodeURIComponent(code) + '/join', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ consent: true, os: detectOs() })
    }).then(function (r) {
      if (r.status === 200) {
        return r.json().then(function (data) {
          panel.textContent = '';
          var p1 = document.createElement('p');
          p1.textContent = '내려받은 파일을 실행하세요. 관리자 권한 허용 창이 뜨면 허용해 주세요.';
          var p2 = document.createElement('p');
          p2.textContent = '다운로드가 시작되지 않으면 ';
          var a = document.createElement('a');
          a.href = data.downloadUrl;
          a.textContent = '여기를 눌러 주세요';
          p2.appendChild(a);
          p2.appendChild(document.createTextNode('.'));
          panel.appendChild(p1);
          panel.appendChild(p2);
          window.location.href = data.downloadUrl;
        });
      }
      if (r.status === 422) return showPage('unsupported.html');
      if (r.status === 404) return showPage('expired.html');
      if (r.status === 409) return showError('이미 사용된 코드입니다. 상담원에게 새 코드를 요청하세요');
      if (r.status === 429) return showError('요청이 너무 많습니다. 잠시 후 다시 시도하세요.');
      return showError('문제가 생겼습니다. 상담원에게 새 코드를 요청하세요.');
    }).catch(function () {
      showError('연결에 실패했습니다. 인터넷 연결을 확인하고 다시 시도하세요.');
    });
  });
})();
