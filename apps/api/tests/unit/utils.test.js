/** Unit tests for utils/ApiError.js and utils/ApiResponse.js */
const ApiError = require('../../src/utils/ApiError');
const ApiResponse = require('../../src/utils/ApiResponse');

const fakeRes = () => {
	const res = {};
	res.status = jest.fn().mockReturnValue(res);
	res.json = jest.fn().mockReturnValue(res);
	return res;
};

describe('utils/ApiError.js', () => {
	describe('constructor', () => {
		test('is an Error that carries a status code, message and details', () => {
			const err = new ApiError(418, 'teapot', { a: 1 });
			expect(err).toBeInstanceOf(Error);
			expect(err).toMatchObject({ statusCode: 418, message: 'teapot', details: { a: 1 } });
		});
	});

	describe('badRequest()', () => {
		test('creates a 400 error with details', () => {
			expect(ApiError.badRequest('bad', { f: ['x'] })).toMatchObject({ statusCode: 400, message: 'bad', details: { f: ['x'] } });
		});
	});

	describe('notFound()', () => {
		test('creates a 404 error with a default message', () => {
			expect(ApiError.notFound()).toMatchObject({ statusCode: 404, message: 'Resource not found' });
		});

		test('uses the message you give it', () => {
			expect(ApiError.notFound('Todo not found').message).toBe('Todo not found');
		});
	});
});

describe('utils/ApiResponse.js', () => {
	describe('ok()', () => {
		test('sends 200 with success true, the data and a default message', () => {
			const res = fakeRes();
			ApiResponse.ok(res, { id: 1 });
			expect(res.status).toHaveBeenCalledWith(200);
			expect(res.json).toHaveBeenCalledWith({ success: true, message: 'Success', data: { id: 1 } });
		});
	});

	describe('created()', () => {
		test('sends 201 with a "Created successfully" default message', () => {
			const res = fakeRes();
			ApiResponse.created(res, { id: 2 });
			expect(res.status).toHaveBeenCalledWith(201);
			expect(res.json.mock.calls[0][0].message).toBe('Created successfully');
		});
	});

	describe('send()', () => {
		test('marks success as false for status codes of 400 and above', () => {
			const res = fakeRes();
			ApiResponse.send(res, 400, null, 'bad');
			expect(res.json.mock.calls[0][0].success).toBe(false);
		});
	});
});
