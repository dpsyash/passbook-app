// Offline shell: same-origin GETs are served from cache when the network fails.
// Firestore/Auth calls are cross-origin and never touched here.
const BUILD = '1798817749296'
const CACHE = `passbook-${BUILD}`
const ASSETS = ["assets/AccountInfo-CEFTAlRi.js","assets/AccountView-DJWalxum.js","assets/Accounts-DQdSqlVw.js","assets/AreaChart-CNcxNntP.js","assets/AssetChips-DsfbdPan.js","assets/BankView-BH__iht5.js","assets/BarChart-Co6tZL6v.js","assets/CardsTab-ChIN6ZVD.js","assets/Changes-CdZ0nWxi.js","assets/Combos-D3HgXJ7L.js","assets/Danger-CIw0awRD.js","assets/Dashboard-DtFbBdSR.js","assets/Deposits-BucgpZ7v.js","assets/Expenses-BUbG1A0R.js","assets/ExtraFields-BIE1P6ks.js","assets/Family-CBHXzhQY.js","assets/History-FnRrmWdp.js","assets/Home-B1qI9XPn.js","assets/Income-BNNecmFk.js","assets/Insights-u9h8Z1TT.js","assets/Investments-BsNeYJlb.js","assets/Line-CGeCtKRr.js","assets/LineChart-sZmVrW7a.js","assets/Member-C3VvjLva.js","assets/MemberPicker-BKyFOZhI.js","assets/Models-B3dOwNLP.js","assets/NetWorth-CRDDnvZi.js","assets/Payments-CXKyw8nj.js","assets/PayrollCard-CPVgjrER.js","assets/PieChart-D-2X3SkP.js","assets/Privacy-LZKpdm7y.js","assets/Reminders-B5puVOuz.js","assets/ReportExplorer-Wb3hIEsM.js","assets/ReportGrowth-CgiKCJ4t.js","assets/ReportReturns-BQ5vzF2h.js","assets/ReportTrends-CGK5bKJZ.js","assets/Reports-JKHtRoXB.js","assets/Salary-BWHXZSn-.js","assets/Transactions-CcFreHa9.js","assets/TxnEditor-Dk9e6KNf.js","assets/analytics-Dt46onpL.js","assets/assumptions-ByVv-qqU.js","assets/categories-C1tMvJxy.js","assets/fieldCatalog-CutzvWrF.js","assets/index-Cgtt4Ecy.css","assets/index-DQSyRvdl.js","assets/invTypes-gwIYsCRa.js"]

self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then(c => c.addAll(['./', ...ASSETS]))) })
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())
))

self.addEventListener('fetch', e => {
  const r = e.request
  if (r.method !== 'GET' || new URL(r.url).origin !== location.origin) return
  const hashed = /\/assets\//.test(r.url)
  e.respondWith((async () => {
    const c = await caches.open(CACHE)
    if (hashed) { const hit = await c.match(r); if (hit) return hit }
    try {
      const res = await fetch(r)
      if (res.ok) c.put(r.mode === 'navigate' ? './' : r, res.clone())
      return res
    } catch {
      return (await c.match(r.mode === 'navigate' ? './' : r)) || Response.error()
    }
  })())
})
