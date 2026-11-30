/**
 * API tests for modules/todos/todos.routes.js: real Express app called with Supertest,
 * repository mocked (no database). Each endpoint is one "function" in the test report.
 */
jest.mock('../../src/modules/todos/todos.repository');

const request = require('supertest');
const repository = require('../../src/modules/todos/todos.repository');
const app = require('../../src/app');

const todo = { id: 1, title: 'Write tests', description: null, isDone: false };

describe('modules/todos/todos.routes.js', () => {
	describe('GET /api/todos', () => {
		test('returns 200 and the list of todos', async () => {
			repository.findAll.mockResolvedValue([todo]);
			const res = await request(app).get('/api/todos');
			expect(res.status).toBe(200);
			expect(res.body).toMatchObject({ success: true, data: [todo] });
		});
	});

	describe('POST /api/todos', () => {
		test('returns 201 and saves a trimmed title', async () => {
			repository.create.mockResolvedValue(todo);
			const res = await request(app).post('/api/todos').send({ title: '  Write tests  ' });
			expect(res.status).toBe(201);
			expect(repository.create).toHaveBeenCalledWith({ title: 'Write tests', description: null });
			expect(res.body.data).toEqual(todo);
		});

		test('returns 400 and a field error when the title is empty', async () => {
			const res = await request(app).post('/api/todos').send({ title: '   ' });
			expect(res.status).toBe(400);
			expect(res.body.success).toBe(false);
			expect(res.body.details.title).toEqual(['Title is required']);
			expect(repository.create).not.toHaveBeenCalled();
		});
	});

	describe('PUT /api/todos/:id', () => {
		test('returns 200 and the updated todo', async () => {
			repository.findById.mockResolvedValue(todo);
			repository.update.mockResolvedValue({ ...todo, title: 'Edited', isDone: true });
			const res = await request(app).put('/api/todos/1').send({ title: 'Edited', isDone: true });
			expect(res.status).toBe(200);
			expect(res.body.data).toMatchObject({ title: 'Edited', isDone: true });
		});

		test('returns 404 for an unknown id', async () => {
			repository.findById.mockResolvedValue(null);
			const res = await request(app).put('/api/todos/42').send({ title: 'x' });
			expect(res.status).toBe(404);
		});
	});

	describe('PATCH /api/todos/:id/toggle', () => {
		test('returns 200 and the todo with its done state flipped', async () => {
			repository.findById.mockResolvedValue(todo);
			repository.toggle.mockResolvedValue({ ...todo, isDone: true });
			const res = await request(app).patch('/api/todos/1/toggle');
			expect(res.status).toBe(200);
			expect(res.body.data.isDone).toBe(true);
		});
	});

	describe('DELETE /api/todos/:id', () => {
		test('returns 200 and deletes the todo', async () => {
			repository.findById.mockResolvedValue(todo);
			repository.remove.mockResolvedValue();
			const res = await request(app).delete('/api/todos/1');
			expect(res.status).toBe(200);
			expect(repository.remove).toHaveBeenCalledWith(1);
		});

		test('returns 400 for a non-numeric id', async () => {
			const res = await request(app).delete('/api/todos/abc');
			expect(res.status).toBe(400);
		});
	});

	describe('unknown route', () => {
		test('returns 404 with a message that names the route', async () => {
			const res = await request(app).get('/api/nothing-here');
			expect(res.status).toBe(404);
			expect(res.body.message).toMatch(/not found/i);
		});
	});
});
