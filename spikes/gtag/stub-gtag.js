// Stand-in for gtag.js in the S14 test. It sends one hit the three ways the
// real tag can (fetch, beacon, image), to hosts the CSP must allow. The test
// catches each hit before it leaves the browser.
(function () {
  var url = "https://region1.google-analytics.com/g/collect?v=2&tid=G-TEST&en=page_view";
  window.__stubRan = true;
  fetch(url, { method: "POST", mode: "no-cors", keepalive: true }).catch(function () {});
  navigator.sendBeacon("https://www.google-analytics.com/g/collect?v=2&en=beacon");
  new Image().src = "https://www.google-analytics.com/collect?v=1&t=pageview";
  new Image().src = "https://www.googletagmanager.com/a?id=G-TEST";
})();
