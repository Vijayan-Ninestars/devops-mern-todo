/**
 * Unit tests for modules/todos/todos.repository.js
 * The database pool is replaced by a fake, so these check the SQL parameters and the returned data
 * without PostgreSQL. (The real-database checks are in tests/integration.)
 */
jest.mock('../../src/config/database', () => ({ query: jest.fn() }));

const pool = require('../../src/config/database');
const repository = require('../../src/modules/todos/todos.repository');

const row = { id: 1, title: 'Write tests', description: null, isDone: false };

describe('modules/todos/todos.repository.js', () => {
	describe('findAll()', () => {
		test('returns the rows of the query, not found rows are an empty list', async () => {
			pool.query.mockResolvedValue({ rows: [row] });
			await expect(repository.findAll()).resolves.toEqual([row]);
			pool.query.mockResolvedValue({ rows: [] });
			await expect(repository.findAll()).resolves.toEqual([]);
		});

		test('orders open todos first, newest first', async () => {
			pool.query.mockResolvedValue({ rows: [] });
			await repository.findAll();
			expect(pool.query.mock.calls[0][0]).toMatch(/ORDER BY td_is_done, td_created_at DESC/);
		});
	});

	describe('findById()', () => {
		test('returns the matching todo', async () => {
			pool.query.mockResolvedValue({ rows: [row] });
			await expect(repository.findById(1)).resolves.toEqual(row);
			expect(pool.query.mock.calls[0][1]).toEqual([1]);
		});

		test('returns null when no row matches', async () => {
			pool.query.mockResolvedValue({ rows: [] });
			await expect(repository.findById(99)).resolves.toBeNull();
		});
	});

	describe('create()', () => {
		test('inserts title and description, then returns the saved todo', async () => {
			pool.query.mockResolvedValueOnce({ rows: [{ id: 5 }] }).mockResolvedValueOnce({ rows: [{ ...row, id: 5 }] });
			const result = await repository.create({ title: 'Write tests', description: 'because' });
			expect(pool.query.mock.calls[0][1]).toEqual(['Write tests', 'because']);
			expect(pool.query.mock.calls[1][1]).toEqual([5]);
			expect(result.id).toBe(5);
		});

		test('stores null when there is no description', async () => {
			pool.query.mockResolvedValueOnce({ rows: [{ id: 6 }] }).mockResolvedValueOnce({ rows: [row] });
			await repository.create({ title: 'No description' });
			expect(pool.query.mock.calls[0][1]).toEqual(['No description', null]);
		});
	});

	describe('update()', () => {
		test('updates the row and returns the new version', async () => {
			pool.query.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [{ ...row, title: 'New', isDone: true }] });
			const result = await repository.update(1, { title: 'New', description: 'd', isDone: true });
			expect(pool.query.mock.calls[0][1]).toEqual([1, 'New', 'd', true]);
			expect(result).toMatchObject({ title: 'New', isDone: true });
		});

		test('defaults description to null and isDone to false', async () => {
			pool.query.mockResolvedValue({ rows: [row] });
			await repository.update(1, { title: 'Only title' });
			expect(pool.query.mock.calls[0][1]).toEqual([1, 'Only title', null, false]);
		});
	});

	describe('toggle()', () => {
		test('flips td_is_done in the database and returns the todo', async () => {
			pool.query.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [{ ...row, isDone: true }] });
			const result = await repository.toggle(1);
			expect(pool.query.mock.calls[0][0]).toMatch(/NOT td_is_done/);
			expect(result.isDone).toBe(true);
		});
	});

	describe('remove()', () => {
		test('deletes the row with the given id', async () => {
			pool.query.mockResolvedValue({ rows: [] });
			await repository.remove(3);
			expect(pool.query.mock.calls[0][0]).toMatch(/DELETE FROM todos/);
			expect(pool.query.mock.calls[0][1]).toEqual([3]);
		});
	});
});
