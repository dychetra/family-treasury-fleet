# Family Treasury & Fleet

Family income/spending ledger, fleet & road tax, insurance, investments, property and documents —
shared live between the family's phones (Firebase Auth + Firestore), hosted at 1354family.net (and, during the move, still at 1354.gechheng.shop).

- **First-time setup / deploy:** [SETUP-FIREBASE.md](SETUP-FIREBASE.md)
- **What changed and why:** [CHANGES.md](CHANGES.md)
- **Who can see what:** `firestore.rules.template` (enforced by Firebase's servers)

```
npm install
npm run dev          # run locally against the real project
npm run deploy       # build rules + app, publish to Firebase
npm run test:rules   # security-rule tests on the local emulator (needs Java 21)
```

Private settings live in `.env.local` (see `.env.example`); it is never committed.
