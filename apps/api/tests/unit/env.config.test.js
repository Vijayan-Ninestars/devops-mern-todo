/** Unit tests for config/env.js (reads settings from environment variables). */
const KEYS = ['NODE_ENV', 'PORT', 'DB_HOST', 'DB_PORT', 'DB_USER', 'DB_PASSWORD', 'DB_NAME'];

// Load the module fresh with exactly the variables we give it (dotenv is faked so a local .env file is ignored).
function loadEnv(vars) {
	const saved = {};
	KEYS.forEach((k) => {
		saved[k] = process.env[k];
		delete process.env[k];
	});
	Object.assign(process.env, vars);
	try {
		let config;
		jest.isolateModules(() => {
			jest.doMock('dotenv', () => ({ config: jest.fn() }));
			config = require('../../src/config/env');
		});
		return config;
	} finally {
		KEYS.forEach((k) => (saved[k] === undefined ? delete process.env[k] : (process.env[k] = saved[k])));
	}
}

const required = { DB_USER: 'u', DB_PASSWORD: 'p', DB_NAME: 'd' };

describe('config/env.js', () => {
	describe('database settings', () => {
		test('reads user, password and database name from the environment', () => {
			expect(loadEnv(required).db).toMatchObject({ user: 'u', password: 'p', database: 'd' });
		});

		test('uses localhost:5432 when host and port are not set', () => {
			expect(loadEnv(required).db).toMatchObject({ host: 'localhost', port: 5432 });
		});

		test('converts the port to a number', () => {
			expect(loadEnv({ ...required, DB_PORT: '6543' }).db.port).toBe(6543);
		});

		test('throws a clear error when DB_USER is missing', () => {
			expect(() => loadEnv({ DB_PASSWORD: 'p', DB_NAME: 'd' })).toThrow('Missing required environment variable: DB_USER');
		});

		test('throws when DB_PASSWORD is missing', () => {
			expect(() => loadEnv({ DB_USER: 'u', DB_NAME: 'd' })).toThrow('DB_PASSWORD');
		});

		test('throws when DB_NAME is missing', () => {
			expect(() => loadEnv({ DB_USER: 'u', DB_PASSWORD: 'p' })).toThrow('DB_NAME');
		});
	});

	describe('server settings', () => {
		test('uses port 5000 and development mode by default', () => {
			expect(loadEnv(required)).toMatchObject({ port: 5000, nodeEnv: 'development' });
		});

		test('reads PORT and NODE_ENV when they are set', () => {
			expect(loadEnv({ ...required, PORT: '8080', NODE_ENV: 'production' })).toMatchObject({ port: 8080, nodeEnv: 'production' });
		});
	});
});
