/** @type {import('jest').Config} */
module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  roots: ['<rootDir>/test'],
  moduleNameMapper: {
    '^@primorial/tabula-core$': '<rootDir>/../tabula-core/src/index.ts'
  }
};
