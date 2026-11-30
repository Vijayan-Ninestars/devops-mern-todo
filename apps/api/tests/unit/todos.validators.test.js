/** Unit tests for modules/todos/todos.validators.js (Zod schemas). No mocks needed. */
const { createTodoSchema, updateTodoSchema, toggleTodoSchema, idParamSchema } = require('../../src/modules/todos/todos.validators');

const parse = (schema, input) => schema.safeParse(input);
const firstMessage = (result) => result.error.issues[0].message;

describe('modules/todos/todos.validators.js', () => {
	describe('createTodoSchema', () => {
		test('accepts a title with an optional description', () => {
			const r = parse(createTodoSchema, { body: { title: 'Buy milk', description: '2 litres' } });
			expect(r.success).toBe(true);
			expect(r.data.body).toEqual({ title: 'Buy milk', description: '2 litres' });
		});

		test('trims spaces around the title', () => {
			const r = parse(createTodoSchema, { body: { title: '  Buy milk  ' } });
			expect(r.data.body.title).toBe('Buy milk');
		});

		test('turns a missing or blank description into null', () => {
			expect(parse(createTodoSchema, { body: { title: 'a' } }).data.body.description).toBeNull();
			expect(parse(createTodoSchema, { body: { title: 'a', description: '   ' } }).data.body.description).toBeNull();
		});

		test('rejects an empty or whitespace-only title', () => {
			const r = parse(createTodoSchema, { body: { title: '   ' } });
			expect(r.success).toBe(false);
			expect(firstMessage(r)).toBe('Title is required');
		});

		test('rejects a missing title', () => {
			expect(parse(createTodoSchema, { body: {} }).success).toBe(false);
		});

		test('rejects a title longer than 200 characters', () => {
			expect(parse(createTodoSchema, { body: { title: 'a'.repeat(201) } }).success).toBe(false);
			expect(parse(createTodoSchema, { body: { title: 'a'.repeat(200) } }).success).toBe(true);
		});

		test('rejects a description longer than 500 characters', () => {
			expect(parse(createTodoSchema, { body: { title: 'a', description: 'd'.repeat(501) } }).success).toBe(false);
			expect(parse(createTodoSchema, { body: { title: 'a', description: 'd'.repeat(500) } }).success).toBe(true);
		});
	});

	describe('updateTodoSchema', () => {
		test('accepts a valid id and body, and converts the id to a number', () => {
			const r = parse(updateTodoSchema, { params: { id: '3' }, body: { title: 'Edited', isDone: true } });
			expect(r.success).toBe(true);
			expect(r.data.params.id).toBe(3);
			expect(r.data.body.isDone).toBe(true);
		});

		test('defaults isDone to false when it is not sent', () => {
			const r = parse(updateTodoSchema, { params: { id: 1 }, body: { title: 'Edited' } });
			expect(r.data.body.isDone).toBe(false);
		});

		test('rejects a non-numeric id', () => {
			expect(parse(updateTodoSchema, { params: { id: 'abc' }, body: { title: 'x' } }).success).toBe(false);
		});

		test('rejects an empty title', () => {
			expect(parse(updateTodoSchema, { params: { id: 1 }, body: { title: '' } }).success).toBe(false);
		});

		test('rejects isDone that is not a boolean', () => {
			expect(parse(updateTodoSchema, { params: { id: 1 }, body: { title: 'x', isDone: 'yes' } }).success).toBe(false);
		});
	});

	describe('toggleTodoSchema', () => {
		test('accepts a positive integer id', () => {
			expect(parse(toggleTodoSchema, { params: { id: '10' } }).data.params.id).toBe(10);
		});

		test('rejects zero, negative and decimal ids', () => {
			for (const id of ['0', '-4', '1.5']) {
				expect(parse(toggleTodoSchema, { params: { id } }).success).toBe(false);
			}
		});
	});

	describe('idParamSchema', () => {
		test('is the same id rule that toggleTodoSchema uses', () => {
			expect(idParamSchema).toBe(toggleTodoSchema);
		});
	});
});
