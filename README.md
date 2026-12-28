# Family Passbook
React + Firebase (Auth + Firestore), hosted free on GitHub Pages.

## Setup
1. Firebase console (project `yd-aut-service`): enable Authentication > Email/Password; add a Web app and copy `apiKey` and `appId`.
2. Firestore > Rules: paste `firestore.rules`, publish.
3. Firestore: create doc `config/signup` with one field `code` (the admin signup password). Then paste `firestore.rules` into Firestore → Rules and Publish. Data model: `users/{uid}` (userKey = uid, familyKey, role), `families/{familyKey}` (+ `data` subcollection). Everyone sharing a familyKey shares data; users can create, join, switch or delete families from the Family tab.
4. create `.env` with the `VITE_FIREBASE_*` values, `npm install && npm run dev`.
5. Deploy: add repo secrets `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_APP_ID`; push to `main`; Settings > Pages > Source: GitHub Actions. Add the Pages domain under Firebase Auth > Authorized domains.

## Ledger rules
Posted transactions are immutable (date, account, amount, direction, type); fix mistakes with Reverse. Balances are corrected with Adjust balance, and transfers post two linked entries. Reversals, adjustments and transfers are excluded from income/expense totals. `firestore.rules` also stops ledger docs (`tx_YYYY`) from shrinking.

## Data / cost
Data is cached in the browser. Firestore is read only on first login or Refresh, and written only on Update (one doc per collection, one per year of transactions).
