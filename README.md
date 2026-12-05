# Ravelle Workforce

Private workforce scheduling, attendance and USD revenue management for administrators and invited employees.

Use Node.js 24 and npm. Run `npm ci` followed by `npm run verify` for a production build, migration metadata validation and the application test suite. Run `npm run package:site` to produce the Sites deployment archive. Both commands work from the repository root. Deployment is a separate owner action.

- [Staging verification and remaining release gates](docs/staging-verification.md)
- [Railway staging, account setup and PostgreSQL recovery](docs/railway-staging.md)
- [InFloww adapter and required documentation](docs/infloww.md)
- [Historical Sites production readiness report](docs/production-readiness.md)
- [Hosting, backups and recovery](docs/operations.md)
- [Runtime configuration](.env.example)
