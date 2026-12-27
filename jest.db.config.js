// Test con un VERO database Postgres (npm run test:db).
// Usano un database separato "pathfinding_test", così i dati demo non vengono toccati.
module.exports = {
  testEnvironment: 'node',
  roots: ['<rootDir>/tests-db'],
  setupFiles: ['<rootDir>/tests/setupEnv.ts', '<rootDir>/tests-db/setupDb.ts'],
  transform: { '^.+\\.ts$': ['ts-jest', { tsconfig: { esModuleInterop: true, strict: true } }] },
};
