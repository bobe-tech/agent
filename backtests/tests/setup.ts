// Загружаем .env (DB_TEST_* / DB_*) при наличии — для DB-теста writer'а.
try {
  process.loadEnvFile('.env');
} catch {
  // .env может отсутствовать — это нормально
}
