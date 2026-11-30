/** Unit tests for middleware/errorHandler.js */
const ApiError = require('../../src/utils/ApiError');

const fakeRes = () => {
	const res = {};
	res.status = jest.fn().mockReturnValue(res);
	res.json = jest.fn().mockReturnValue(res);
	return res;
};
const req = { method: 'GET', originalUrl: '/nope' };

describe('middleware/errorHandler.js', () => {
	let errorSpy;
	beforeEach(() => {
		errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
	});
	afterEach(() => errorSpy.mockRestore());

	describe('notFoundHandler()', () => {
		test('forwards a 404 error that names the method and the url', () => {
			const { notFoundHandler } = require('../../src/middleware/errorHandler');
			const next = jest.fn();
			notFoundHandler(req, {}, next);
			const err = next.mock.calls[0][0];
			expect(err.statusCode).toBe(404);
			expect(err.message).toBe('Route GET /nope not found');
		});
	});

	describe('errorHandler()', () => {
		const { errorHandler } = require('../../src/middleware/errorHandler');

		test('answers with the status code and message of an ApiError', () => {
			const res = fakeRes();
			errorHandler(ApiError.badRequest('Validation failed', { title: ['x'] }), req, res, jest.fn());
			expect(res.status).toHaveBeenCalledWith(400);
			expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: false, message: 'Validation failed', details: { title: ['x'] } }));
		});

		test('uses status 500 for an unexpected error and logs it', () => {
			const res = fakeRes();
			errorHandler(new Error('boom'), req, res, jest.fn());
			expect(res.status).toHaveBeenCalledWith(500);
			expect(errorSpy).toHaveBeenCalled();
		});

		test('does not log client errors (4xx)', () => {
			errorHandler(ApiError.notFound(), req, fakeRes(), jest.fn());
			expect(errorSpy).not.toHaveBeenCalled();
		});

		test('hides the stack trace outside development', () => {
			const res = fakeRes();
			errorHandler(new Error('boom'), req, res, jest.fn());
			expect(res.json.mock.calls[0][0].stack).toBeUndefined();
		});

		test('includes the stack trace in development', () => {
			jest.isolateModules(() => {
				jest.doMock('../../src/config/env', () => ({ nodeEnv: 'development' }));
				const { errorHandler: devHandler } = require('../../src/middleware/errorHandler');
				const res = fakeRes();
				devHandler(new Error('boom'), req, res, jest.fn());
				expect(res.json.mock.calls[0][0].stack).toContain('boom');
			});
		});
	});
});
