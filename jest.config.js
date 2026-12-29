/** @type {import('jest').Config} */
module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  roots: ['<rootDir>/tests'],
  testMatch: ['**/*.test.ts'],
  moduleNameMapper: {
    '^@hotel-rate/shared$': '<rootDir>/packages/shared/src/index.ts',
    '^@hotel-rate/api/(.*)$': '<rootDir>/apps/api/src/$1',
    '^@hotel-rate/worker/(.*)$': '<rootDir>/apps/worker/src/$1',
  },
  transform: {
    '^.+\\.tsx?$': [
      'ts-jest',
      {
        tsconfig: '<rootDir>/tsconfig.test.json',
      },
    ],
  },
  testTimeout: 30000,
  verbose: true,
};
