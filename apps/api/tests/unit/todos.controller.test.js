/**
 * Unit tests for modules/todos/todos.controller.js
 * The service is mocked; the controller must pass the right input to it and answer with the right HTTP status.
 */
jest.mock('../../src/modules/todos/todos.service');

const service = require('../../src/modules/todos/todos.service');
const controller = require('../../src/modules/todos/todos.controller');

const fakeRes = () => {
	const res = {};
	res.status = jest.fn().mockReturnValue(res);
	res.json = jest.fn().mockReturnValue(res);
	return res;
};
const todo = { id: 1, title: 'Write tests', description: null, isDone: false };

describe('modules/todos/todos.controller.js', () => {
	describe('list()', () => {
		test('answers 200 with the todos from the service', async () => {
			service.list.mockResolvedValue([todo]);
			const res = fakeRes();
			await controller.list({}, res);
			expect(res.status).toHaveBeenCalledWith(200);
			expect(res.json).toHaveBeenCalledWith({ success: true, message: 'Success', data: [todo] });
		});
	});

	describe('create()', () => {
		test('sends the request body to the service and answers 201', async () => {
			service.create.mockResolvedValue(todo);
			const res = fakeRes();
			await controller.create({ body: { title: 'Write tests' } }, res);
			expect(service.create).toHaveBeenCalledWith({ title: 'Write tests' });
			expect(res.status).toHaveBeenCalledWith(201);
			expect(res.json.mock.calls[0][0].message).toBe('Todo created');
		});
	});

	describe('update()', () => {
		test('sends the id and body to the service and answers 200', async () => {
			service.update.mockResolvedValue({ ...todo, title: 'Edited' });
			const res = fakeRes();
			await controller.update({ params: { id: 1 }, body: { title: 'Edited' } }, res);
			expect(service.update).toHaveBeenCalledWith(1, { title: 'Edited' });
			expect(res.json.mock.calls[0][0]).toMatchObject({ message: 'Todo updated', data: { title: 'Edited' } });
		});
	});

	describe('toggle()', () => {
		test('toggles the todo with the given id', async () => {
			service.toggle.mockResolvedValue({ ...todo, isDone: true });
			const res = fakeRes();
			await controller.toggle({ params: { id: 1 } }, res);
			expect(service.toggle).toHaveBeenCalledWith(1);
			expect(res.json.mock.calls[0][0].data.isDone).toBe(true);
		});
	});

	describe('remove()', () => {
		test('deletes the todo and answers with "Todo deleted"', async () => {
			service.remove.mockResolvedValue(todo);
			const res = fakeRes();
			await controller.remove({ params: { id: 1 } }, res);
			expect(service.remove).toHaveBeenCalledWith(1);
			expect(res.json.mock.calls[0][0]).toMatchObject({ message: 'Todo deleted', data: todo });
		});

		test('passes a service error on (the error handler answers 404)', async () => {
			service.remove.mockRejectedValue(Object.assign(new Error('Todo not found'), { statusCode: 404 }));
			await expect(controller.remove({ params: { id: 9 } }, fakeRes())).rejects.toMatchObject({ statusCode: 404 });
		});
	});
});
