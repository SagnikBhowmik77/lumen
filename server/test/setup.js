// Loaded before every test file: tests never read server/.env (no real keys or database).
process.env.NODE_ENV = 'test';
// Test-only secret (not the one in .env). Low bcrypt cost keeps the suite fast.
process.env.JWT_SECRET ??= 'test-secret-test-secret-test-secret-0123456789';
process.env.BCRYPT_ROUNDS ??= '4';
process.env.ADMIN_EMAILS ??= 'boss@example.com';
// High limits so normal tests never trip them; rate-limit.test.js sets its own low limits.
process.env.LOGIN_RATE_LIMIT ??= '1000';
process.env.REGISTER_RATE_LIMIT ??= '1000';
process.env.AI_RATE_LIMIT ??= '1000';
// A fake key: every AI test swaps in a fake Gemini, so nothing ever reaches Google.
process.env.GEMINI_API_KEY ??= 'test-gemini-key';
process.env.DAILY_MESSAGE_LIMIT ??= '1000';
// Phase Z3: most tests sign up through the API without the consent boxes; phaseZ3.test.js turns it on.
process.env.REQUIRE_CONSENT ??= 'false';
