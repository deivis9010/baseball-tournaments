// Side-effect module: switches the test process to NODE_ENV=production. It must be the FIRST import
// of a test file, before anything loads AppModule, because AppModule decides which modules to
// import when it is loaded (see `importInNodeEnvs`). Every other variable stays as
// `set-test-env.ts` left it (CORS_ORIGINS, required in production, is already set). Jest gives each
// test file a fresh module registry, so only the importing file runs in production mode.
process.env.NODE_ENV = 'production';
