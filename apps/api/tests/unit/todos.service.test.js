/**
 * Unit tests for modules/todos/todos.service.js
 * Convention used by the test report:  describe('<source file>') > describe('<function>()') > test('<case>')
 * The repository is mocked, so no database is needed.
 */
jest.mock('../../src/modules/todos/todos.repository');

const repository = require('../../src/modules/todos/todos.repository');
const service = require('../../src/modules/todos/todos.service');

const todo = { id: 1, title: 'Write tests', description: null, isDone: false };

describe('modules/todos/todos.service.js', () => {
	describe('list()', () => {
		test('returns all todos from the repository', async () => {
			repository.findAll.mockResolvedValue([todo]);
			await expect(service.list()).resolves.toEqual([todo]);
		});

		test('returns an empty array when there are no todos', async () => {
			repository.findAll.mockResolvedValue([]);
			await expect(service.list()).resolves.toEqual([]);
		});
	});

	describe('getById()', () => {
		test('returns the todo when it exists', async () => {
			repository.findById.mockResolvedValue(todo);
			await expect(service.getById(1)).resolves.toEqual(todo);
			expect(repository.findById).toHaveBeenCalledWith(1);
		});

		test('throws a 404 error when the todo does not exist', async () => {
			repository.findById.mockResolvedValue(null);
			await expect(service.getById(99)).rejects.toMatchObject({ statusCode: 404, message: 'Todo not found' });
		});
	});

	describe('create()', () => {
		test('saves the data through the repository and returns the new todo', async () => {
			repository.create.mockResolvedValue({ ...todo, id: 2 });
			const result = await service.create({ title: 'Write tests', description: null });
			expect(repository.create).toHaveBeenCalledWith({ title: 'Write tests', description: null });
			expect(result.id).toBe(2);
		});
	});

	describe('update()', () => {
		test('checks that the todo exists, then updates it', async () => {
			repository.findById.mockResolvedValue(todo);
			repository.update.mockResolvedValue({ ...todo, title: 'New' });
			const result = await service.update(1, { title: 'New', description: null, isDone: false });
			expect(result.title).toBe('New');
			expect(repository.update).toHaveBeenCalledWith(1, { title: 'New', description: null, isDone: false });
		});

		test('throws 404 and does not update when the todo is missing', async () => {
			repository.findById.mockResolvedValue(null);
			await expect(service.update(5, { title: 'x' })).rejects.toMatchObject({ statusCode: 404 });
			expect(repository.update).not.toHaveBeenCalled();
		});
	});

	describe('toggle()', () => {
		test('flips the done state of an existing todo', async () => {
			repository.findById.mockResolvedValue(todo);
			repository.toggle.mockResolvedValue({ ...todo, isDone: true });
			const result = await service.toggle(1);
			expect(result.isDone).toBe(true);
			expect(repository.toggle).toHaveBeenCalledWith(1);
		});

		test('throws 404 and does not toggle when the todo is missing', async () => {
			repository.findById.mockResolvedValue(null);
			await expect(service.toggle(7)).rejects.toMatchObject({ statusCode: 404 });
			expect(repository.toggle).not.toHaveBeenCalled();
		});
	});

	describe('remove()', () => {
		test('deletes an existing todo and returns the deleted todo', async () => {
			repository.findById.mockResolvedValue(todo);
			repository.remove.mockResolvedValue();
			await expect(service.remove(1)).resolves.toEqual(todo);
			expect(repository.remove).toHaveBeenCalledWith(1);
		});

		test('does not delete anything when the todo is missing', async () => {
			repository.findById.mockResolvedValue(null);
			await expect(service.remove(5)).rejects.toMatchObject({ statusCode: 404 });
			expect(repository.remove).not.toHaveBeenCalled();
		});
	});
});
